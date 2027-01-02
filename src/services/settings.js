import { createStore } from '../store/createStore.js';
import {
  DEFAULT_LOCAL_LAB,
  isLocalOrLanEndpoint,
  normalizeLocalLab,
  toggleLocalLabSettings,
} from '../lib/localLab.js';

export const SETTINGS_STORAGE_KEY = 'curio.settings.v1';
export const DEFAULT_GEMINI_MODEL = 'gemini-helium';
export const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';

export const GEMINI_MODEL_PRESETS = [
  'gemini-helium',
  'gemini-3.6-flash',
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
export const OPENAI_MODEL_PRESETS = [
  'gpt-4o-mini',
  'gpt-4o',
  'o4-mini',
];
export const ANTHROPIC_MODEL_PRESETS = [
  'claude-sonnet-4-20250514',
  'claude-haiku-4-5-20251001',
  'claude-opus-4-20250514',
];
export const DEFAULT_FALLBACK_CHAIN = [
  'gemini-helium',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gpt-4o-mini',
  'claude-sonnet-4-20250514',
];
export const PROVIDER_META = {
  gemini: { id: 'gemini', label: 'Google Gemini', paid: false },
  openai: { id: 'openai', label: 'OpenAI / Compatible', paid: true },
  anthropic: { id: 'anthropic', label: 'Anthropic Claude', paid: true },
};
export const RETIRED_GEMINI_MODELS = new Set([
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
  'gemini-1.5-flash',
  'gemini-1.5-pro',
]);
export const WORKSPACE_PRESETS = ['exam', 'workbench', 'commute'];
export const EYE_CARE_THEMES = ['default', 'amber', 'daylight'];

export const DEFAULT_SETTINGS = {
  geminiApiKey: '',
  geminiModel: DEFAULT_GEMINI_MODEL,
  openaiApiKey: '',
  openaiBaseUrl: DEFAULT_OPENAI_BASE_URL,
  openaiCustomModel: '',
  anthropicApiKey: '',
  failover: {
    enabled: true,
    allowPaid: false,
    chain: [...DEFAULT_FALLBACK_CHAIN],
  },
  mqtt: {
    url: '',
    username: '',
    password: '',
    topics: ['esp32/#', 'curio/telemetry/#'],
    clientId: '',
    autoConnect: false,
  },
  calendar: {
    readOnly: false,
  },
  herta: {
    actionFirst: false,
    voiceAutoSend: false,
  },
  deck: {
    mqttLedBridge: true,
  },
  theme: 'default',
  localLab: { ...DEFAULT_LOCAL_LAB },
  workspacePreset: 'workbench',
  study: {
    dailyReviewCap: 20,
  },
  ui: {
    sidebarOpen: true,
    dockOpen: true,
  },
};

function normalizeBaseUrl(raw) {
  const clean = typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : '';
  return clean || DEFAULT_OPENAI_BASE_URL;
}

function normalizeFallbackChain(rawChain) {
  if (!Array.isArray(rawChain)) return [...DEFAULT_FALLBACK_CHAIN];
  const seen = new Set();
  const out = [];
  for (const item of rawChain) {
    const id = typeof item === 'string' ? item.trim() : '';
    if (!id || RETIRED_GEMINI_MODELS.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out.length > 0 ? out : [...DEFAULT_FALLBACK_CHAIN];
}

function mergeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const mqtt = src.mqtt && typeof src.mqtt === 'object' ? src.mqtt : {};
  const study = src.study && typeof src.study === 'object' ? src.study : {};
  const ui = src.ui && typeof src.ui === 'object' ? src.ui : {};
  const failover = src.failover && typeof src.failover === 'object' ? src.failover : {};
  const calendar = src.calendar && typeof src.calendar === 'object' ? src.calendar : {};
  const herta = src.herta && typeof src.herta === 'object' ? src.herta : {};
  const deck = src.deck && typeof src.deck === 'object' ? src.deck : {};
  const topics = Array.isArray(mqtt.topics)
    ? mqtt.topics.map((t) => String(t).trim()).filter(Boolean)
    : DEFAULT_SETTINGS.mqtt.topics;
  const rawModel = typeof src.geminiModel === 'string' ? src.geminiModel.trim() : '';
  const geminiModel = !rawModel || RETIRED_GEMINI_MODELS.has(rawModel)
    ? DEFAULT_GEMINI_MODEL
    : rawModel;
  const rawCap = Math.floor(Number(study.dailyReviewCap));
  const dailyReviewCap = Number.isFinite(rawCap) && rawCap >= 1 ? Math.min(500, rawCap) : 20;
  const workspacePreset = WORKSPACE_PRESETS.includes(src.workspacePreset) ? src.workspacePreset : 'workbench';
  const theme = EYE_CARE_THEMES.includes(src.theme) ? src.theme : 'default';
  return {
    geminiApiKey: typeof src.geminiApiKey === 'string' ? src.geminiApiKey : '',
    geminiModel,
    openaiApiKey: typeof src.openaiApiKey === 'string' ? src.openaiApiKey : '',
    openaiBaseUrl: normalizeBaseUrl(src.openaiBaseUrl),
    openaiCustomModel: typeof src.openaiCustomModel === 'string' ? src.openaiCustomModel.trim() : '',
    anthropicApiKey: typeof src.anthropicApiKey === 'string' ? src.anthropicApiKey : '',
    failover: {
      enabled: typeof failover.enabled === 'boolean' ? failover.enabled : DEFAULT_SETTINGS.failover.enabled,
      allowPaid: typeof failover.allowPaid === 'boolean' ? failover.allowPaid : DEFAULT_SETTINGS.failover.allowPaid,
      chain: normalizeFallbackChain(failover.chain),
    },
    mqtt: {
      url: typeof mqtt.url === 'string' ? mqtt.url.trim() : '',
      username: typeof mqtt.username === 'string' ? mqtt.username : '',
      password: typeof mqtt.password === 'string' ? mqtt.password : '',
      topics,
      clientId: typeof mqtt.clientId === 'string' ? mqtt.clientId.trim() : '',
      autoConnect: Boolean(mqtt.autoConnect),
    },
    calendar: {
      readOnly: Boolean(calendar.readOnly),
    },
    herta: {
      actionFirst: Boolean(herta.actionFirst),
      voiceAutoSend: Boolean(herta.voiceAutoSend),
    },
    deck: {
      mqttLedBridge: typeof deck.mqttLedBridge === 'boolean' ? deck.mqttLedBridge : true,
    },
    theme,
    localLab: normalizeLocalLab(src.localLab),
    workspacePreset,
    study: {
      dailyReviewCap,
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
    failover: patch?.failover ? { ...cur.failover, ...patch.failover } : cur.failover,
    mqtt: patch?.mqtt ? { ...cur.mqtt, ...patch.mqtt } : cur.mqtt,
    localLab: patch?.localLab ? { ...cur.localLab, ...patch.localLab } : cur.localLab,
    study: patch?.study ? { ...cur.study, ...patch.study } : cur.study,
    ui: patch?.ui ? { ...cur.ui, ...patch.ui } : cur.ui,
  });
  settingsStore.setState(next);
  persistSettings(next);
  return next;
}

export function toggleLocalLabMode(enable) {
  const cur = settingsStore.getState();
  const target = typeof enable === 'boolean' ? enable : !cur.localLab?.enabled;
  return updateSettings(toggleLocalLabSettings(cur, target));
}

export function setWorkspacePreset(preset) {
  const next = WORKSPACE_PRESETS.includes(preset) ? preset : 'workbench';
  return updateSettings({ workspacePreset: next });
}

export function clearGeminiKey() {
  return updateSettings({ geminiApiKey: '' });
}

export function clearOpenAiKey() {
  return updateSettings({ openaiApiKey: '' });
}

export function clearAnthropicKey() {
  return updateSettings({ anthropicApiKey: '' });
}

export function isLocalOpenAiEndpoint(baseUrl) {
  return isLocalOrLanEndpoint(baseUrl);
}

export function inferProviderForModel(modelId, settings = {}) {
  const clean = String(modelId || '').trim();
  const customModel = String(settings?.openaiCustomModel || '').trim();
  if (customModel && clean === customModel) return 'openai';
  if (/^gemini-/i.test(clean)) return 'gemini';
  if (/^claude-/i.test(clean)) return 'anthropic';
  return 'openai';
}

export function isPaidProvider(provider) {
  return provider === 'openai' || provider === 'anthropic';
}

export function getProviderApiKey(provider, settings = {}) {
  if (provider === 'gemini') return String(settings?.geminiApiKey || '').trim();
  if (provider === 'openai') return String(settings?.openaiApiKey || '').trim();
  if (provider === 'anthropic') return String(settings?.anthropicApiKey || '').trim();
  return '';
}

export function isProviderConfigured(provider, settings = {}) {
  if (provider === 'gemini') return Boolean(getProviderApiKey('gemini', settings));
  if (provider === 'anthropic') return Boolean(getProviderApiKey('anthropic', settings));
  if (provider === 'openai') {
    return Boolean(getProviderApiKey('openai', settings)) || isLocalOpenAiEndpoint(settings?.openaiBaseUrl);
  }
  return false;
}

export function hasAnyConfiguredProvider(settings = {}) {
  return isProviderConfigured('gemini', settings)
    || isProviderConfigured('openai', settings)
    || isProviderConfigured('anthropic', settings);
}

export function getAvailableModelGroups(settings = {}) {
  const active = String(settings?.geminiModel || '').trim();
  const customModel = String(settings?.openaiCustomModel || '').trim();
  const gemini = ['gemini-helium', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-4-neon'];
  const openai = [...OPENAI_MODEL_PRESETS];
  const claude = [...ANTHROPIC_MODEL_PRESETS];

  const isPreset = (id) => gemini.includes(id) || openai.includes(id) || claude.includes(id);
  const custom = [];

  if (customModel && !isPreset(customModel)) {
    custom.push(customModel);
  }
  if (active && !isPreset(active) && !custom.includes(active)) {
    if (/^gemini-/i.test(active) && active !== customModel) {
      gemini.push(active);
    } else if (/^claude-/i.test(active) && active !== customModel) {
      claude.push(active);
    } else {
      custom.push(active);
    }
  }

  return { gemini, openai, claude, custom };
}
