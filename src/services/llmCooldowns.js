/**
 * Per-model LLM cooldown (circuit breaker) persisted strictly in localStorage.
 * NEVER write cooldown metadata to Firestore.
 */
import { createStore } from '../store/createStore.js';

export const LLM_COOLDOWNS_STORAGE_KEY = 'curio.llm.cooldowns.v1';
export const SHORT_COOLDOWN_MS = 2 * 60 * 1000;
export const LONG_COOLDOWN_MS = 30 * 60 * 1000;
export const DOUBLE_429_WINDOW_MS = 5 * 60 * 1000;

const ELIGIBLE_STATUSES = new Set([429, 503, 402]);

export function formatCooldownRemaining(ms) {
  const remainingSec = Math.ceil(Math.max(0, Number(ms) || 0) / 1000);
  if (remainingSec <= 0) return '0s';
  const min = Math.floor(remainingSec / 60);
  const sec = remainingSec % 60;
  if (min <= 0) return `${sec}s`;
  if (sec === 0) return `${min}m`;
  return `${min}m ${sec}s`;
}

function sanitizeEntry(modelId, raw) {
  if (!raw || typeof raw !== 'object') return null;
  const model = String(raw.model || modelId || '').trim();
  if (!model) return null;
  const until = Number(raw.until) || 0;
  const durationMs = Math.max(0, Number(raw.durationMs) || 0);
  const status = Number(raw.status) || 0;
  const recordedAt = Number(raw.recordedAt) || 0;
  const reason = typeof raw.reason === 'string' ? raw.reason : '';
  const recent429At = Array.isArray(raw.recent429At)
    ? raw.recent429At.map((t) => Number(t)).filter((t) => Number.isFinite(t) && t > 0)
    : [];
  return { model, until, durationMs, status, reason, recordedAt, recent429At };
}

function loadMap(storage) {
  try {
    if (!storage || typeof storage.getItem !== 'function') return {};
    const raw = storage.getItem(LLM_COOLDOWNS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out = {};
    Object.entries(parsed).forEach(([k, v]) => {
      const entry = sanitizeEntry(k, v);
      if (entry) out[entry.model] = entry;
    });
    return out;
  } catch {
    return {};
  }
}

function saveMap(storage, map) {
  try {
    if (!storage || typeof storage.setItem !== 'function') return;
    storage.setItem(LLM_COOLDOWNS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* ignore storage quota / privacy mode failures */
  }
}

export function createCooldownManager({ storage = null, now = () => Date.now(), onChange = null } = {}) {
  let state = loadMap(storage);

  const emit = () => {
    saveMap(storage, state);
    if (typeof onChange === 'function') {
      try { onChange(snapshot(now())); } catch { /* noop */ }
    }
  };

  function getActiveCooldowns(at = now()) {
    const active = [];
    Object.values(state).forEach((entry) => {
      if (entry && entry.until > at) {
        active.push({ ...entry, remainingMs: entry.until - at });
      }
    });
    active.sort((a, b) => b.until - a.until || a.model.localeCompare(b.model));
    return active;
  }

  function snapshot(at = now()) {
    return { active: getActiveCooldowns(at), updatedAt: at };
  }

  function getCooldown(modelId, at = now()) {
    const key = String(modelId || '').trim();
    if (!key) return null;
    const entry = state[key];
    if (!entry || entry.until <= at) return null;
    return { ...entry, remainingMs: entry.until - at };
  }

  function isInCooldown(modelId, at = now()) {
    return Boolean(getCooldown(modelId, at));
  }

  function recordFailure(modelId, { status, isDailyQuota = false, reason = '' } = {}) {
    const key = String(modelId || '').trim();
    const code = Number(status) || 0;
    if (!key || !ELIGIBLE_STATUSES.has(code)) return null;

    const t = now();
    const prev = state[key] || { recent429At: [] };
    const recent429At = (Array.isArray(prev.recent429At) ? prev.recent429At : [])
      .filter((ts) => t - ts <= DOUBLE_429_WINDOW_MS);

    let durationMs = SHORT_COOLDOWN_MS;
    if (code === 429) {
      recent429At.push(t);
      durationMs = (isDailyQuota || recent429At.length >= 2)
        ? LONG_COOLDOWN_MS
        : SHORT_COOLDOWN_MS;
    } else if (code === 503) {
      durationMs = SHORT_COOLDOWN_MS;
    } else if (code === 402) {
      durationMs = LONG_COOLDOWN_MS;
    }

    const entry = {
      model: key,
      until: t + durationMs,
      durationMs,
      status: code,
      reason: String(reason || `HTTP ${code}`).trim(),
      recordedAt: t,
      recent429At,
    };
    state = { ...state, [key]: entry };
    emit();
    return { ...entry, remainingMs: durationMs };
  }

  function clearCooldown(modelId) {
    const key = String(modelId || '').trim();
    if (!key || !(key in state)) return false;
    const next = { ...state };
    delete next[key];
    state = next;
    emit();
    return true;
  }

  function resetAll() {
    state = {};
    emit();
  }

  return {
    recordFailure,
    getCooldown,
    isInCooldown,
    getActiveCooldowns,
    clearCooldown,
    resetAll,
    snapshot,
  };
}

const browserStorage = (typeof window !== 'undefined' && window.localStorage)
  ? window.localStorage
  : null;

export const cooldownStore = createStore({ active: [], updatedAt: 0 });

export const cooldownManager = createCooldownManager({
  storage: browserStorage,
  onChange: (snap) => cooldownStore.setState(snap),
});

cooldownStore.setState(cooldownManager.snapshot());

export function clearModelCooldown(modelId) {
  return cooldownManager.clearCooldown(modelId);
}

export function resetAllCooldowns() {
  cooldownManager.resetAll();
}
