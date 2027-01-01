import { createStore } from '../store/createStore.js';

export const SETTINGS_STORAGE_KEY = 'curio.settings.v1';
export const DEFAULT_GEMINI_MODEL = 'gemini-helium';
export const GEMINI_MODEL_PRESETS = [
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-carbon',
];
export const HERTA_DOCK_MODELS = [
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'gemini-4-neon',
];
export const RETIRED_GEMINI_MODELS = new Set([
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
  'gemini-1.5-flash',
  'gemini-1.5-pro',
]);

export const DEFAULT_SETTINGS = {
  geminiApiKey: '',
  geminiModel: DEFAULT_GEMINI_MODEL,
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
  const rawModel = typeof src.geminiModel === 'string' ? src.geminiModel.trim() : '';
  const geminiModel = !rawModel || RETIRED_GEMINI_MODELS.has(rawModel)
    ? DEFAULT_GEMINI_MODEL
    : rawModel;
  return {
    geminiApiKey: typeof src.geminiApiKey === 'string' ? src.geminiApiKey : '',
    geminiModel,
    mqtt: {
      url: typeof mqtt.url === 'string' ? mqtt.url.trim() : '',
      username: typeof mqtt.username === 'string' ? mqtt.username : '',
      password: typeof mqtt.password === 'string' ? mqtt.password : '',
      topics,
      clientId: typeof mqtt.clientId === 'string' ? mqtt.clientId.trim() : '',
      autoConnect: Boolean(mqtt.autoConnect),
    },
    ui: {
      sidebarOpen: typeof ui.sidebarOpen === 'boolean'
        ? ui.sidebarOpen
        : (typeof window !== 'undefined' ? window.innerWidth >= 1024 : true),
      dockOpen: typeof ui.dockOpen === 'boolean'
        ? ui.dockOpen
        : (typeof window !== 'undefined' ? window.innerWidth >= 1280 : true),
    },
  };
}

function loadSettings() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return mergeSettings(null);
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return mergeSettings(null);
    const parsed = JSON.parse(raw);
    const merged = mergeSettings(parsed);
    if (parsed && typeof parsed.geminiModel === 'string' && parsed.geminiModel.trim() !== merged.geminiModel) {
      persistSettings(merged);
    }
    return merged;
  } catch {
    return mergeSettings(null);
  }
}

function persistSettings(next) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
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
