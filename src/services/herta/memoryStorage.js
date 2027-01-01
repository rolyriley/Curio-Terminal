/**
 * Storage adapter encapsulating localStorage fallback + Cloud Firestore sync
 * for persistent user memory (`artifacts/{APP_ID}/users/{uid}/profile/memory`).
 */
import { CloudSync } from '../cloudSync.js';
import { normalizeMemoryDoc } from './memoryModel.js';

export const MEMORY_STORAGE_KEY = 'curio.herta.memory.v1';

function defaultLocalStorage() {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function createMemoryStorage(storageOverride = undefined, cloudOverride = undefined) {
  const getLS = () => (storageOverride !== undefined ? storageOverride : defaultLocalStorage());
  const cloud = cloudOverride !== undefined ? cloudOverride : CloudSync;

  let unsubMem = null;
  let unsubAuth = null;

  const isCloudReady = () => Boolean(cloud?.getStatus?.()?.ready);

  return {
    loadLocal() {
      const ls = getLS();
      if (!ls) return normalizeMemoryDoc(null);
      try {
        const raw = ls.getItem(MEMORY_STORAGE_KEY);
        return raw ? normalizeMemoryDoc(JSON.parse(raw)) : normalizeMemoryDoc(null);
      } catch {
        return normalizeMemoryDoc(null);
      }
    },

    saveLocal(doc) {
      const ls = getLS();
      if (!ls) return;
      try {
        ls.setItem(MEMORY_STORAGE_KEY, JSON.stringify(normalizeMemoryDoc(doc)));
      } catch (err) {
        console.warn('Could not persist user memory locally:', err);
      }
    },

    save(doc) {
      const norm = normalizeMemoryDoc(doc);
      this.saveLocal(norm);
      if (isCloudReady()) cloud.saveUserMemory?.(norm);
    },

    subscribeCloud({ onModeChange, onMemory } = {}) {
      if (unsubAuth) {
        try { unsubAuth(); } catch { /* noop */ }
        unsubAuth = null;
      }
      if (!cloud?.subscribeAuth) return () => {};

      unsubAuth = cloud.subscribeAuth((user, meta) => {
        if (unsubMem) {
          try { unsubMem(); } catch { /* noop */ }
          unsubMem = null;
        }
        if (user && meta?.ready) {
          onModeChange?.('cloud');
          unsubMem = cloud.listenUserMemory((cloudDoc) => {
            const norm = normalizeMemoryDoc(cloudDoc);
            this.saveLocal(norm);
            onMemory?.(norm);
          });
        } else {
          onModeChange?.('local');
        }
      });

      return () => {
        if (unsubMem) {
          try { unsubMem(); } catch { /* noop */ }
          unsubMem = null;
        }
        if (unsubAuth) {
          try { unsubAuth(); } catch { /* noop */ }
          unsubAuth = null;
        }
      };
    },
  };
}

export const memoryStorage = createMemoryStorage();
