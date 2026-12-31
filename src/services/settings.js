import { createStore } from '../store/createStore.js';

export const SETTINGS_STORAGE_KEY = 'curio.settings.v1';
export const GEMINI_MODEL_PRESETS = ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'];

export const DEFAULT_SETTINGS = {
  geminiApiKey: '',
  geminiModel: 'gemini-2.5-flash',
  mqtt: {
    url: '',
    username: '',
    password: '',
    topics: ['esp32/#', 'curio/telemetry/#'],
    clientId: '',
    autoConnect: false,
  },
  ui: {
    sidebarOpen: true,
    dockOpen: true,
  },
};

function mergeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const mqtt = src.mqtt && typeof src.mqtt === 'object' ? src.mqtt : {};
  const ui = src.ui && typeof src.ui === 'object' ? src.ui : {};
  const topics = Array.isArray(mqtt.topics)
    ? mqtt.topics.map((t) => String(t).trim()).filter(Boolean)
    : DEFAULT_SETTINGS.mqtt.topics;
  return {
    geminiApiKey: typeof src.geminiApiKey === 'string' ? src.geminiApiKey : '',
    geminiModel:
      typeof src.geminiModel === 'string' && src.geminiModel.trim()
        ? src.geminiModel.trim()
        : DEFAULT_SETTINGS.geminiModel,
    mqtt: {
      url: typeof mqtt.url === 'string' ? mqtt.url.trim() : '',
      username: typeof mqtt.username === 'string' ? mqtt.username : '',
      password: typeof mqtt.password === 'string' ? mqtt.password : '',
      topics,
      clientId: typeof mqtt.clientId === 'string' ? mqtt.clientId.trim() : '',
      autoConnect: Boolean(mqtt.autoConnect),
    },
    ui: {
      sidebarOpen: ui.sidebarOpen !== false,
      dockOpen: ui.dockOpen !== false,
    },
  };
}

function loadSettings() {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return mergeSettings(null);
    return mergeSettings(JSON.parse(raw));
  } catch {
    return mergeSettings(null);
  }
}

function persistSettings(next) {
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
  } catch (err) {
    console.warn('Could not persist settings to localStorage:', err);
  }
}

export const settingsStore = createStore(loadSettings());

export function updateSettings(patch) {
  const cur = settingsStore.getState();
  const next = mergeSettings({
    ...cur,
    ...patch,
    mqtt: patch?.mqtt ? { ...cur.mqtt, ...patch.mqtt } : cur.mqtt,
    ui: patch?.ui ? { ...cur.ui, ...patch.ui } : cur.ui,
  });
  settingsStore.setState(next);
  persistSettings(next);
  return next;
}

export function clearGeminiKey() {
  return updateSettings({ geminiApiKey: '' });
}
