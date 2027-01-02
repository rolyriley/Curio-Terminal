import { createStore } from './createStore.js';
import { createTrashEntry, pushTrashEntry, popTrashEntry } from '../lib/softDelete.js';

const STORAGE_KEY = 'curio.trash.v1';

function loadTrash() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveTrash(items) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    }
  } catch { /* ignore */ }
}

const restoreHandlers = new Map();

export const trashStore = createStore({
  items: loadTrash(),
});

export const trashActions = {
  registerRestoreHandler(kind, fn) {
    if (typeof fn === 'function') restoreHandlers.set(kind, fn);
  },

  softDelete(kind, item, label = '') {
    const entry = createTrashEntry(kind, item, label);
    if (!entry) return null;
    const next = pushTrashEntry(trashStore.getState().items, entry);
    saveTrash(next);
    trashStore.setState({ items: next });
    return entry;
  },

  restore(trashId) {
    const { entry, remaining } = popTrashEntry(trashStore.getState().items, trashId);
    if (!entry) return false;
    saveTrash(remaining);
    trashStore.setState({ items: remaining });
    const handler = restoreHandlers.get(entry.kind);
    if (handler) {
      handler(entry.payload);
      return true;
    }
    return false;
  },

  removeForever(trashId) {
    const { remaining } = popTrashEntry(trashStore.getState().items, trashId);
    saveTrash(remaining);
    trashStore.setState({ items: remaining });
  },

  emptyTrash() {
    saveTrash([]);
    trashStore.setState({ items: [] });
  },
};
