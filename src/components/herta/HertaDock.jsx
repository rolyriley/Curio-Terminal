import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { hertaStore, hertaActions } from '../../store/hertaStore.js';
import { memoryStore } from '../../store/memoryStore.js';
import { sandboxStore, sandboxActions } from '../../store/sandboxStore.js';
import {
  settingsStore,
  updateSettings,
  PROVIDER_META,
  getAvailableModelGroups,
  inferProviderForModel,
  isProviderConfigured,
} from '../../services/settings.js';
import {
  cooldownStore,
  cooldownManager,
  clearModelCooldown,
  formatCooldownRemaining,
} from '../../services/llmCooldowns.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { buildHertaSystemPrompt } from '../../services/herta/persona.js';
import { estimateDetailedTokenBreakdown, estimateThreadTokens } from '../../lib/contextWeight.js';
import { MessageBubble } from './MessageBubble.jsx';
import {
  IMAGE_ACCEPT, MAX_IMAGES_PER_MESSAGE, extractClipboardImageFiles, fileToImageAttachment,
} from '../../lib/imageAttach.js';
import { getSpeechRecognitionCtor, isSpeechRecognitionSupported } from '../../lib/speechInput.js';
import { SketchPad } from '../common/SketchPad.jsx';
import { BUILTIN_SLASH_MACROS, filterSlashMacros } from '../../lib/slashMacros.js';
import { slashMacroStore, slashMacroActions } from '../../store/slashMacroStore.js';

const EXAMINER_AUDIT_PROMPT = [
  'Grade the attached past-paper question + working (and mark scheme if attached) like a strict examiner.',
  '1) Output the exact score and mark-by-mark breakdown.',
  '2) Classify every dropped mark as: Careless / Forgotten / Unlearned.',
  '3) Propose concise draft Curios (Title, Vault, First-Principles Lore, Exam Spec, Negative Curio) ready to forge.',
].join('\n');

const QUICK_CHIPS = [
  { label: '📅 Check Schedule', prompt: 'Check my Google Calendar events for today and tomorrow, summarize what is coming up, and suggest study blocks.', send: true },
  { label: '📝 Examiner Audit', prompt: EXAMINER_AUDIT_PROMPT, send: true, requiresImages: true },
  { label: '🔍 Audit Curios', prompt: 'Read my Curios and check their factual accuracy, formulas, and traps from first principles.', send: true },
  { label: '⚡ Forge Curio', prompt: 'Help me forge a concise first-principles Curio about: ', send: false },
  { label: '🕸 Map Corrupted', prompt: 'Highlight my corrupted Curios on the knowledge graph and tell me which one to drill first.', send: true },
  { label: '🧊 Inspect 3D Model', prompt: 'Inspect the active 3D model in the Hologram Lab and give me a sharp DFM and structural critique.', send: true },
  { label: '📡 Hardware Check', prompt: 'Summarize the current MQTT hardware telemetry state and flag anything unusual.', send: true },
];

const formatKB = (b) => (!b ? '' : b < 1024 ? `${b} B` : `${Math.round(b / 1024)} KB`);

function formatRelativeTime(ts) {
  if (!ts) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(ts).toLocaleDateString();
}

