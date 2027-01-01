/**
 * Storage adapter encapsulating localStorage fallback + Cloud Firestore sync
 * for Parts Bin & Salvage Inventory.
 */
import { CloudSync } from '../cloudSync.js';
import { normalizeInventoryItem, toFirestoreInventoryItem, sortInventoryItems } from './inventoryModel.js';

export const INVENTORY_STORAGE_KEY = 'curio.inventory.v1';

function defaultLocalStorage() {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function createInventoryStorage(storageOverride = undefined, cloudOverride = undefined) {
  const getLS = () => (storageOverride !== undefined ? storageOverride : defaultLocalStorage());
  const cloud = cloudOverride !== undefined ? cloudOverride : CloudSync;
  let unsubAuth = null;
  let unsubInv = null;

  const isCloudReady = () => Boolean(cloud?.getStatus?.()?.ready);

  const loadLocal = () => {
    const ls = getLS();
    if (!ls) return [];
    try {
      const raw = ls.getItem(INVENTORY_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return sortInventoryItems(parsed.map((it) => normalizeInventoryItem(it)).filter((it) => it.id));
    } catch {
      return [];
    }
  };

  const saveLocal = (items) => {
    const ls = getLS();
    if (!ls) return;
    try {
      const sanitized = (Array.isArray(items) ? items : []).map((it) => ({
        id: String(it.id),
        ...toFirestoreInventoryItem(it),
      }));
      ls.setItem(INVENTORY_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      /* noop */
    }
  };

  const stopWatcher = () => {
    if (unsubInv) {
      try { unsubInv(); } catch { /* noop */ }
      unsubInv = null;
    }
  };

  return {
    loadLocal,
    saveLocal,

    saveItem(item) {
      if (!item?.id) return;
      const clean = { id: String(item.id), ...toFirestoreInventoryItem(item) };
      const list = loadLocal().filter((x) => x.id !== clean.id);
      saveLocal(sortInventoryItems([clean, ...list]));
      if (isCloudReady()) cloud.saveInventoryItem?.(clean);
    },

    deleteItem(id) {
      if (!id) return;
      const list = loadLocal().filter((x) => x.id !== id);
      saveLocal(list);
      if (isCloudReady()) cloud.deleteInventoryItem?.(id);
    },

    subscribeCloud({ onModeChange, onItems } = {}) {
      if (unsubAuth) {
        try { unsubAuth(); } catch { /* noop */ }
        unsubAuth = null;
      }
      if (!cloud?.subscribeAuth) return () => {};

      unsubAuth = cloud.subscribeAuth((user, meta) => {
        stopWatcher();
        if (user && meta?.ready && typeof cloud.listenInventory === 'function') {
          onModeChange?.('cloud');
          unsubInv = cloud.listenInventory((cloudItems) => {
            const sorted = sortInventoryItems(cloudItems);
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

export const inventoryStorage = createInventoryStorage();
