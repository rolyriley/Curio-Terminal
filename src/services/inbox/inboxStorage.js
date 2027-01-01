/**
 * Storage adapter encapsulating localStorage fallback + Cloud Firestore sync
 * for Scratch Inbox text metadata. Raw image bytes stay strictly in IndexedDB.
 */
import { CloudSync } from '../cloudSync.js';
import { normalizeInboxItem, toFirestoreInboxItem, sortInboxItems } from './inboxModel.js';

export const SCRATCH_INBOX_STORAGE_KEY = 'curio.scratchInbox.v1';

function defaultLocalStorage() {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function createInboxStorage(storageOverride = undefined, cloudOverride = undefined) {
  const getLS = () => (storageOverride !== undefined ? storageOverride : defaultLocalStorage());
  const cloud = cloudOverride !== undefined ? cloudOverride : CloudSync;
  let unsubAuth = null;
  let unsubInbox = null;

  const isCloudReady = () => Boolean(cloud?.getStatus?.()?.ready);

  const loadLocal = () => {
    const ls = getLS();
    if (!ls) return [];
    try {
      const raw = ls.getItem(SCRATCH_INBOX_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return sortInboxItems(parsed.map((it) => normalizeInboxItem(it)).filter((it) => it.id));
    } catch {
      return [];
    }
  };

  const saveLocal = (items) => {
    const ls = getLS();
    if (!ls) return;
    try {
      const sanitized = (Array.isArray(items) ? items : []).map((it) => {
        const clean = toFirestoreInboxItem(it);
        return { id: String(it.id), ...clean };
      });
      ls.setItem(SCRATCH_INBOX_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      /* noop */
    }
  };

  const stopWatcher = () => {
    if (unsubInbox) {
      try { unsubInbox(); } catch { /* noop */ }
      unsubInbox = null;
    }
  };

  return {
    loadLocal,
    saveLocal,

    saveItem(item) {
      if (!item?.id) return;
      const clean = { id: String(item.id), ...toFirestoreInboxItem(item) };
      const list = loadLocal().filter((x) => x.id !== clean.id);
      saveLocal(sortInboxItems([clean, ...list]));
      if (isCloudReady()) cloud.saveScratchInboxItem?.(clean);
    },

    deleteItem(id) {
      if (!id) return;
      const list = loadLocal().filter((x) => x.id !== id);
      saveLocal(list);
      if (isCloudReady()) cloud.deleteScratchInboxItem?.(id);
    },

    subscribeCloud({ onModeChange, onItems } = {}) {
      if (unsubAuth) {
        try { unsubAuth(); } catch { /* noop */ }
        unsubAuth = null;
      }
      if (!cloud?.subscribeAuth) return () => {};

      unsubAuth = cloud.subscribeAuth((user, meta) => {
        stopWatcher();
        if (user && meta?.ready && typeof cloud.listenScratchInbox === 'function') {
          onModeChange?.('cloud');
          unsubInbox = cloud.listenScratchInbox((cloudItems) => {
            const sorted = sortInboxItems(cloudItems);
            saveLocal(sorted);
            onItems?.(sorted);
          });
        } else {
          onModeChange?.('local');
        }
      });

      return () => {
        stopWatcher();
        if (unsubAuth) {
          try { unsubAuth(); } catch { /* noop */ }
          unsubAuth = null;
        }
      };
    },
  };
}

export const inboxStorage = createInboxStorage();
