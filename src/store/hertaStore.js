/**
 * STORAGE INVARIANT: Attached image data URLs (imageUrl / imageUrls) live
 * strictly in session React memory. NEVER persist raw base64 image strings to
 * Firestore or localStorage — all persistence goes through chatStorage.
 */
import { createStore } from './createStore.js';
import { vaultStore, vaultActions } from './vaultStore.js';
import { memoryStore } from './memoryStore.js';
import { sandboxStore, sandboxActions } from './sandboxStore.js';
import {
  settingsStore,
  updateSettings,
  DEFAULT_GEMINI_MODEL,
  PROVIDER_META,
  inferProviderForModel,
  isProviderConfigured,
} from '../services/settings.js';
import { buildHertaSystemPrompt } from '../services/herta/persona.js';
import { getActiveUiCurio } from '../services/herta/curioQuery.js';
import { getCalendarStatus } from '../services/googleCalendar.js';
import { macroStore } from './macroStore.js';
import { trashActions } from './trashStore.js';
import { runHertaTurn } from '../services/llmAdapter.js';
import { chatStorage } from '../services/herta/chatStorage.js';
import {
  DEFAULT_CHAT_TITLE,
  createWelcomeMessage,
  generateChatTitle,
  normalizeChatMessage,
  sortChatsByUpdatedDesc,
} from '../services/herta/chatModel.js';
import { normalizeImageUrls, buildMultimodalUserInput, MAX_IMAGES_PER_MESSAGE } from '../lib/imageAttach.js';
import { buildSynthesisChallengePrompt } from '../lib/graphIntel.js';
import { estimateDetailedTokenBreakdown } from '../lib/contextWeight.js';
import { sliceMessagesForFork } from '../lib/slashMacros.js';
import { uid } from '../lib/schema.js';
import { playSFX } from '../lib/audio.js';

const bridges = {
  capture3DModel: null,
  getActiveModelMeta: null,
  proposeMqttPublish: null,
  getMqttSummary: null,
};

export const hertaStore = createStore({
  chats: [],
  activeChatId: null,
  messages: [createWelcomeMessage()],
  stagedAttachments: [],
  isStreaming: false,
  isCompressing: false,
  breakMyModel: false,
  turnTelemetry: [],
  syncMode: 'local',
});

let booted = false;
let activeAbort = null;
const sessionImages = new Map();
const interactionByChat = new Map();
const streamingMsgIds = new Set();

function hydrateMessages(list) {
  if (!Array.isArray(list) || list.length === 0) return [createWelcomeMessage()];
  return list.map((m) => normalizeChatMessage(m, sessionImages));
}

function mergeIncomingMessages(chatId, incoming) {
  const cur = hertaStore.getState();
  if (cur.activeChatId !== chatId) return;
  const hydrated = hydrateMessages(incoming);
  if (streamingMsgIds.size === 0) {
    hertaStore.setState({ messages: hydrated });
    return;
  }
  const byId = new Map(hydrated.map((m) => [m.id, m]));
  cur.messages.forEach((m) => {
    if (streamingMsgIds.has(m.id) || m.streaming) {
      byId.set(m.id, m);
    }
  });
  const merged = Array.from(byId.values()).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  hertaStore.setState({ messages: merged });
}

function subscribeMessagesForChat(chatId) {
  if (!chatId) return;
  const mode = hertaStore.getState().syncMode;
  if (mode === 'cloud') {
    chatStorage.watchChatMessages(chatId, (cloudMsgs) => mergeIncomingMessages(chatId, cloudMsgs));
  }
}

function loadChatById(chatId) {
  const localMsgs = chatStorage.loadLocalMessages(chatId, sessionImages);
  hertaStore.setState({
    activeChatId: chatId,
    messages: hydrateMessages(localMsgs),
  });
  chatStorage.setActiveChatId(chatId);
  subscribeMessagesForChat(chatId);
}

