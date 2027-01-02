import { createStore } from './createStore.js';
import { CloudSync } from '../services/cloudSync.js';
import {
  DAILY_OBJECTIVES_STORAGE_KEY,
  getLocalDateKey,
  resolveDailyObjectives,
} from '../lib/dailyObjectives.js';

function loadLocal() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return resolveDailyObjectives(null);
    const raw = window.localStorage.getItem(DAILY_OBJECTIVES_STORAGE_KEY);
    return resolveDailyObjectives(raw ? JSON.parse(raw) : null, getLocalDateKey());
  } catch {
    return resolveDailyObjectives(null, getLocalDateKey());
  }
}

function saveLocal(doc) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(DAILY_OBJECTIVES_STORAGE_KEY, JSON.stringify(doc));
    }
  } catch { /* noop */ }
}

export const objectivesStore = createStore(loadLocal());

let booted = false;

function commit(next) {
  const doc = { ...next, dateKey: getLocalDateKey(), updatedAt: Date.now() };
  objectivesStore.setState(doc);
  saveLocal(doc);
  if (CloudSync.getStatus?.()?.ready) {
    CloudSync.saveUserDoc?.('meta', 'dailyObjectives', doc);
  }
}

export const objectivesActions = {
  boot() {
    if (booted) return;
    booted = true;
    const initial = loadLocal();
    objectivesStore.setState(initial);
    saveLocal(initial);
  },

  refreshDay() {
    const today = getLocalDateKey();
    const cur = objectivesStore.getState();
    if (cur.dateKey !== today) {
      commit(resolveDailyObjectives(cur, today));
    }
  },

  setItemText(idx, text) {
    const cur = resolveDailyObjectives(objectivesStore.getState(), getLocalDateKey());
    const items = cur.items.map((it, i) => (i === idx ? { ...it, text: String(text || '').slice(0, 140) } : it));
    commit({ ...cur, items });
  },

  toggleItem(idx) {
    const cur = resolveDailyObjectives(objectivesStore.getState(), getLocalDateKey());
    const items = cur.items.map((it, i) => (i === idx ? { ...it, done: !it.done } : it));
    commit({ ...cur, items });
  },

  replaceAll(doc) {
    const resolved = resolveDailyObjectives(doc, getLocalDateKey());
    commit(resolved);
    return resolved;
  },
};
