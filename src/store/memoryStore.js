import { createStore } from './createStore.js';
import { vaultActions } from './vaultStore.js';
import { memoryStorage } from '../services/herta/memoryStorage.js';
import { upsertMemoryItem, removeMemoryItem, normalizeMemoryDoc } from '../services/herta/memoryModel.js';

export const memoryStore = createStore({
  items: [],
  autoLearnEnabled: true,
  mode: 'local',
});

let booted = false;

function persist(nextState) {
  const doc = normalizeMemoryDoc({
    items: nextState.items,
    autoLearnEnabled: nextState.autoLearnEnabled,
  });
  memoryStore.setState(doc);
  memoryStorage.save(doc);
  return doc;
}

export const memoryActions = {
  boot() {
    if (booted) return;
    booted = true;
    const local = memoryStorage.loadLocal();
    memoryStore.setState({ ...local, mode: 'local' });

    memoryStorage.subscribeCloud({
      onModeChange: (mode) => memoryStore.setState({ mode }),
      onMemory: (doc) => memoryStore.setState({
        items: doc.items,
        autoLearnEnabled: doc.autoLearnEnabled,
      }),
    });
  },

  saveMemory({ fact, category = 'general', id = '', source = 'manual' } = {}) {
    const cur = memoryStore.getState();
    if (source === 'herta' && !cur.autoLearnEnabled) {
      return {
        ok: false,
        paused: true,
        error: 'Auto-learning is currently paused by the operator.',
      };
    }

    const res = upsertMemoryItem(cur.items, { id, fact, category });
    if (!res.ok) return res;

    persist({ items: res.items, autoLearnEnabled: cur.autoLearnEnabled });
    if (source === 'herta') {
      vaultActions.toast('Memory updated', 'info');
    }
    return {
      ok: true,
      action: res.action,
      item: res.item,
      totalMemories: res.items.length,
    };
  },

  deleteMemory(idOrQuery, { source = 'manual' } = {}) {
    const cur = memoryStore.getState();
    const res = removeMemoryItem(cur.items, idOrQuery);
    if (!res.ok) return res;

    persist({ items: res.items, autoLearnEnabled: cur.autoLearnEnabled });
    if (source === 'herta') {
      vaultActions.toast('Memory updated', 'info');
    }
    return { ok: true, removed: res.removed, totalMemories: res.items.length };
  },

  clearAll() {
    const cur = memoryStore.getState();
    persist({ items: [], autoLearnEnabled: cur.autoLearnEnabled });
    vaultActions.toast('All saved memories cleared.', 'info');
  },

  toggleAutoLearn() {
    const cur = memoryStore.getState();
    const nextEnabled = !cur.autoLearnEnabled;
    persist({ items: cur.items, autoLearnEnabled: nextEnabled });
    vaultActions.toast(`Auto-learning ${nextEnabled ? 'resumed' : 'paused'}.`, 'info');
    return nextEnabled;
  },
};
