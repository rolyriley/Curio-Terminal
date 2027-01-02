import { createStore } from './createStore.js';
import { uid } from '../lib/schema.js';

const STORAGE_KEY = 'curio.reviewLogs.v1';
const MAX_LOGS = 2000;

function loadLogs() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(-MAX_LOGS) : [];
  } catch {
    return [];
  }
}

function saveLogs(logs) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(logs.slice(-MAX_LOGS)));
    }
  } catch { /* ignore */ }
}

export const reviewLogStore = createStore({
  logs: loadLogs(),
});

export const reviewLogActions = {
  record({ curioId, rating, errorTag = null, subject = '', chapter = '', ts = Date.now() }) {
    const entry = {
      id: uid('rev'),
      curioId: String(curioId || ''),
      rating: String(rating || 'good'),
      errorTag: (errorTag === 'Careless' || errorTag === 'Forgotten' || errorTag === 'Unlearned') ? errorTag : null,
      subject: String(subject || '').slice(0, 48),
      chapter: String(chapter || '').slice(0, 64),
      ts: Number(ts) || Date.now(),
    };
    const next = [...reviewLogStore.getState().logs, entry].slice(-MAX_LOGS);
    saveLogs(next);
    reviewLogStore.setState({ logs: next });
    return entry;
  },

  tagLatest(curioId, errorTag) {
    const logs = [...reviewLogStore.getState().logs];
    for (let i = logs.length - 1; i >= 0; i -= 1) {
      if (logs[i].curioId === curioId) {
        logs[i] = { ...logs[i], errorTag };
        saveLogs(logs);
        reviewLogStore.setState({ logs });
        return logs[i];
      }
    }
    return null;
  },

  replaceAll(logs = []) {
    const clean = Array.isArray(logs) ? logs.slice(-MAX_LOGS) : [];
    saveLogs(clean);
    reviewLogStore.setState({ logs: clean });
    return clean;
  },
};
