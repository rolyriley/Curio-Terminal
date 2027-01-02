import { createStore } from './createStore.js';
import { createCollectionStorage } from '../services/collectionStorage.js';
import { normalizeFocusSession, toFirestoreFocusSession } from '../lib/focusStats.js';
import { uid } from '../lib/schema.js';

export const FOCUS_STORAGE_KEY = 'curio.focusSessions.v1';

const sortByEndedDesc = (a, b) => (b.endedAt || 0) - (a.endedAt || 0);

const storage = createCollectionStorage({
  storageKey: FOCUS_STORAGE_KEY,
  collectionName: 'focusSessions',
  normalize: normalizeFocusSession,
  toFirestore: toFirestoreFocusSession,
  sort: sortByEndedDesc,
});

export const focusStore = createStore({
  sessions: [],
  syncMode: 'local',
});

let booted = false;

export const focusActions = {
  boot() {
    if (booted) return;
    booted = true;
    const local = storage.loadLocal();
    focusStore.setState({ sessions: local, syncMode: 'local' });

    storage.subscribeCloud({
      onModeChange: (syncMode) => focusStore.setState({ syncMode }),
      onItems: (sessions) => focusStore.setState({ sessions }),
    });
  },

  logSession(input) {
    const item = normalizeFocusSession({
      ...input,
      id: input?.id || uid('foc'),
      endedAt: input?.endedAt || Date.now(),
    });
    focusStore.setState((s) => ({
      sessions: [item, ...s.sessions.filter((x) => x.id !== item.id)].sort(sortByEndedDesc),
    }));
    storage.saveItem(item);
    return item;
  },

  deleteSession(id) {
    if (!id) return;
    focusStore.setState((s) => ({ sessions: s.sessions.filter((x) => x.id !== id) }));
    storage.deleteItem(id);
  },

  replaceAll(items) {
    const next = storage.replaceAll(items);
    focusStore.setState({ sessions: next });
    return next;
  },
};