function upsertLocalThread(thread) {
  hertaStore.setState((s) => {
    const rest = s.chats.filter((t) => t.id !== thread.id);
    return { chats: sortChatsByUpdatedDesc([thread, ...rest]) };
  });
}

function abortActiveStream() {
  if (activeAbort) {
    activeAbort.abort();
    activeAbort = null;
  }
  streamingMsgIds.clear();
}

export const hertaActions = {
  registerBridges(partial) {
    Object.assign(bridges, partial);
  },

  boot() {
    if (booted) return;
    booted = true;

    const initialChats = chatStorage.loadLocalChats();
    const savedActiveId = chatStorage.getActiveChatId();
    const targetId = savedActiveId && initialChats.some((c) => c.id === savedActiveId)
      ? savedActiveId
      : (initialChats[0]?.id || null);

    hertaStore.setState({ chats: initialChats, syncMode: 'local' });
    if (targetId) {
      loadChatById(targetId);
    } else {
      hertaStore.setState({ activeChatId: null, messages: [createWelcomeMessage()] });
    }

    chatStorage.subscribeCloud({
      onModeChange: (mode) => {
        hertaStore.setState({ syncMode: mode });
        const activeId = hertaStore.getState().activeChatId;
        if (mode === 'cloud' && activeId) {
          subscribeMessagesForChat(activeId);
        }
      },
      onChats: (cloudChats) => {
        const cur = hertaStore.getState();
        const activeId = cur.activeChatId;
        const stillExists = activeId && cloudChats.some((c) => c.id === activeId);
        if (cloudChats.length > 0 && !activeId) {
          const preferred = chatStorage.getActiveChatId();
          const nextId = preferred && cloudChats.some((c) => c.id === preferred)
            ? preferred
            : cloudChats[0].id;
          hertaStore.setState({ chats: cloudChats });
          loadChatById(nextId);
        } else if (activeId && !stillExists && !cur.isStreaming) {
          hertaStore.setState({ chats: cloudChats });
          if (cloudChats.length > 0) loadChatById(cloudChats[0].id);
          else {
            chatStorage.setActiveChatId(null);
            hertaStore.setState({ activeChatId: null, messages: [createWelcomeMessage()] });
          }
        } else {
          hertaStore.setState({ chats: cloudChats });
        }
      },
    });
  },

  startNewChat() {
    abortActiveStream();
    chatStorage.watchChatMessages(null, () => {});
    chatStorage.setActiveChatId(null);
    hertaStore.setState({
      activeChatId: null,
      isStreaming: false,
      messages: [createWelcomeMessage()],
    });
  },

  clearChat() {
    hertaActions.startNewChat();
  },

  selectChat(chatId) {
    if (!chatId) return hertaActions.startNewChat();
    if (hertaStore.getState().activeChatId === chatId && !hertaStore.getState().isStreaming) return;
    abortActiveStream();
    hertaStore.setState({ isStreaming: false });
    loadChatById(chatId);
  },

  renameChat(chatId, newTitle) {
    const clean = String(newTitle || '').trim();
    if (!chatId || !clean) return null;
    const existing = hertaStore.getState().chats.find((c) => c.id === chatId);
    if (!existing) return null;
    const updated = {
      ...existing,
      title: generateChatTitle(clean),
      updatedAt: Date.now(),
    };
    upsertLocalThread(updated);
    chatStorage.saveThread(updated);
    return updated;
  },

  deleteChat(chatId) {
    if (!chatId) return;
    const cur = hertaStore.getState();
    const removedMeta = cur.chats.find((c) => c.id === chatId) || null;
    const wasActive = cur.activeChatId === chatId;
    const removedMsgs = wasActive ? [...(cur.messages || [])] : null;
    if (wasActive) abortActiveStream();

    interactionByChat.delete(chatId);
    const remaining = cur.chats.filter((c) => c.id !== chatId);
    hertaStore.setState({
      chats: remaining,
      ...(wasActive ? { isStreaming: false } : {}),
    });
    chatStorage.deleteThread(chatId);

    if (removedMeta) {
      const entry = trashActions.softDelete(
        'chat',
        { meta: removedMeta, messages: removedMsgs || [] },
        removedMeta.title || 'Chat thread',
      );
      vaultActions.toast(`Moved chat "${removedMeta.title || 'Thread'}" to Trash.`, 'info', {
        durationMs: 5000,
        actionLabel: 'Undo',
        onAction: () => entry && trashActions.restore(entry.trashId),
      });
    }

    if (wasActive) {
      if (remaining.length > 0) loadChatById(remaining[0].id);
      else hertaActions.startNewChat();
    }
  },

  forkChatFromMessage(messageId) {
    const cur = hertaStore.getState();
    if (cur.isStreaming || sandboxStore.getState().active) {
      vaultActions.toast('Stop streaming (or exit Sandbox) before forking a thread.', 'warn');
      return null;
    }
    const sliced = sliceMessagesForFork(cur.messages, messageId);
    if (sliced.length === 0) return null;

    const parentThread = cur.activeChatId ? cur.chats.find((c) => c.id === cur.activeChatId) : null;
    const baseTitle = parentThread?.title || 'Chat';
    const now = Date.now();
    const newChatId = uid('chat');
    const newThread = {
      id: newChatId,
      title: generateChatTitle(`[Fork] ${baseTitle}`),
      createdAt: now,
      updatedAt: now,
      model: settingsStore.getState().geminiModel || DEFAULT_GEMINI_MODEL,
      messageCount: sliced.length,
    };

    const clonedMsgs = sliced.map((m, idx) => {
      const clonedId = uid(m.role === 'user' ? 'u' : 'h');
      const urls = sessionImages.get(m.id) || (Array.isArray(m.imageUrls) ? m.imageUrls : []);
      if (urls.length > 0) sessionImages.set(clonedId, [...urls]);
      return {
        ...m,
        id: clonedId,
        createdAt: now + idx,
        streaming: false,
      };
    });

    upsertLocalThread(newThread);
    chatStorage.saveThread(newThread);
    clonedMsgs.forEach((m) => chatStorage.saveMessage(newChatId, m));
    chatStorage.setActiveChatId(newChatId);
    hertaStore.setState({
      activeChatId: newChatId,
      messages: clonedMsgs,
    });
    subscribeMessagesForChat(newChatId);
    vaultActions.toast(`Forked branch "${newThread.title}" (${clonedMsgs.length} msg).`, 'success');
    return newThread;
  },

  stopStreaming() {
    if (activeAbort) {
      activeAbort.abort();
      activeAbort = null;
    }
    hertaStore.setState((s) => ({
      isStreaming: false,
      messages: s.messages.map((m) => (m.streaming ? { ...m, streaming: false } : m)),
    }));
  },

  stageAttachments(items = []) {
    const incoming = (Array.isArray(items) ? items : [items]).filter((it) => it?.dataUrl);
    if (incoming.length === 0) return { added: 0, capped: false };
    let added = 0;
    let capped = false;
    hertaStore.setState((s) => {
      const cur = Array.isArray(s.stagedAttachments) ? s.stagedAttachments : [];
      const seen = new Set(cur.map((x) => x.dataUrl));
      const next = [...cur];
      for (const item of incoming) {
        if (next.length >= MAX_IMAGES_PER_MESSAGE) {
          capped = true;
          break;
        }
        if (seen.has(item.dataUrl)) continue;
        seen.add(item.dataUrl);
        next.push(item);
        added += 1;
      }
      return { stagedAttachments: next };
    });
    return { added, capped };
  },

  removeStagedAttachment(id) {
    hertaStore.setState((s) => ({
      stagedAttachments: (s.stagedAttachments || []).filter((item) => item.id !== id),
    }));
  },

  clearStagedAttachments() {
    hertaStore.setState({ stagedAttachments: [] });
  },

  toggleBreakMyModel() {
    hertaStore.setState((s) => ({ breakMyModel: !s.breakMyModel }));
  },

  setBreakMyModel(val) {
    hertaStore.setState({ breakMyModel: Boolean(val) });
  },

  clearTurnTelemetry() {
    hertaStore.setState({ turnTelemetry: [] });
  },

  async sendMessage(rawText, { imageDataUrl = null, images = [], metadataText = null, breakMyModelOverride = null } = {}) {
    const text = String(rawText || '').trim();
    const imageUrls = normalizeImageUrls({ imageDataUrl, images });
    if (!text && imageUrls.length === 0) return;
    if (hertaStore.getState().isStreaming) return;

    const settings = settingsStore.getState();
    const activeModelId = settings.geminiModel || DEFAULT_GEMINI_MODEL;
    const activeProvider = inferProviderForModel(activeModelId, settings);
    const now = Date.now();
    const isSandbox = sandboxStore.getState().active;
    const effectiveBreakMyModel = breakMyModelOverride !== null
      ? Boolean(breakMyModelOverride)
      : Boolean(hertaStore.getState().breakMyModel);

    const curBefore = hertaStore.getState();
    let chatId = isSandbox ? '__sandbox__' : curBefore.activeChatId;
    let thread = (!isSandbox && chatId) ? curBefore.chats.find((c) => c.id === chatId) : null;
    const sourceMessages = isSandbox ? sandboxStore.getState().messages : curBefore.messages;
    const priorMessages = sourceMessages.filter((m) => !m.synthetic);
    let createdThread = false;

    if (!isSandbox) {
      if (!chatId || !thread) {
        chatId = uid('chat');
        createdThread = true;
        thread = {
          id: chatId,
          title: generateChatTitle(text, { hadImage: imageUrls.length > 0 }),
          createdAt: now,
          updatedAt: now,
          model: activeModelId,
          messageCount: 0,
        };
        upsertLocalThread(thread);
        chatStorage.setActiveChatId(chatId);
        chatStorage.saveThread(thread);
      } else if (thread.title === DEFAULT_CHAT_TITLE && priorMessages.length === 0) {
        thread = {
          ...thread,
          title: generateChatTitle(text, { hadImage: imageUrls.length > 0 }),
          updatedAt: now,
          model: activeModelId,
        };
        upsertLocalThread(thread);
        chatStorage.saveThread(thread);
      }
    }

    const userMsg = {
      id: uid('u'),
      role: 'user',
      text,
      hadImage: imageUrls.length > 0,
      imageUrl: imageUrls[0] || null,
      imageUrls,
      toolCalls: [],
      streaming: false,
      error: null,
      createdAt: now,
    };
    if (imageUrls.length > 0) sessionImages.set(userMsg.id, imageUrls);

    const botId = uid('h');
    const botMsg = {
      id: botId,
      role: 'herta',
      text: '',
      toolCalls: [],
      hadImage: false,
      imageUrl: null,
      imageUrls: [],
      streaming: true,
      error: null,
      model: activeModelId,
      createdAt: now + 1,
    };
    streamingMsgIds.add(botId);

    const updatedThreadAfterUser = (!isSandbox && thread)
      ? {
        ...thread,
        model: activeModelId,
        updatedAt: now,
        messageCount: priorMessages.length + 1,
      }
      : null;

    if (isSandbox) {
      sandboxActions.setMessages((prev) => [...prev.filter((m) => !m.synthetic), userMsg, botMsg]);
      hertaStore.setState({ isStreaming: true });
    } else {
      upsertLocalThread(updatedThreadAfterUser);
      chatStorage.saveThread(updatedThreadAfterUser);
      chatStorage.saveMessage(chatId, userMsg);

      hertaStore.setState((s) => ({
        activeChatId: chatId,
        messages: [...s.messages.filter((m) => !m.synthetic), userMsg, botMsg],
        isStreaming: true,
      }));

      if (createdThread) subscribeMessagesForChat(chatId);
    }

    const patchBot = (updater) => {
      if (isSandbox) {
        sandboxActions.setMessages((prev) => prev.map((m) => (m.id === botId ? updater(m) : m)));
      } else {
        hertaStore.setState((s) => ({
          messages: s.messages.map((m) => (m.id === botId ? updater(m) : m)),
        }));
      }
    };

    const getBotMsg = () => {
      const list = isSandbox ? sandboxStore.getState().messages : hertaStore.getState().messages;
      return list.find((m) => m.id === botId);
    };

    if (!isProviderConfigured(activeProvider, settings)) {
      const providerLabel = PROVIDER_META[activeProvider]?.label || activeProvider;
      streamingMsgIds.delete(botId);
      patchBot((m) => ({
        ...m,
        streaming: false,
        error: `Missing API key for ${providerLabel} (${activeModelId}). Open Settings → Herta AI (BYOK) to add your key or switch providers.`,
      }));
      hertaStore.setState({ isStreaming: false });
      return;
    }

    const newTurnContent = buildMultimodalUserInput({ text, metadataText, imageUrls });
    const cached = isSandbox ? null : interactionByChat.get(chatId);
    const hasValidChain = !isSandbox && activeProvider === 'gemini' && cached && cached.model === activeModelId && cached.id;
    const prevId = hasValidChain ? cached.id : null;

    const vs = vaultStore.getState();
    const ms = memoryStore.getState();
    const activeRef = getActiveUiCurio(vs);
    const activeRecord = activeRef ? vs.curios.find((c) => c.id === activeRef.id) : null;
    const activeCurio = activeRecord
      ? { id: activeRecord.id, title: activeRecord.title, mode: activeRef.mode }
      : null;
    const systemInstruction = buildHertaSystemPrompt({
      sectors: vs.sectors,
      curios: vs.curios,
      activeCurio,
      activeModel: bridges.getActiveModelMeta?.() || null,
      mqttSummary: bridges.getMqttSummary?.() || null,
      userMemories: ms.items,
      autoLearnEnabled: isSandbox ? false : ms.autoLearnEnabled,
      breakMyModel: effectiveBreakMyModel,
      sandboxActive: isSandbox,
      actionFirst: Boolean(settings.herta?.actionFirst),
      calendarStatus: getCalendarStatus(),
      trustedMacros: macroStore.getState().macros,
    });

    const tokenBreakdown = estimateDetailedTokenBreakdown({
      systemInstruction,
      messages: [...priorMessages, userMsg],
    });
    const turnStartedAt = Date.now();
    activeAbort = new AbortController();
    let committedText = '';

    try {
      const { modelUsed, providerUsed, interactionId, failovers, telemetry } = await runHertaTurn({
        settings,
        primaryModel: activeModelId,
        priorMessages,
        newTurnInput: newTurnContent,
        previousInteractionId: prevId,
        systemInstruction,
        bridges,
        signal: activeAbort.signal,
        onTextDelta: (delta) => patchBot((m) => ({ ...m, text: m.text + delta })),
        onRoundReset: () => patchBot((m) => ({ ...m, text: committedText })),
        onModelActive: ({ model }) => patchBot((m) => ({ ...m, model })),
        onFailover: ({ fromModel, toModel, status, reason, proactive }) => {
          patchBot((m) => ({ ...m, model: toModel }));
          updateSettings({ geminiModel: toModel });
          if (proactive) {
            vaultActions.toast(`${fromModel} in cooldown → routed to ${toModel}`, 'info');
          } else {
            vaultActions.toast(`${fromModel} hit ${status || reason} → auto-switched to ${toModel}`, 'warn');
          }
        },
        onToolStart: (tc) => {
          committedText = getBotMsg()?.text || committedText;
          patchBot((m) => ({
            ...m,
            toolCalls: [...m.toolCalls, { ...tc, status: 'running', response: null }],
          }));
        },
        onToolEnd: ({ id, response, attachment }) => patchBot((m) => {
          const prevUrls = Array.isArray(m.imageUrls) && m.imageUrls.length > 0
            ? m.imageUrls
            : m.imageUrl ? [m.imageUrl] : [];
          const nextUrls = attachment?.dataUrl ? [...prevUrls, attachment.dataUrl] : prevUrls;
          if (nextUrls.length > 0) sessionImages.set(botId, nextUrls);
          return {
            ...m,
            hadImage: Boolean(m.hadImage || nextUrls.length > 0),
            imageUrl: attachment?.dataUrl || m.imageUrl || null,
            imageUrls: nextUrls,
            toolCalls: m.toolCalls.map((tc) =>
              tc.id === id
                ? {
                  ...tc,
                  status: response?.status === 'PENDING_USER_CONFIRMATION' ? 'gate' : response?.ok ? 'done' : 'error',
                  response,
                }
                : tc,
            ),
          };
        }),
      });

      const resolvedModel = modelUsed || activeModelId;
      const finishedAt = Date.now();
      patchBot((m) => ({
        ...m,
        streaming: false,
        model: resolvedModel,
        text: m.text || (m.toolCalls.length > 0 ? 'Evidently, handled.' : ''),
        createdAt: m.createdAt || finishedAt,
      }));
      streamingMsgIds.delete(botId);

      const finalBot = getBotMsg();
      if (!isSandbox) {
        if (interactionId) {
          interactionByChat.set(chatId, { id: interactionId, model: resolvedModel });
        } else {
          interactionByChat.delete(chatId);
        }
        if (finalBot && (finalBot.text || finalBot.toolCalls.length > 0 || finalBot.hadImage)) {
          chatStorage.saveMessage(chatId, finalBot);
          const finalThread = {
            ...(hertaStore.getState().chats.find((c) => c.id === chatId) || updatedThreadAfterUser),
            updatedAt: finishedAt,
            model: resolvedModel,
            messageCount: priorMessages.length + 2,
          };
          upsertLocalThread(finalThread);
          chatStorage.saveThread(finalThread);
        }
      }

      const finalTelemetryEntry = {
        id: uid('tel'),
        chatId,
        ok: true,
        latencyMs: telemetry?.latencyMs ?? Math.max(0, finishedAt - turnStartedAt),
        rounds: telemetry?.rounds ?? 1,
        requestedModel: telemetry?.requestedModel || activeModelId,
        modelUsed: resolvedModel,
        providerUsed: providerUsed || inferProviderForModel(resolvedModel, settings),
        failovers: telemetry?.failovers || failovers || [],
        attempts: telemetry?.attempts || [],
        breakdown: estimateDetailedTokenBreakdown({
          systemInstruction,
          messages: [...priorMessages, userMsg, ...(finalBot ? [finalBot] : [])],
        }),
        ts: finishedAt,
      };
      hertaStore.setState((s) => ({
        isStreaming: false,
        turnTelemetry: [finalTelemetryEntry, ...(s.turnTelemetry || [])].slice(0, 25),
      }));
      playSFX('message');
    } catch (err) {
      const failedAt = Date.now();
      streamingMsgIds.delete(botId);
      const errMsg = err?.message || 'Request failed.';
      patchBot((m) => ({ ...m, streaming: false, error: errMsg }));
      const failedEntry = {
        id: uid('tel'),
        chatId,
        ok: false,
        error: errMsg,
        latencyMs: Math.max(0, failedAt - turnStartedAt),
        rounds: 0,
        requestedModel: activeModelId,
        modelUsed: activeModelId,
        providerUsed: activeProvider,
        failovers: [],
        attempts: [],
        breakdown: tokenBreakdown,
        ts: failedAt,
      };
      hertaStore.setState((s) => ({
        isStreaming: false,
        turnTelemetry: [failedEntry, ...(s.turnTelemetry || [])].slice(0, 25),
      }));
    } finally {
      streamingMsgIds.delete(botId);
      activeAbort = null;
    }
  },

  async runSynthesisChallenge(selectedCurios = []) {
    if (!Array.isArray(selectedCurios) || selectedCurios.length < 2) {
      vaultActions.toast('Select 2 or 3 Curio nodes to synthesize.', 'warn');
      return null;
    }
    const settings = settingsStore.getState();
    const activeModelId = settings.geminiModel || DEFAULT_GEMINI_MODEL;
    const activeProvider = inferProviderForModel(activeModelId, settings);
    if (!isProviderConfigured(activeProvider, settings)) {
      vaultActions.toast(`Configure an API key for ${PROVIDER_META[activeProvider]?.label || activeProvider} first.`, 'warn');
      return null;
    }
    const vs = vaultStore.getState();
    const prompt = buildSynthesisChallengePrompt(selectedCurios, vs.sectors);
    const challengeId = uid('syn');
    const title = `Boss Fight: ${selectedCurios.map((c) => c.title).join(' × ').slice(0, 64)}`;
    sandboxActions.setSynthesisChallenge({
      id: challengeId,
      title,
      sourceCurioIds: selectedCurios.map((c) => c.id),
      sourceTitles: selectedCurios.map((c) => c.title),
      responseText: '',
      loading: true,
      error: null,
      createdAt: Date.now(),
    });

    let text = '';
    try {
      await runHertaTurn({
        settings,
        primaryModel: activeModelId,
        priorMessages: [],
        newTurnInput: [{ type: 'text', text: prompt }],
        systemInstruction: buildHertaSystemPrompt({
          sectors: vs.sectors,
          curios: vs.curios,
          sandboxActive: true,
        }),
        tools: [],
        bridges,
        onTextDelta: (d) => {
          text += d;
          sandboxActions.setSynthesisChallenge({
            id: challengeId,
            title,
            sourceCurioIds: selectedCurios.map((c) => c.id),
            sourceTitles: selectedCurios.map((c) => c.title),
            responseText: text,
            loading: true,
            error: null,
            createdAt: Date.now(),
          });
        },
        onRoundReset: () => { text = ''; },
      });
      sandboxActions.setSynthesisChallenge({
        id: challengeId,
        title,
        sourceCurioIds: selectedCurios.map((c) => c.id),
        sourceTitles: selectedCurios.map((c) => c.title),
        responseText: text.trim() || 'No challenge generated.',
        loading: false,
        error: null,
        createdAt: Date.now(),
      });
      return text;
    } catch (err) {
      sandboxActions.setSynthesisChallenge({
        id: challengeId,
        title,
        sourceCurioIds: selectedCurios.map((c) => c.id),
        sourceTitles: selectedCurios.map((c) => c.title),
        responseText: text,
        loading: false,
        error: err?.message || 'Synthesis failed.',
        createdAt: Date.now(),
      });
      return null;
    }
  },

  async compressThread() {
    const cur = hertaStore.getState();
    if (cur.isStreaming || cur.isCompressing) return null;

    const priorMessages = cur.messages.filter((m) => !m.synthetic);
    if (priorMessages.length < 2) {
      vaultActions.toast('Need at least 2 messages to compress.', 'warn');
      return null;
    }

    const settings = settingsStore.getState();
    const activeModelId = settings.geminiModel || DEFAULT_GEMINI_MODEL;
    const activeProvider = inferProviderForModel(activeModelId, settings);
    if (!isProviderConfigured(activeProvider, settings)) {
      const label = PROVIDER_META[activeProvider]?.label || activeProvider;
      vaultActions.toast(`Configure an API key for ${label} before compressing.`, 'warn');
      return null;
    }

    const prevThread = cur.activeChatId ? cur.chats.find((c) => c.id === cur.activeChatId) : null;
    const prevTitle = prevThread?.title || 'Previous Session';
    const compressPrompt = [
      'Compress the entire conversation above into EXACTLY 5 dense, high-signal bullet points so we can continue in a fresh low-token chat.',
      'Cover: (1) core concepts/specs, (2) mistakes/traps spotted, (3) decisions/formulas locked in, (4) open questions, (5) concrete next step.',
      'No preamble, no fluff, preserve exact LaTeX formulas where helpful.',
    ].join('\n');

    hertaStore.setState({ isCompressing: true });
    let summaryText = '';
    try {
      const { modelUsed } = await runHertaTurn({
        settings,
        primaryModel: activeModelId,
        priorMessages,
        newTurnInput: [{ type: 'text', text: compressPrompt }],
        systemInstruction: 'You are a concise technical summarizer. Output exactly 5 dense bullet points.',
        tools: [],
        bridges,
        onTextDelta: (d) => { summaryText += d; },
        onRoundReset: () => { summaryText = ''; },
        onFailover: ({ fromModel, toModel, status, reason, proactive }) => {
          updateSettings({ geminiModel: toModel });
          vaultActions.toast(
            proactive
              ? `${fromModel} in cooldown → routed to ${toModel}`
              : `${fromModel} hit ${status || reason} → auto-switched to ${toModel}`,
            proactive ? 'info' : 'warn',
          );
        },
      });

      const cleanSummary = summaryText.trim();
      if (!cleanSummary) {
        throw new Error('Model returned an empty summary.');
      }

      const now = Date.now();
      const newChatId = uid('chat');
      const newTitle = generateChatTitle(`[Summary] ${prevTitle}`);
      const handoffUser = {
        id: uid('u'),
        role: 'user',
        text: `Continuation from compressed thread "${prevTitle}".`,
        toolCalls: [],
        hadImage: false,
        imageUrl: null,
        imageUrls: [],
        streaming: false,
        error: null,
        createdAt: now,
      };
      const handoffBot = {
        id: uid('h'),
        role: 'herta',
        text: cleanSummary,
        toolCalls: [],
        hadImage: false,
        imageUrl: null,
        imageUrls: [],
        streaming: false,
        error: null,
        model: modelUsed || activeModelId,
        createdAt: now + 1,
      };
      const newThread = {
        id: newChatId,
        title: newTitle,
        createdAt: now,
        updatedAt: now + 1,
        model: modelUsed || activeModelId,
        messageCount: 2,
      };

      if (cur.activeChatId) interactionByChat.delete(cur.activeChatId);
      upsertLocalThread(newThread);
      chatStorage.saveThread(newThread);
      chatStorage.saveMessage(newChatId, handoffUser);
      chatStorage.saveMessage(newChatId, handoffBot);
      chatStorage.setActiveChatId(newChatId);

      hertaStore.setState({
        activeChatId: newChatId,
        messages: [handoffUser, handoffBot],
        isCompressing: false,
      });
      subscribeMessagesForChat(newChatId);
      vaultActions.toast('Thread compressed into a fresh continuation chat.', 'success');
      return newThread;
    } catch (err) {
      hertaStore.setState({ isCompressing: false });
      vaultActions.toast(err?.message || 'Could not compress thread.', 'error');
      return null;
    }
  },
};

trashActions.registerRestoreHandler('chat', (data) => {
  const meta = data?.meta;
  const msgs = Array.isArray(data?.messages) ? data.messages : [];
  if (!meta?.id) return;
  upsertLocalThread(meta);
  chatStorage.saveThread(meta);
  msgs.forEach((m) => chatStorage.saveMessage(meta.id, m));
  chatStorage.setActiveChatId(meta.id);
  hertaStore.setState({ activeChatId: meta.id, messages: msgs });
});
