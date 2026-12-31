/**
 * STORAGE INVARIANT: Attached image data URLs (imageUrl / imageUrls) live
 * strictly in session React memory. NEVER persist raw base64 image strings to
 * Firestore or localStorage — use sanitizeMessagesForStorage() if history
 * persistence is ever added.
 */
import { createStore } from './createStore.js';
import { vaultStore } from './vaultStore.js';
import { settingsStore, DEFAULT_GEMINI_MODEL } from '../services/settings.js';
import { buildHertaSystemPrompt } from '../services/herta/persona.js';
import { getActiveUiCurio } from '../services/herta/curioQuery.js';
import { streamHertaTurn } from '../services/herta/client.js';
import { normalizeImageUrls, buildMultimodalUserInput } from '../lib/imageAttach.js';
import { uid } from '../lib/schema.js';
import { playSFX } from '../lib/audio.js';

const bridges = {
  capture3DModel: null,
  getActiveModelMeta: null,
  proposeMqttPublish: null,
  getMqttSummary: null,
};

export const hertaStore = createStore({
  messages: [
    {
      id: 'welcome',
      role: 'herta',
      text: 'Oh? I stepped away from the Clock Tower personally instead of sending a puppet — so make it worth my while. Pitch a real problem, or tell me to **audit or forge a Curio**, **map corrupted nodes**, **inspect a 3D model**, or **draft a safe MQTT command**.',
      toolCalls: [],
      streaming: false,
      error: null,
    },
  ],
  previousInteractionId: null,
  previousModel: null,
  isStreaming: false,
});

let activeAbort = null;

export const hertaActions = {
  registerBridges(partial) {
    Object.assign(bridges, partial);
  },

  clearChat() {
    if (activeAbort) activeAbort.abort();
    activeAbort = null;
    hertaStore.setState({
      isStreaming: false,
      previousInteractionId: null,
      previousModel: null,
      messages: [
        {
          id: uid('msg'),
          role: 'herta',
          text: 'Cleared. Bring me something bold before I hand this terminal back to a puppet~',
          toolCalls: [],
          streaming: false,
          error: null,
        },
      ],
    });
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

  async sendMessage(rawText, { imageDataUrl = null, images = [], metadataText = null } = {}) {
    const text = String(rawText || '').trim();
    const imageUrls = normalizeImageUrls({ imageDataUrl, images });
    if (!text && imageUrls.length === 0) return;
    if (hertaStore.getState().isStreaming) return;

    const { geminiApiKey, geminiModel } = settingsStore.getState();
    const activeModelId = geminiModel || DEFAULT_GEMINI_MODEL;
    const userMsg = {
      id: uid('u'),
      role: 'user',
      text,
      imageUrl: imageUrls[0] || null,
      imageUrls,
      toolCalls: [],
      streaming: false,
      error: null,
    };
    const botId = uid('h');
    const botMsg = { id: botId, role: 'herta', text: '', toolCalls: [], streaming: true, error: null };

    hertaStore.setState((s) => ({ messages: [...s.messages, userMsg, botMsg], isStreaming: true }));

    if (!geminiApiKey) {
      hertaStore.setState((s) => ({
        isStreaming: false,
        messages: s.messages.map((m) =>
          m.id === botId
            ? { ...m, streaming: false, error: 'Missing Gemini API key. Open Settings → Herta AI (BYOK) to add your key.' }
            : m,
        ),
      }));
      return;
    }

    const userInput = buildMultimodalUserInput({ text, metadataText, imageUrls });

    const vs = vaultStore.getState();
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
    });

    const cur = hertaStore.getState();
    const prevId = cur.previousModel === activeModelId ? cur.previousInteractionId : null;

    activeAbort = new AbortController();
    const patchBot = (updater) => {
      hertaStore.setState((s) => ({
        messages: s.messages.map((m) => (m.id === botId ? updater(m) : m)),
      }));
    };

    try {
      const { interactionId } = await streamHertaTurn({
        apiKey: geminiApiKey,
        model: activeModelId,
        previousInteractionId: prevId,
        userInput,
        systemInstruction,
        bridges,
        signal: activeAbort.signal,
        onTextDelta: (delta) => patchBot((m) => ({ ...m, text: m.text + delta })),
        onToolStart: (tc) => patchBot((m) => ({
          ...m,
          toolCalls: [...m.toolCalls, { ...tc, status: 'running', response: null }],
        })),
        onToolEnd: ({ id, response, attachment }) => patchBot((m) => {
          const prevUrls = Array.isArray(m.imageUrls) && m.imageUrls.length > 0
            ? m.imageUrls
            : m.imageUrl ? [m.imageUrl] : [];
          const nextUrls = attachment?.dataUrl ? [...prevUrls, attachment.dataUrl] : prevUrls;
          return {
            ...m,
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

      patchBot((m) => ({ ...m, streaming: false, text: m.text || (m.toolCalls.length > 0 ? 'Evidently, handled.' : '') }));
      hertaStore.setState({
        previousInteractionId: interactionId || null,
        previousModel: activeModelId,
        isStreaming: false,
      });
      playSFX('message');
    } catch (err) {
      patchBot((m) => ({ ...m, streaming: false, error: err?.message || 'Request failed.' }));
      hertaStore.setState({ isStreaming: false });
    } finally {
      activeAbort = null;
    }
  },
};
