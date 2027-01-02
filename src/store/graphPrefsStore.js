/**
 * Unified Knowledge Graph preferences store (`curio_graph_prefs_v1`).
 * - Synchronously hydrates from localStorage at module creation (prevents flicker & clobbering)
 * - Immediate localStorage write on discrete toggles/dropdowns; debounced (150 ms) on sliders
 * - Debounced (800 ms) Firestore sync under `artifacts/{APP_ID}/users/{uid}/meta/settings`
 *   strictly for signed-in non-anonymous accounts, honoring newest `updatedAt`
 */
import { createStore } from './createStore.js';
import { CloudSync } from '../services/cloudSync.js';
import {
  DEFAULT_GRAPH_PREFS,
  normalizeGraphPrefs,
  loadGraphPrefs,
  saveGraphPrefs,
  shouldApplyCloudGraphPrefs,
  toggleCircleModePrefs,
} from '../lib/graphConstellation.js';

export function createGraphPrefsController({
  storage = undefined,
  cloud = CloudSync,
  localDebounceMs = 150,
  cloudDebounceMs = 800,
  now = () => Date.now(),
  attachUnloadListeners = false,
} = {}) {
  const initial = loadGraphPrefs(storage);
  const store = createStore({
    prefs: initial,
    saveState: 'saved', // 'saved' | 'saving'
  });

  let localTimer = null;
  let cloudTimer = null;
  let booted = false;
  let unsubAuth = null;
  let unsubCloud = null;
  let unloadHandler = null;

  const isSignedInCloud = () => {
    const st = cloud?.getStatus?.();
    return Boolean(st?.ready && st?.user && !st.user.isAnonymous);
  };

  const clearLocalTimer = () => {
    if (localTimer) {
      clearTimeout(localTimer);
      localTimer = null;
    }
  };

  const clearCloudTimer = () => {
    if (cloudTimer) {
      clearTimeout(cloudTimer);
      cloudTimer = null;
    }
  };

  const flushLocal = () => {
    const hadPending = Boolean(localTimer);
    clearLocalTimer();
    const cur = store.getState().prefs;
    saveGraphPrefs(cur, storage);
    if (hadPending || store.getState().saveState !== 'saved') {
      store.setState({ saveState: 'saved' });
    }
  };

  const scheduleCloudSync = (nextPrefs) => {
    clearCloudTimer();
    if (!isSignedInCloud()) return;
    cloudTimer = setTimeout(() => {
      cloudTimer = null;
      if (isSignedInCloud()) {
        cloud.saveGraphPrefs?.(nextPrefs);
      }
    }, cloudDebounceMs);
  };

  const commitImmediate = (nextPrefs, { syncCloud = true } = {}) => {
    clearLocalTimer();
    store.setState({ prefs: nextPrefs, saveState: 'saved' });
    saveGraphPrefs(nextPrefs, storage);
    if (syncCloud) scheduleCloudSync(nextPrefs);
    return nextPrefs;
  };

  const actions = {
    updatePrefs(patch = {}, { debounceMs = 0 } = {}) {
      const next = normalizeGraphPrefs({
        ...store.getState().prefs,
        ...patch,
        updatedAt: now(),
      });
      if (debounceMs > 0) {
        clearLocalTimer();
        store.setState({ prefs: next, saveState: 'saving' });
        localTimer = setTimeout(() => {
          localTimer = null;
          saveGraphPrefs(store.getState().prefs, storage);
          store.setState({ saveState: 'saved' });
        }, debounceMs);
        scheduleCloudSync(next);
        return next;
      }
      return commitImmediate(next, { syncCloud: true });
    },

    toggleCircleMode() {
      const next = toggleCircleModePrefs(store.getState().prefs, now());
      return commitImmediate(next, { syncCloud: true });
    },

    resetDefaults() {
      const next = normalizeGraphPrefs({
        ...DEFAULT_GRAPH_PREFS,
        updatedAt: now(),
      });
      return commitImmediate(next, { syncCloud: true });
    },

    applyCloudPrefs(rawCloud) {
      if (!rawCloud || typeof rawCloud !== 'object') return false;
      const cloudPrefs = normalizeGraphPrefs(rawCloud);
      if (!shouldApplyCloudGraphPrefs(store.getState().prefs, cloudPrefs)) {
        return false;
      }
      clearLocalTimer();
      clearCloudTimer();
      store.setState({ prefs: cloudPrefs, saveState: 'saved' });
      saveGraphPrefs(cloudPrefs, storage);
      return true;
    },

    replaceFromBackup(rawPrefs) {
      const next = normalizeGraphPrefs({
        ...rawPrefs,
        updatedAt: now(),
      });
      return commitImmediate(next, { syncCloud: true });
    },

    flushLocal,

    boot() {
      if (booted) return;
      booted = true;

      if (attachUnloadListeners && typeof window !== 'undefined') {
        unloadHandler = () => flushLocal();
        window.addEventListener('beforeunload', unloadHandler);
        window.addEventListener('pagehide', unloadHandler);
      }

      if (typeof cloud?.subscribeAuth === 'function') {
        unsubAuth = cloud.subscribeAuth((user, meta) => {
          if (unsubCloud) {
            try { unsubCloud(); } catch { /* noop */ }
            unsubCloud = null;
          }
          if (user && !user.isAnonymous && meta?.ready && typeof cloud.listenGraphPrefs === 'function') {
            unsubCloud = cloud.listenGraphPrefs((raw) => actions.applyCloudPrefs(raw));
          }
        });
      }
    },

    dispose() {
      clearLocalTimer();
      clearCloudTimer();
      if (unsubCloud) {
        try { unsubCloud(); } catch { /* noop */ }
        unsubCloud = null;
      }
      if (unsubAuth) {
        try { unsubAuth(); } catch { /* noop */ }
        unsubAuth = null;
      }
      if (unloadHandler && typeof window !== 'undefined') {
        window.removeEventListener('beforeunload', unloadHandler);
        window.removeEventListener('pagehide', unloadHandler);
        unloadHandler = null;
      }
      booted = false;
    },

    getLocalDebounceMs: () => localDebounceMs,
    getCloudDebounceMs: () => cloudDebounceMs,
  };

  return { store, actions };
}

const singleton = createGraphPrefsController({
  localDebounceMs: 150,
  cloudDebounceMs: 800,
  attachUnloadListeners: true,
});

export const graphPrefsStore = singleton.store;
export const graphPrefsActions = singleton.actions;
