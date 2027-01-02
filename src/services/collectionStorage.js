/**
 * Generic localStorage + Firestore collection storage adapter.
 * Mirrors inventoryStorage.js so every v3 user collection stays strictly under
 * `artifacts/{APP_ID}/users/{uid}/{collectionName}/{id}` with offline replay.
 */
import { CloudSync } from './cloudSync.js';

function defaultLocalStorage() {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function createCollectionStorage({
  storageKey,
  collectionName,
  normalize = (x) => x,
  toFirestore = (x) => x,
  sort = null,
  storageOverride = undefined,
  cloudOverride = undefined,
} = {}) {
  const getLS = () => (storageOverride !== undefined ? storageOverride : defaultLocalStorage());
  const cloud = cloudOverride !== undefined ? cloudOverride : CloudSync;
  let unsubAuth = null;
  let unsubCol = null;

  const isCloudReady = () => Boolean(cloud?.getStatus?.()?.ready);

  const applySort = (arr) => {
    const list = Array.isArray(arr) ? [...arr] : [];
    if (typeof sort === 'function') list.sort(sort);
    return list;
  };

  const loadLocal = () => {
    const ls = getLS();
    if (!ls || !storageKey) return [];
    try {
      const raw = ls.getItem(storageKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return applySort(parsed.map((it) => normalize(it)).filter((it) => it && it.id));
    } catch {
      return [];
    }
  };

  const saveLocal = (items) => {
    const ls = getLS();
    if (!ls || !storageKey) return;
    try {
      const sanitized = applySort(items).map((it) => ({
        id: String(it.id),
        ...toFirestore(it),
      }));
      ls.setItem(storageKey, JSON.stringify(sanitized));
    } catch {
      /* localStorage quota or private mode */
    }
  };

  const stopWatcher = () => {
    if (unsubCol) {
      try { unsubCol(); } catch { /* noop */ }
      unsubCol = null;
    }
  };

  return {
    storageKey,
    collectionName,
    loadLocal,
    saveLocal,

    saveItem(item) {
      if (!item?.id) return null;
      const clean = normalize({ ...toFirestore(item), id: String(item.id) });
      const list = loadLocal().filter((x) => x.id !== clean.id);
      saveLocal(applySort([clean, ...list]));
      if (isCloudReady() && collectionName) {
        cloud.saveUserDoc?.(collectionName, clean.id, toFirestore(clean));
      }
      return clean;
    },

    deleteItem(id) {
      if (!id) return;
      const key = String(id);
      const list = loadLocal().filter((x) => x.id !== key);
      saveLocal(list);
      if (isCloudReady() && collectionName) {
        cloud.deleteUserDoc?.(collectionName, key);
      }
    },

    replaceAll(items = []) {
      const normalized = applySort((Array.isArray(items) ? items : []).map((it) => normalize(it)).filter((it) => it?.id));
      saveLocal(normalized);
      if (isCloudReady() && collectionName) {
        normalized.forEach((it) => cloud.saveUserDoc?.(collectionName, it.id, toFirestore(it)));
      }
      return normalized;
    },

    subscribeCloud({ onModeChange, onItems } = {}) {
      if (unsubAuth) {
        try { unsubAuth(); } catch { /* noop */ }
        unsubAuth = null;
      }
      if (!cloud?.subscribeAuth || !collectionName) return () => {};

      unsubAuth = cloud.subscribeAuth((user, meta) => {
        stopWatcher();
        if (user && meta?.ready && typeof cloud.listenUserCollection === 'function') {
          onModeChange?.('cloud');
          unsubCol = cloud.listenUserCollection(
            collectionName,
            (cloudItems) => {
              const sorted = applySort(cloudItems);
              saveLocal(sorted);
              onItems?.(sorted);
            },
            { normalize, sort },
          );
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