export function HertaDock() {
  const chats = useStore(hertaStore, (s) => s.chats);
  const activeChatId = useStore(hertaStore, (s) => s.activeChatId);
  const syncMode = useStore(hertaStore, (s) => s.syncMode);
  const persistedMessages = useStore(hertaStore, (s) => s.messages);
  const turnTelemetry = useStore(hertaStore, (s) => s.turnTelemetry || []);
  const sandboxActive = useStore(sandboxStore, (s) => s.active);
  const sandboxMessages = useStore(sandboxStore, (s) => s.messages);
  const messages = sandboxActive ? sandboxMessages : persistedMessages;
  const breakMyModel = useStore(hertaStore, (s) => s.breakMyModel);
  const isStreaming = useStore(hertaStore, (s) => s.isStreaming);
  const isCompressing = useStore(hertaStore, (s) => s.isCompressing);
  const memoryItems = useStore(memoryStore, (s) => s.items);
  const autoLearnEnabled = useStore(memoryStore, (s) => s.autoLearnEnabled);
  const memoryCount = memoryItems.length;
  const sectors = useStore(vaultStore, (s) => s.sectors);
  const curios = useStore(vaultStore, (s) => s.curios);
  const settings = useStore(settingsStore);
  const cooldownState = useStore(cooldownStore);
  const model = settings.geminiModel;
  const activeProvider = inferProviderForModel(model, settings);
  const activeProviderReady = isProviderConfigured(activeProvider, settings);
  const activeProviderLabel = PROVIDER_META[activeProvider]?.label || activeProvider;
  const [, setCooldownTick] = useState(0);

  useEffect(() => {
    if (!cooldownState.active || cooldownState.active.length === 0) return undefined;
    const id = setInterval(() => setCooldownTick((n) => n + 1), 15000);
    return () => clearInterval(id);
  }, [cooldownState.active.length]);

  const attachments = useStore(hertaStore, (s) => s.stagedAttachments);
  const { contextWeight, detailedBreakdown } = useMemo(() => {
    const sys = buildHertaSystemPrompt({
      sectors,
      curios,
      userMemories: memoryItems,
      autoLearnEnabled: sandboxActive ? false : autoLearnEnabled,
      breakMyModel,
      sandboxActive,
    });
    return {
      contextWeight: estimateThreadTokens({
        systemInstruction: sys,
        messages,
        stagedImagesCount: attachments.length,
      }),
      detailedBreakdown: estimateDetailedTokenBreakdown({
        systemInstruction: sys,
        messages,
        stagedImagesCount: attachments.length,
      }),
    };
  }, [sectors, curios, memoryItems, autoLearnEnabled, breakMyModel, sandboxActive, messages, attachments.length]);
  const realMsgCount = useMemo(() => messages.filter((m) => !m.synthetic).length, [messages]);
  const [draft, setDraft] = useState('');
  const [sketchOpen, setSketchOpen] = useState(false);
  const [devToolsOpen, setDevToolsOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [listening, setListening] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [renamingId, setRenamingId] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');
  const speechSupported = isSpeechRecognitionSupported();
  const dockRef = useRef(null);
  const feedRef = useRef(null);
  const inputRef = useRef(null);
  const fileInputRef = useRef(null);
  const recognitionRef = useRef(null);
  const voiceBaseDraftRef = useRef('');
  const voiceAutoSendTimerRef = useRef(null);
  const latestDraftRef = useRef('');
  latestDraftRef.current = draft;
  const voiceAutoSend = Boolean(settings.herta?.voiceAutoSend);
  const actionFirst = Boolean(settings.herta?.actionFirst);
  const voiceAutoSendRef = useRef(voiceAutoSend);
  voiceAutoSendRef.current = voiceAutoSend;
  const attachmentsCountRef = useRef(0);
  attachmentsCountRef.current = attachments.length;

  useEffect(() => {
    const el = feedRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(() => () => {
    if (voiceAutoSendTimerRef.current) clearTimeout(voiceAutoSendTimerRef.current);
    try { recognitionRef.current?.abort(); } catch { /* noop */ }
    recognitionRef.current = null;
  }, []);

  const stopVoiceInput = () => {
    if (voiceAutoSendTimerRef.current) {
      clearTimeout(voiceAutoSendTimerRef.current);
      voiceAutoSendTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch { /* noop */ }
      recognitionRef.current = null;
    }
    setListening(false);
  };

  const toggleVoiceInput = () => {
    if (listening) {
      stopVoiceInput();
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return vaultActions.toast('Speech recognition is not supported in this browser.', 'warn');
    try {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';
      voiceBaseDraftRef.current = latestDraftRef.current.trim();
      rec.onresult = (event) => {
        let transcript = '';
        for (let i = 0; i < event.results.length; i += 1) {
          transcript += event.results[i][0]?.transcript || '';
        }
        const spoken = transcript.trim();
        const base = voiceBaseDraftRef.current;
        const nextText = base ? `${base}${spoken ? ` ${spoken}` : ''}` : spoken;
        setDraft(nextText);
        if (voiceAutoSendRef.current && nextText.trim()) {
          if (voiceAutoSendTimerRef.current) clearTimeout(voiceAutoSendTimerRef.current);
          voiceAutoSendTimerRef.current = setTimeout(() => {
            voiceAutoSendTimerRef.current = null;
            if (recognitionRef.current) {
              try { recognitionRef.current.stop(); } catch { /* noop */ }
              recognitionRef.current = null;
            }
            setListening(false);
            const toSend = latestDraftRef.current.trim();
            if (toSend && !hertaStore.getState().isStreaming) {
              const imgs = hertaStore.getState().stagedAttachments;
              setDraft('');
              if (imgs.length > 0) hertaActions.clearStagedAttachments();
              hertaActions.sendMessage(toSend, imgs.length > 0 ? { images: imgs } : undefined);
            }
          }, 1500);
        }
      };
      rec.onerror = (event) => {
        const err = event?.error;
        if (err === 'not-allowed' || err === 'service-not-allowed') {
          vaultActions.toast('Microphone permission denied.', 'warn');
        } else if (err && err !== 'aborted' && err !== 'no-speech') {
          vaultActions.toast(`Voice input error: ${err}`, 'warn');
        }
        if (voiceAutoSendTimerRef.current) clearTimeout(voiceAutoSendTimerRef.current);
        setListening(false);
        recognitionRef.current = null;
      };
      rec.onend = () => {
        setListening(false);
        recognitionRef.current = null;
      };
      recognitionRef.current = rec;
      rec.start();
      setListening(true);
    } catch (err) {
      setListening(false);
      recognitionRef.current = null;
      vaultActions.toast(err?.message || 'Could not start voice recognition.', 'warn');
    }
  };

  useEffect(() => {
    const onPtt = () => toggleVoiceInput();
    window.addEventListener('curio:ptt-toggle', onPtt);
    return () => window.removeEventListener('curio:ptt-toggle', onPtt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listening]);

  const addImageFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter(Boolean);
    if (files.length === 0) return 0;

    const remaining = Math.max(0, MAX_IMAGES_PER_MESSAGE - attachmentsCountRef.current);
    if (remaining === 0) {
      vaultActions.toast(`Maximum ${MAX_IMAGES_PER_MESSAGE} images per message.`, 'warn');
      return 0;
    }
    const chosen = files.slice(0, remaining);
    if (files.length > remaining) {
      vaultActions.toast(`Only attaching the first ${remaining} image(s) (max ${MAX_IMAGES_PER_MESSAGE} per message).`, 'warn');
    }
    attachmentsCountRef.current += chosen.length;

    const loaded = [];
    for (const file of chosen) {
      try {
        loaded.push(await fileToImageAttachment(file));
      } catch (err) {
        attachmentsCountRef.current = Math.max(0, attachmentsCountRef.current - 1);
        vaultActions.toast(err?.message || 'Could not attach image.', 'error');
      }
    }
    if (loaded.length > 0) {
      const { added } = hertaActions.stageAttachments(loaded);
      attachmentsCountRef.current = hertaStore.getState().stagedAttachments.length;
      return added;
    }
    return 0;
  };

  const customMacros = useStore(slashMacroStore, (s) => s.customMacros);
  const allMacros = useMemo(() => [...BUILTIN_SLASH_MACROS, ...customMacros], [customMacros]);
  const [slashIdx, setSlashIdx] = useState(0);
  const [addingMacro, setAddingMacro] = useState(false);
  const [newCmd, setNewCmd] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newPrompt, setNewPrompt] = useState('');
  const slashMatches = useMemo(() => filterSlashMacros(allMacros, draft), [allMacros, draft]);

  useEffect(() => {
    setSlashIdx(0);
  }, [draft]);

  const removeAttachment = (id) => {
    hertaActions.removeStagedAttachment(id);
  };

  const submit = () => {
    if ((!draft.trim() && attachments.length === 0) || isStreaming) return;
    if (listening) stopVoiceInput();
    const text = draft;
    const imgs = attachments;
    setDraft('');
    hertaActions.clearStagedAttachments();
    hertaActions.sendMessage(text, { images: imgs });
  };

  const handleChip = (chip) => {
    if (chip.requiresImages && attachments.length === 0) {
      setDraft(chip.prompt);
      inputRef.current?.focus();
      vaultActions.toast(`Attach up to ${MAX_IMAGES_PER_MESSAGE} images (question, working, mark scheme) then press Send.`, 'info');
      return;
    }
    if (chip.send) {
      const imgs = attachments;
      if (imgs.length > 0) hertaActions.clearStagedAttachments();
      hertaActions.sendMessage(chip.prompt, imgs.length > 0 ? { images: imgs } : undefined);
    } else {
      setDraft(chip.prompt);
      inputRef.current?.focus();
    }
  };

  const handlePaste = (e) => {
    const { files, hasPlainText } = extractClipboardImageFiles(e.clipboardData);
    if (files.length === 0) return;
    if (!hasPlainText) e.preventDefault();
    addImageFiles(files);
  };

  const handleDragOver = (e) => {
    if (!Array.from(e.dataTransfer?.types || []).includes('Files')) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    setDragging(true);
  };

  const handleDragLeave = (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer?.files?.length) addImageFiles(e.dataTransfer.files);
  };

  const modelGroups = getAvailableModelGroups(settings);
  const now = Date.now();
  const activeCooldownMap = new Map(
    (cooldownState.active || [])
      .filter((c) => c.until > now)
      .map((c) => [c.model, { ...c, remainingMs: c.until - now }]),
  );
  const activeCooldown = activeCooldownMap.get(model) || null;

  const formatModelLabel = (id, provider) => {
    const cd = activeCooldownMap.get(id);
    if (cd) return `${id} (cooldown ${formatCooldownRemaining(cd.remainingMs)})`;
    if (!isProviderConfigured(provider, settings)) return `${id} (no key)`;
    return id;
  };

  const handleModelChange = (nextModel) => {
    if (cooldownManager.isInCooldown(nextModel)) {
      clearModelCooldown(nextModel);
      vaultActions.toast(`Cooldown cleared for ${nextModel} — ready to retry.`, 'info');
    }
    updateSettings({ geminiModel: nextModel });
  };

  const activeChat = activeChatId ? chats.find((c) => c.id === activeChatId) : null;

  const handleNewChat = () => {
    hertaActions.clearStagedAttachments();
    setHistoryOpen(false);
    setRenamingId(null);
    hertaActions.startNewChat();
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleSelectChat = (chatId) => {
    hertaActions.clearStagedAttachments();
    setRenamingId(null);
    setHistoryOpen(false);
    hertaActions.selectChat(chatId);
  };

  const startRename = (e, chat) => {
    e.stopPropagation();
    setRenamingId(chat.id);
    setRenameDraft(chat.title);
  };

  const commitRename = (chatId) => {
    if (renameDraft.trim()) hertaActions.renameChat(chatId, renameDraft.trim());
    setRenamingId(null);
    setRenameDraft('');
  };

  const handleDeleteChat = (e, chat) => {
    e.stopPropagation();
    vaultActions.openConfirm(
      'Delete Chat Thread?',
      `Delete "${chat.title}" and all ${chat.messageCount || 0} saved message(s)?`,
      () => hertaActions.deleteChat(chat.id),
    );
  };

  return (
    <div
      ref={dockRef}
      data-herta-dock="true"
      className="relative flex flex-col h-full overflow-hidden"
      onPaste={handlePaste}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Header */}
      <div className="p-3 border-b border-slate-800/80 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-600/45 to-cyan-500/25 border border-violet-400/55 flex items-center justify-center text-xs font-mono font-bold text-white glow-violet shrink-0">
            #83
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">The Herta // Terminal</div>
            <div className="text-[10px] font-mono text-slate-400 flex flex-wrap items-center gap-1 mt-0.5">
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${activeProviderReady && !activeCooldown ? 'bg-emerald-400' : 'bg-amber-400'}`} />
              <select
                aria-label="Select LLM model"
                value={model}
                disabled={isStreaming || isCompressing}
                onChange={(e) => handleModelChange(e.target.value)}
                className="bg-void/90 border border-violet-500/30 hover:border-cyan-400/50 rounded-md px-1.5 py-0.5 text-[10px] font-mono text-cyan-200 max-w-[132px] outline-none cursor-pointer disabled:opacity-50"
              >
                <optgroup label="Google Gemini">
                  {modelGroups.gemini.map((m) => (
                    <option key={m} value={m}>{formatModelLabel(m, 'gemini')}</option>
                  ))}
                </optgroup>
                <optgroup label="OpenAI / Compatible">
                  {modelGroups.openai.map((m) => (
                    <option key={m} value={m}>{formatModelLabel(m, 'openai')}</option>
                  ))}
                </optgroup>
                <optgroup label="Anthropic Claude">
                  {modelGroups.claude.map((m) => (
                    <option key={m} value={m}>{formatModelLabel(m, 'anthropic')}</option>
                  ))}
                </optgroup>
                {modelGroups.custom.length > 0 && (
                  <optgroup label="Custom">
                    {modelGroups.custom.map((m) => (
                      <option key={m} value={m}>{formatModelLabel(m, inferProviderForModel(m, settings))}</option>
                    ))}
                  </optgroup>
                )}
              </select>
              <span
                title={`Estimated request size: system ${contextWeight.systemTokens} + chat ${contextWeight.historyTokens} + images ${contextWeight.imageTokens} tokens`}
                className={`px-1.5 py-0.5 rounded border text-[9px] font-mono shrink-0 ${
                  contextWeight.level === 'red'
                    ? 'bg-rose-950/70 border-rose-500/55 text-rose-200'
                    : contextWeight.level === 'amber'
                      ? 'bg-amber-950/60 border-amber-500/50 text-amber-200'
                      : 'bg-void/80 border-slate-700/80 text-slate-300'
                }`}
              >
                {contextWeight.label}
              </span>
              <button
                type="button"
                disabled={isStreaming || isCompressing || realMsgCount < 2}
                onClick={() => hertaActions.compressThread()}
                title="Distill current thread into 5 dense bullets and start a fresh continuation chat"
                aria-label="Compress Thread"
                className="px-1.5 py-0.5 rounded border border-violet-500/35 hover:border-cyan-400/60 bg-abyss text-[9px] font-mono text-violet-200 hover:text-cyan-200 cursor-pointer disabled:opacity-35 shrink-0"
              >
                {isCompressing ? 'Compressing…' : 'Compress'}
              </button>
              {!activeProviderReady && <span className="text-[9px] text-amber-300 shrink-0">no key</span>}
              {activeProviderReady && activeCooldown && (
                <span className="text-[9px] text-amber-300 shrink-0">
                  cd {formatCooldownRemaining(activeCooldown.remainingMs)}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => vaultActions.setModal('memory')}
            title={`Operator Memory (${memoryCount} saved facts)`}
            aria-label="Open Memory Manager"
            className="btn !px-2 !py-1 !text-[10px] relative cursor-pointer !text-violet-200 !border-violet-500/35 hover:!border-cyan-400/55"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9.5 4a3 3 0 00-3 3 2.8 2.8 0 00-2 2.7 2.8 2.8 0 001.2 2.3A3 3 0 007 17.5V18a2 2 0 002 2h1V4h-.5zM14.5 4a3 3 0 013 3 2.8 2.8 0 012 2.7 2.8 2.8 0 01-1.2 2.3A3 3 0 0117 17.5V18a2 2 0 01-2 2h-1V4h.5z" />
            </svg>
            {memoryCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-3.5 h-3.5 px-0.5 rounded-full bg-violet-600 text-white text-[8px] font-mono leading-none flex items-center justify-center border border-void">
                {memoryCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setDevToolsOpen((v) => !v)}
            title="Herta DevTools: Token Breakdown, Latency & Failover Trace"
            aria-label="Toggle Herta DevTools"
            aria-expanded={devToolsOpen}
            className={`btn !px-2 !py-1 !text-[10px] cursor-pointer ${devToolsOpen ? 'chip-active' : '!text-slate-400'}`}
          >
            {'{ }'}
          </button>
          <button
            type="button"
            onClick={handleNewChat}
            title="Start a new chat thread"
            aria-label="New Chat"
            className="btn !px-2 !py-1 !text-[10px] cursor-pointer !text-cyan-200 !border-cyan-500/35 hover:!border-cyan-400/65"
          >
            + New
          </button>
          <button type="button" onClick={() => updateSettings({ ui: { dockOpen: false } })} className="btn !px-2 !py-1 xl:hidden cursor-pointer">
            ✕
          </button>
        </div>
      </div>

      {/* Collapsible Herta DevTools Token & Latency Inspector */}
      {devToolsOpen && (
        <div className="shrink-0 border-b border-cyan-500/25 bg-abyss/95 px-3 py-2.5 space-y-2 text-[10px] font-mono animate-in">
          <div className="flex items-center justify-between gap-2">
            <span className="hud-label !text-cyan-300">DevTools Inspector</span>
            <div className="flex items-center gap-2">
              <span className="text-slate-400">
                {activeProviderLabel} • <span className="text-cyan-200">{model}</span>
              </span>
              {turnTelemetry.length > 0 && (
                <button
                  type="button"
                  onClick={() => hertaActions.clearTurnTelemetry()}
                  className="text-slate-500 hover:text-rose-300 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 text-center">
            <div className="p-1.5 rounded bg-void border border-slate-800">
              <div className="text-[8px] text-slate-500">SYSTEM</div>
              <div className="text-violet-200 font-bold">{detailedBreakdown.systemPromptTokens}</div>
            </div>
            <div className="p-1.5 rounded bg-void border border-slate-800">
              <div className="text-[8px] text-slate-500">MEMORY</div>
              <div className="text-emerald-200 font-bold">{detailedBreakdown.memoryTokens}</div>
            </div>
            <div className="p-1.5 rounded bg-void border border-slate-800">
              <div className="text-[8px] text-slate-500">HISTORY</div>
              <div className="text-cyan-200 font-bold">{detailedBreakdown.chatHistoryTokens}</div>
            </div>
            <div className="p-1.5 rounded bg-void border border-slate-800">
              <div className="text-[8px] text-slate-500">TOOLS</div>
              <div className="text-amber-200 font-bold">{detailedBreakdown.toolResultTokens}</div>
            </div>
            <div className="p-1.5 rounded bg-void border border-slate-800">
              <div className="text-[8px] text-slate-500">IMAGES</div>
              <div className="text-rose-200 font-bold">{detailedBreakdown.imageTokens}</div>
            </div>
            <div className="p-1.5 rounded bg-void border border-cyan-500/35">
              <div className="text-[8px] text-slate-400">TOTAL</div>
              <div className="text-white font-bold">{detailedBreakdown.totalTokens}</div>
            </div>
          </div>

          <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
            {turnTelemetry.length === 0 ? (
              <div className="text-slate-500 py-1">Send a turn to inspect latency, rounds, and failover traces.</div>
            ) : turnTelemetry.slice(0, 8).map((entry) => (
              <div key={entry.id} className="p-1.5 rounded bg-void/90 border border-slate-800 space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className={entry.ok ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}>
                    {entry.providerUsed}:{entry.modelUsed}
                  </span>
                  <span className="text-slate-300 shrink-0">
                    {entry.latencyMs} ms • {entry.rounds}r
                  </span>
                </div>
                {entry.failovers?.length > 0 && (
                  <div className="text-amber-200 space-y-0.5">
                    {entry.failovers.map((fo, i) => (
                      <div key={i}>
                        ↪ r{fo.round}: {fo.fromModel} → {fo.toModel} ({fo.status || fo.reason})
                      </div>
                    ))}
                  </div>
                )}
                {!entry.ok && entry.error && (
                  <div className="text-rose-300 truncate">{entry.error}</div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Chat History Selector & Drawer */}
      <div className="relative shrink-0 border-b border-slate-800/70 bg-void/55">
        <button
          type="button"
          onClick={() => { setHistoryOpen((v) => !v); setRenamingId(null); }}
          className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-white/5 transition-colors cursor-pointer"
          aria-expanded={historyOpen}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${syncMode === 'cloud' ? 'bg-emerald-400' : 'bg-amber-400/80'}`}
              title={syncMode === 'cloud' ? 'Synced to Cloud Firestore' : 'Saved locally (sign in to sync)'}
            />
            <span className="text-[11px] font-mono text-slate-200 truncate">
              {activeChat ? activeChat.title : 'New Chat'}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0 text-[10px] font-mono text-slate-400">
            <span className="px-1.5 py-0.2 rounded bg-abyss border border-slate-800">{chats.length}</span>
            <span>{historyOpen ? '▴' : '▾'}</span>
          </div>
        </button>

        {historyOpen && (
          <div className="absolute inset-x-0 top-full z-30 glass-strong border-b border-violet-500/35 shadow-2xl max-h-72 overflow-y-auto p-2 space-y-1 animate-in">
            <div className="flex items-center justify-between px-2 py-1">
              <span className="hud-label">Chat History ({syncMode === 'cloud' ? 'Cloud' : 'Local'})</span>
              <button
                type="button"
                onClick={handleNewChat}
                className="text-[10px] font-mono text-cyan-300 hover:underline cursor-pointer"
              >
                + New Chat
              </button>
            </div>
            {chats.length === 0 ? (
              <p className="text-[11px] font-mono text-slate-500 py-4 text-center">
                No saved chats yet. Send a message to start one.
              </p>
            ) : (
              chats.map((chat) => {
                const isActive = chat.id === activeChatId;
                const isRenaming = renamingId === chat.id;
                return (
                  <div
                    key={chat.id}
                    onClick={() => !isRenaming && handleSelectChat(chat.id)}
                    className={`group rounded-xl px-2.5 py-2 border transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-violet-600/20 border-violet-400/50'
                        : 'bg-void/60 border-transparent hover:border-slate-700 hover:bg-white/5'
                    }`}
                  >
                    {isRenaming ? (
                      <form
                        onSubmit={(e) => { e.preventDefault(); commitRename(chat.id); }}
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center gap-1"
                      >
                        <input
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') { e.stopPropagation(); setRenamingId(null); }
                          }}
                          maxLength={40}
                          autoFocus
                          className="input-hud flex-1 !py-0.5 !px-2 !text-[11px] font-mono"
                        />
                        <button type="submit" className="btn btn-primary !py-0.5 !px-2 !text-[10px] cursor-pointer">Save</button>
                      </form>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white truncate">{chat.title}</div>
                          <div className="text-[9px] font-mono text-slate-400 flex items-center gap-1.5 mt-0.5">
                            <span>{formatRelativeTime(chat.updatedAt)}</span>
                            <span>•</span>
                            <span>{chat.messageCount || 0} msg{chat.messageCount === 1 ? '' : 's'}</span>
                            <span className="truncate opacity-70">{chat.model}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                          <button
                            type="button"
                            onClick={(e) => startRename(e, chat)}
                            title="Rename chat"
                            aria-label={`Rename ${chat.title}`}
                            className="p-1 rounded text-[10px] text-slate-400 hover:text-cyan-300 hover:bg-cyan-500/10 cursor-pointer"
                          >
                            ✎
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteChat(e, chat)}
                            title="Delete chat"
                            aria-label={`Delete ${chat.title}`}
                            className="p-1 rounded text-[10px] text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* BYOK Warning Banner */}
      {!activeProviderReady && (
        <div className="mx-3 mt-3 p-3 rounded-xl bg-amber-950/35 border border-amber-500/45 space-y-2 shrink-0">
          <p className="text-[11px] text-amber-100 leading-relaxed">
            &ldquo;Bring your own {activeProviderLabel} API key in Settings — or pick a configured model from the header. Even an Emanator of Erudition isn&rsquo;t running a charity for your compute.&rdquo;
          </p>
          <button type="button" onClick={() => vaultActions.setModal('settings')} className="btn btn-gold w-full !py-1 !text-[10px] cursor-pointer">
            Open Settings → Herta AI (BYOK)
          </button>
        </div>
      )}

      {/* Zero-Trace Sandbox Banner */}
      {sandboxActive && (
        <div className="mx-3 mt-2 px-2.5 py-1.5 rounded-lg bg-amber-950/50 border border-dashed border-amber-400/70 flex items-center justify-between gap-2 text-[10px] font-mono text-amber-200 shrink-0">
          <span>◌ SANDBOX — ZERO TRACE (NOT SAVED)</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const lastBot = [...messages].reverse().find((m) => m.role === 'herta' && !m.synthetic && m.text);
                if (!lastBot) return vaultActions.toast('No reply to promote yet.', 'info');
                vaultStore.setState({
                  editingCurioId: null,
                  forgeDraft: { title: 'Sandbox Insight', lore: lastBot.text },
                  centerTab: 'forge',
                });
              }}
              className="text-cyan-300 hover:underline cursor-pointer"
            >
              Promote
            </button>
            <button type="button" onClick={() => sandboxActions.exitSandbox()} className="text-amber-300 hover:text-white cursor-pointer">
              Exit
            </button>
          </div>
        </div>
      )}

      {/* Message Feed */}
      <div ref={feedRef} className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
        {messages.map((m) => (
          <MessageBubble
            key={m.id}
            msg={m}
            onFork={sandboxActive ? null : hertaActions.forkChatFromMessage}
          />
        ))}
      </div>

      {/* Quick Chips + Input */}
      <div className="p-3 border-t border-slate-800/80 space-y-2 shrink-0 bg-void/45">
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            disabled={isStreaming}
            onClick={() => hertaActions.toggleBreakMyModel()}
            aria-pressed={breakMyModel}
            title="Reverse Feynman adversarial mode: hunt hidden assumptions, edge cases, counterexamples & broken causal steps"
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono transition-colors cursor-pointer disabled:opacity-40 ${
              breakMyModel
                ? 'bg-rose-500/20 border-rose-400/70 text-rose-100'
                : 'bg-abyss border-violet-500/25 hover:border-rose-400/55 text-slate-300 hover:text-rose-200'
            }`}
          >
            🧪 Break My Model{breakMyModel ? ' ON' : ''}
          </button>
          <button
            type="button"
            onClick={() => updateSettings({ herta: { actionFirst: !actionFirst } })}
            aria-pressed={actionFirst}
            title="Action-First replies: tight 1–2 line confirmations for imperative tool commands"
            className={`px-2 py-1 rounded-lg border text-[10px] font-mono transition-colors cursor-pointer ${
              actionFirst
                ? 'bg-cyan-500/20 border-cyan-400/70 text-cyan-100'
                : 'bg-abyss border-violet-500/25 hover:border-cyan-400/55 text-slate-300 hover:text-cyan-200'
            }`}
          >
            ⚡ Action-First{actionFirst ? ' ON' : ''}
          </button>
          {speechSupported && (
            <button
              type="button"
              onClick={() => updateSettings({ herta: { voiceAutoSend: !voiceAutoSend } })}
              aria-pressed={voiceAutoSend}
              title="Auto-Send after ~1.5s of voice silence (Alt+Space push-to-talk)"
              className={`px-2 py-1 rounded-lg border text-[10px] font-mono transition-colors cursor-pointer ${
                voiceAutoSend
                  ? 'bg-emerald-500/20 border-emerald-400/70 text-emerald-100'
                  : 'bg-abyss border-slate-700 text-slate-400 hover:text-emerald-200'
              }`}
            >
              🎙 Auto-Send{voiceAutoSend ? ' ON' : ''}
            </button>
          )}
          {QUICK_CHIPS.map((c) => (
            <button
              key={c.label}
              type="button"
              disabled={isStreaming}
              onClick={() => handleChip(c)}
              className="px-2 py-1 rounded-lg bg-abyss border border-violet-500/25 hover:border-cyan-400/55 text-[10px] font-mono text-slate-300 hover:text-cyan-200 transition-colors cursor-pointer disabled:opacity-40"
            >
              {c.label}
            </button>
          ))}
        </div>

        {attachments.length > 0 && (
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              {attachments.map((img) => {
                const meta = [img.width && img.height ? `${img.width}×${img.height}` : '', formatKB(img.sizeBytes)].filter(Boolean).join(' • ');
                return (
                  <div key={img.id} className="relative group" title={meta ? `${img.name} (${meta})` : img.name}>
                    <img src={img.dataUrl} alt={img.name} className="w-14 h-14 object-cover rounded-lg border border-cyan-500/45 bg-void" />
                    <button
                      type="button"
                      onClick={() => removeAttachment(img.id)}
                      aria-label={`Remove ${img.name}`}
                      className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-[9px] leading-none flex items-center justify-center border border-void cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="text-[9px] font-mono text-cyan-300/80">
              {attachments.length}/{MAX_IMAGES_PER_MESSAGE} attached — Ctrl+V paste or drop more
            </div>
          </div>
        )}

        {sketchOpen && (
          <div data-sketchpad="true">
            <SketchPad
              compact
              title="Draw → Herta"
              onClose={() => setSketchOpen(false)}
              onSendToHerta={(att) => {
                const { added, capped } = hertaActions.stageAttachments([att]);
                if (added > 0) {
                  setSketchOpen(false);
                  vaultActions.toast('Sketch attached.', 'success');
                  inputRef.current?.focus();
                } else if (capped) {
                  vaultActions.toast(`Maximum ${MAX_IMAGES_PER_MESSAGE} images per message.`, 'warn');
                }
              }}
              onSketchToLatex={(att, prompt) => {
                setSketchOpen(false);
                hertaActions.sendMessage(prompt, { images: [att] });
              }}
            />
          </div>
        )}

        {(slashMatches.length > 0 || addingMacro) && (
          <div className="rounded-xl bg-abyss/95 border border-violet-500/45 p-2 space-y-1.5 text-[11px] font-mono shadow-xl animate-in max-h-52 overflow-y-auto">
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="hud-label !text-[9px]">/slash Prompt Macros</span>
              <button
                type="button"
                onClick={() => setAddingMacro((v) => !v)}
                className="text-[10px] text-cyan-300 hover:underline cursor-pointer"
              >
                {addingMacro ? 'Cancel' : '+ Custom'}
              </button>
            </div>
            {addingMacro && (
              <div className="p-2 rounded-lg bg-void border border-slate-800 space-y-1.5">
                <div className="flex gap-1">
                  <input value={newCmd} onChange={(e) => setNewCmd(e.target.value)} placeholder="/cmd" className="input-hud !w-24 !py-1 !text-[10px]" />
                  <input value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder="Label" className="input-hud flex-1 !py-1 !text-[10px]" />
                </div>
                <textarea rows={2} value={newPrompt} onChange={(e) => setNewPrompt(e.target.value)} placeholder="Prompt template text..." className="input-hud !py-1 !text-[10px] resize-none" />
                <button
                  type="button"
                  onClick={() => {
                    const saved = slashMacroActions.addMacro({ command: newCmd, label: newLabel, prompt: newPrompt });
                    if (!saved) return vaultActions.toast('Enter command and prompt template.', 'warn');
                    setNewCmd(''); setNewLabel(''); setNewPrompt(''); setAddingMacro(false);
                    setDraft(saved.prompt);
                    vaultActions.toast(`Saved ${saved.command} macro.`, 'success');
                  }}
                  className="btn btn-primary !py-1 !px-2.5 !text-[10px] cursor-pointer"
                >
                  Save Macro
                </button>
              </div>
            )}
            {slashMatches.map((m, i) => (
              <div
                key={m.id}
                onClick={() => {
                  setDraft(m.prompt);
                  inputRef.current?.focus();
                }}
                className={`px-2 py-1.5 rounded-lg flex items-center justify-between gap-2 cursor-pointer border ${
                  i === slashIdx ? 'bg-violet-600/25 border-violet-400/50 text-white' : 'border-transparent hover:bg-white/5 text-slate-300'
                }`}
              >
                <div className="min-w-0">
                  <span className="text-cyan-300 font-bold mr-2">{m.command}</span>
                  <span className="text-[10px] text-slate-300">{m.label}</span>
                </div>
                {!m.builtin && (
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); slashMacroActions.deleteMacro(m.id); }}
                    className="text-rose-400 text-[10px] cursor-pointer"
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="flex gap-1.5 items-end">
          <input
            ref={fileInputRef}
            type="file"
            accept={IMAGE_ACCEPT}
            multiple
            className="hidden"
            onChange={(e) => { addImageFiles(e.target.files); e.target.value = ''; }}
          />
          <button
            type="button"
            disabled={isStreaming || attachments.length >= MAX_IMAGES_PER_MESSAGE}
            onClick={() => fileInputRef.current?.click()}
            title="Attach image(s) (or Ctrl+V paste / drag & drop)"
            aria-label="Attach image(s)"
            className="btn !py-2.5 !px-2 shrink-0 cursor-pointer"
          >
            📎
          </button>
          <button
            type="button"
            disabled={isStreaming || attachments.length >= MAX_IMAGES_PER_MESSAGE}
            onClick={() => setSketchOpen((v) => !v)}
            title="Open Pen-Tablet Scratchpad (Draw → Herta)"
            aria-label="Toggle pen scratchpad"
            aria-pressed={sketchOpen}
            className={`btn !py-2.5 !px-2 shrink-0 cursor-pointer ${sketchOpen ? 'chip-active' : '!text-violet-200 hover:!text-cyan-200'}`}
          >
            ✎
          </button>
          {speechSupported && (
            <button
              type="button"
              disabled={isStreaming}
              onClick={toggleVoiceInput}
              title={listening ? 'Stop voice input' : 'Voice input (speech-to-text, Alt+Space)'}
              aria-label={listening ? 'Stop voice input' : 'Start voice input'}
              aria-pressed={listening}
              className={`btn !py-2.5 !px-2.5 shrink-0 cursor-pointer ${
                listening ? '!border-rose-400/75 !bg-rose-500/20 !text-rose-200 animate-pulse' : '!text-slate-300 hover:!text-cyan-200'
              }`}
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 14a3 3 0 003-3V6a3 3 0 10-6 0v5a3 3 0 003 3z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-14 0M12 18v4m-3 0h6" />
              </svg>
            </button>
          )}
          <textarea
            id="herta-chat-input"
            ref={inputRef}
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (slashMatches.length > 0) {
                if (e.key === 'ArrowDown') { e.preventDefault(); setSlashIdx((i) => (i + 1) % slashMatches.length); return; }
                if (e.key === 'ArrowUp') { e.preventDefault(); setSlashIdx((i) => (i - 1 + slashMatches.length) % slashMatches.length); return; }
                if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                  e.preventDefault();
                  const chosen = slashMatches[Math.min(slashIdx, slashMatches.length - 1)];
                  if (chosen) setDraft(chosen.prompt);
                  return;
                }
                if (e.key === 'Escape') { e.preventDefault(); setDraft(''); return; }
              }
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
            }}
            placeholder="Ask Herta, type / for macros, or Ctrl+V an image..."
            className="input-hud flex-1 !py-2 !text-xs resize-none"
          />
          {isStreaming ? (
            <button type="button" onClick={() => hertaActions.stopStreaming()} className="btn btn-danger !py-2.5 !px-3 cursor-pointer">Stop</button>
          ) : (
            <button type="button" disabled={!draft.trim() && attachments.length === 0} onClick={submit} className="btn btn-primary !py-2.5 !px-3 cursor-pointer">Send</button>
          )}
        </div>
      </div>

      {dragging && (
        <div className="absolute inset-0 z-20 bg-violet-950/75 backdrop-blur-sm border-2 border-dashed border-cyan-400 flex items-center justify-center pointer-events-none">
          <div className="text-center space-y-1 px-4">
            <div className="text-sm font-extrabold font-mono text-cyan-200 text-glow-cyan">DROP IMAGE FOR THE HERTA</div>
            <div className="text-[10px] font-mono text-violet-200">PNG • JPG • WebP • GIF • HEIC • BMP (max {MAX_IMAGES_PER_MESSAGE})</div>
          </div>
        </div>
      )}
    </div>
  );
}
