/**
 * Offline-First Commute Sync Queue (IndexedDB-backed with in-memory fallback).
 * Queues failed/offline mutations for Curios, Sectors, Scratch Inbox, Concept Diffs,
 * and Parts Bin, then replays them chronologically once online.
 *
 * SECURITY INVARIANT: Strips base64 images and never queues API keys.
 */
import { createStore } from '../store/createStore.js';
import { stripBase64ImagesForStorage } from '../lib/imageAttach.js';

const DB_NAME = 'curio-terminal-offline-queue-v1';
const STORE_NAME = 'mutations';
const SECRET_KEY_RE = /(api[_-]?key|password|secret|token)/i;

function sanitizePayload(val) {
  if (val === null || val === undefined) return val;
  if (typeof val === 'string') return stripBase64ImagesForStorage(val);
  if (Array.isArray(val)) return val.map(sanitizePayload);
  if (typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (SECRET_KEY_RE.test(k)) continue;
      out[k] = sanitizePayload(v);
    }
    return out;
  }
  return val;
}

function openIDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'seq', autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

function createIndexedDbQueueStorage() {
  let mem = [];
  let memSeq = 1;

  const withStore = async (mode, fn) => {
    try {
      const db = await openIDB();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, mode);
        const store = tx.objectStore(STORE_NAME);
        const req = fn(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        tx.oncomplete = () => db.close();
        tx.onerror = () => { db.close(); reject(tx.error); };
      });
    } catch {
      return null;
    }
  };

  return {
    async list() {
      const rows = await withStore('readonly', (s) => s.getAll());
      if (rows) return [...rows].sort((a, b) => (a.seq || 0) - (b.seq || 0));
      return [...mem].sort((a, b) => (a.seq || 0) - (b.seq || 0));
    },
    async put(entry) {
      const res = await withStore('readwrite', (s) => s.put(entry));
      if (res !== null) return res;
      const copy = { ...entry };
      if (!copy.seq) copy.seq = memSeq++;
      const idx = mem.findIndex((x) => x.seq === copy.seq);
      if (idx >= 0) mem[idx] = copy;
      else mem.push(copy);
      return copy.seq;
    },
    async remove(seq) {
      const res = await withStore('readwrite', (s) => s.delete(seq));
      if (res !== null) return;
      mem = mem.filter((x) => x.seq !== seq);
    },
    async clear() {
      const res = await withStore('readwrite', (s) => s.clear());
      if (res !== null) return;
      mem = [];
    },
  };
}

export function isLikelyNetworkError(err) {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || err || '').toLowerCase();
  if (code === 'unavailable' || code === 'deadline-exceeded' || code === 'network-request-failed') return true;
  if (/offline|network|fetch|unavailable|failed to get document|client is offline/.test(msg)) return true;
  return false;
}

export const offlineQueueStore = createStore({
  online: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
  pendingCount: 0,
  syncing: false,
  lastSyncedAt: 0,
  lastError: '',
});

export function createOfflineQueue({
  storage = createIndexedDbQueueStorage(),
  isOnline = () => (typeof navigator !== 'undefined' ? navigator.onLine !== false : true),
  onState = null,
} = {}) {
  let executor = null;
  let flushing = false;

  const updateState = async (patch = {}) => {
    const list = await storage.list();
    const state = {
      online: Boolean(isOnline()),
      pendingCount: list.length,
      syncing: flushing,
      ...patch,
    };
    if (onState) onState(state);
    return state;
  };

  return {
    setExecutor(fn) {
      executor = typeof fn === 'function' ? fn : null;
    },

    async refresh() {
      return updateState();
    },

    async list() {
      return storage.list();
    },

    async enqueue({ op, entity, entityId, payload = null, ts = Date.now() }) {
      if (!op || !entity || !entityId) return null;
      const existing = await storage.list();
      // Coalesce duplicate save mutations on the same (entity, entityId) in place
      // unless a delete occurred later — keeping chronological order crisp.
      if (op === 'save') {
        const prevSave = existing.find((m) => m.entity === entity && m.entityId === entityId && m.op === 'save');
        const laterDelete = prevSave && existing.some((m) => m.entity === entity && m.entityId === entityId && m.op === 'delete' && m.seq > prevSave.seq);
        if (prevSave && !laterDelete) {
          const updated = { ...prevSave, payload: sanitizePayload(payload), ts };
          await storage.put(updated);
          await updateState();
          return updated;
        }
      }
      const entry = {
        op,
        entity,
        entityId: String(entityId),
        payload: sanitizePayload(payload),
        ts,
      };
      const seq = await storage.put(entry);
      await updateState();
      return { ...entry, seq };
    },

    async flush() {
      if (flushing) return { flushed: 0, remaining: (await storage.list()).length, skipped: true };
      if (!isOnline() || !executor) {
        const remaining = (await storage.list()).length;
        await updateState({ syncing: false });
        return { flushed: 0, remaining, skipped: true };
      }

      flushing = true;
      await updateState({ syncing: true, lastError: '' });
      let flushed = 0;

      try {
        const items = await storage.list();
        for (const item of items) {
          if (!isOnline()) break;
          await executor(item);
          await storage.remove(item.seq);
          flushed += 1;
        }
        const remaining = (await storage.list()).length;
        flushing = false;
        await updateState({
          syncing: false,
          lastSyncedAt: flushed > 0 || remaining === 0 ? Date.now() : undefined,
        });
        return { flushed, remaining, skipped: false };
      } catch (err) {
        flushing = false;
        const remaining = (await storage.list()).length;
        await updateState({ syncing: false, lastError: err?.message || 'Sync replay paused.' });
        return { flushed, remaining, error: err?.message || 'Sync replay paused.', skipped: false };
      }
    },

    async clear() {
      await storage.clear();
      await updateState({ lastError: '' });
    },
  };
}

export const offlineQueue = createOfflineQueue({
  onState: (patch) => {
    const clean = {};
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined) clean[k] = v;
    }
    offlineQueueStore.setState(clean);
  },
});
