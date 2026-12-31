import { createStore } from './createStore.js';
import { vaultStore } from './vaultStore.js';
import { settingsStore } from '../services/settings.js';
import { buildHertaSystemPrompt } from '../services/herta/persona.js';
import { streamHertaTurn } from '../services/herta/client.js';
import { uid } from '../lib/schema.js';
import { playSFX } from '../lib/audio.js';

const MAX_HISTORY_TURNS = 20;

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
      text: 'Herta-OS online. Try not to bore me with trivial questions — ask me to **forge a Curio**, **map corrupted nodes**, **inspect a 3D model**, or **draft a safe MQTT command**.',
      toolCalls: [],
      streaming: false,
      error: null,
    },
  ],
  historyContents: [],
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
      historyContents: [],
      messages: [
        {
          id: uid('msg'),
          role: 'herta',
          text: 'Session wiped. My time is valuable, so make the next question count.',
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

  async sendMessage(rawText, { imageDataUrl = null, metadataText = null } = {}) {
    const text = String(rawText || '').trim();
    if (!text && !imageDataUrl) return;
    if (hertaStore.getState().isStreaming) return;

    const { geminiApiKey, geminiModel } = settingsStore.getState();
    const userMsg = {
      id: uid('u'),
      role: 'user',
      text,
      imageUrl: imageDataUrl || null,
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

    const userParts = [];
    if (metadataText) userParts.push({ text: metadataText });
    if (text) userParts.push({ text });
    if (imageDataUrl) {
      const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(imageDataUrl);
      if (match) userParts.push({ inlineData: { mimeType: match[1], data: match[2] } });
    }

    const vs = vaultStore.getState();
    const systemInstruction = buildHertaSystemPrompt({
      sectors: vs.sectors,
      curios: vs.curios,
      activeModel: bridges.getActiveModelMeta?.() || null,
      mqttSummary: bridges.getMqttSummary?.() || null,
    });

    activeAbort = new AbortController();
    const patchBot = (updater) => {
      hertaStore.setState((s) => ({
        messages: s.messages.map((m) => (m.id === botId ? updater(m) : m)),
      }));
    };

    try {
      const nextHistory = await streamHertaTurn({
        apiKey: geminiApiKey,
        model: geminiModel || 'gemini-2.5-flash',
        historyContents: hertaStore.getState().historyContents,
        userParts,
        systemInstruction,
        bridges,
        signal: activeAbort.signal,
        onTextDelta: (delta) => patchBot((m) => ({ ...m, text: m.text + delta })),
        onToolStart: (tc) => patchBot((m) => ({
          ...m,
          toolCalls: [...m.toolCalls, { ...tc, status: 'running', response: null }],
        })),
        onToolEnd: ({ id, response, attachment }) => patchBot((m) => ({
          ...m,
          imageUrl: attachment?.dataUrl || m.imageUrl || null,
          toolCalls: m.toolCalls.map((tc) =>
            tc.id === id
              ? {
                ...tc,
                status: response?.status === 'PENDING_USER_CONFIRMATION' ? 'gate' : response?.ok ? 'done' : 'error',
                response,
              }
              : tc,
          ),
        })),
      });

      const trimmed = nextHistory.slice(-MAX_HISTORY_TURNS);
      patchBot((m) => ({ ...m, streaming: false, text: m.text || (m.toolCalls.length > 0 ? 'Done.' : '') }));
      hertaStore.setState({ historyContents: trimmed, isStreaming: false });
      playSFX('message');
    } catch (err) {
      patchBot((m) => ({ ...m, streaming: false, error: err?.message || 'Request failed.' }));
      hertaStore.setState({ isStreaming: false });
    } finally {
      activeAbort = null;
    }
  },
};
