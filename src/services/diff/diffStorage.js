/**
 * Storage adapter encapsulating localStorage fallback + Cloud Firestore sync
 * for saved Concept Diff Matrix pairs.
 */
import { CloudSync } from '../cloudSync.js';
import { normalizeConceptDiff, toFirestoreConceptDiff, sortConceptDiffs } from './diffModel.js';

export const CONCEPT_DIFFS_STORAGE_KEY = 'curio.conceptDiffs.v1';

function defaultLocalStorage() {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function createDiffStorage(storageOverride = undefined, cloudOverride = undefined) {
  const getLS = () => (storageOverride !== undefined ? storageOverride : defaultLocalStorage());
  const cloud = cloudOverride !== undefined ? cloudOverride : CloudSync;
  let unsubAuth = null;
  let unsubDiffs = null;

  const isCloudReady = () => Boolean(cloud?.getStatus?.()?.ready);

  const loadLocal = () => {
    const ls = getLS();
    if (!ls) return [];
    try {
      const raw = ls.getItem(CONCEPT_DIFFS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return sortConceptDiffs(parsed.map((it) => normalizeConceptDiff(it)).filter((it) => it.id));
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
        ...toFirestoreConceptDiff(it),
      }));
      ls.setItem(CONCEPT_DIFFS_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      /* noop */
    }
  };

  const stopWatcher = () => {
    if (unsubDiffs) {
      try { unsubDiffs(); } catch { /* noop */ }
      unsubDiffs = null;
    }
  };

  return {
    loadLocal,
    saveLocal,

    saveDiff(diff) {
      if (!diff?.id) return;
      const clean = { id: String(diff.id), ...toFirestoreConceptDiff(diff) };
      const list = loadLocal().filter((x) => x.id !== clean.id);
      saveLocal(sortConceptDiffs([clean, ...list]));
      if (isCloudReady()) cloud.saveConceptDiff?.(clean);
    },

    deleteDiff(id) {
      if (!id) return;
      const list = loadLocal().filter((x) => x.id !== id);
      saveLocal(list);
      if (isCloudReady()) cloud.deleteConceptDiff?.(id);
    },

    subscribeCloud({ onModeChange, onItems } = {}) {
      if (unsubAuth) {
        try { unsubAuth(); } catch { /* noop */ }
        unsubAuth = null;
      }
      if (!cloud?.subscribeAuth) return () => {};

      unsubAuth = cloud.subscribeAuth((user, meta) => {
        stopWatcher();
        if (user && meta?.ready && typeof cloud.listenConceptDiffs === 'function') {
          onModeChange?.('cloud');
          unsubDiffs = cloud.listenConceptDiffs((cloudItems) => {
            const sorted = sortConceptDiffs(cloudItems);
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

export const diffStorage = createDiffStorage();
