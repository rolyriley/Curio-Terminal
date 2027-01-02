import { createStore } from './createStore.js';
import { createCollectionStorage } from '../services/collectionStorage.js';
import { uid } from '../lib/schema.js';
import {
  normalizeSynapse,
  toFirestoreSynapse,
  importAndDedupeSynapses,
  getSynapsePairKey,
  normalizePathway,
  toFirestorePathway,
} from '../lib/synapseModel.js';

const synapseStorage = createCollectionStorage({
  storageKey: 'curio.synapses.v1',
  collectionName: 'synapses',
  normalize: normalizeSynapse,
  toFirestore: toFirestoreSynapse,
  sort: (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0),
});

const pathwayStorage = createCollectionStorage({
  storageKey: 'curio.pathways.v1',
  collectionName: 'pathways',
  normalize: normalizePathway,
  toFirestore: toFirestorePathway,
  sort: (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0),
});

export const synapseStore = createStore({
  synapses: synapseStorage.loadLocal(),
  pathways: pathwayStorage.loadLocal(),
  mode: 'local',
});

let booted = false;

export const synapseActions = {
  boot() {
    if (booted) return;
    booted = true;
    synapseStore.setState({
      synapses: synapseStorage.loadLocal(),
      pathways: pathwayStorage.loadLocal(),
    });
    synapseStorage.subscribeCloud({
      onModeChange: (mode) => synapseStore.setState({ mode }),
      onItems: (synapses) => synapseStore.setState({ synapses }),
    });
    pathwayStorage.subscribeCloud({
      onItems: (pathways) => synapseStore.setState({ pathways }),
    });
  },

  upsertSynapse({ id = '', source, target, type = 'intra', label = '', mechanism = '' }) {
    const existingList = synapseStore.getState().synapses;
    const pairKey = getSynapsePairKey(source, target);
    const matched = (id && existingList.find((x) => x.id === id))
      || existingList.find((x) => getSynapsePairKey(x.source, x.target) === pairKey);

    const now = Date.now();
    const clean = normalizeSynapse({
      id: matched?.id || id || uid('syn'),
      source,
      target,
      type,
      label,
      mechanism,
      createdAt: matched?.createdAt || now,
      updatedAt: now,
    });
    if (!clean) return null;

    synapseStorage.saveItem(clean);
    synapseStore.setState((s) => ({
      synapses: [clean, ...s.synapses.filter((x) => x.id !== clean.id && getSynapsePairKey(x.source, x.target) !== pairKey)],
    }));
    return clean;
  },

  deleteSynapse(id) {
    if (!id) return;
    synapseStorage.deleteItem(id);
    synapseStore.setState((s) => ({
      synapses: s.synapses.filter((x) => x.id !== id),
    }));
  },

  removeForCurio(curioId) {
    if (!curioId) return;
    const doomed = synapseStore.getState().synapses.filter((x) => x.source === curioId || x.target === curioId);
    if (doomed.length === 0) return;
    doomed.forEach((d) => synapseStorage.deleteItem(d.id));
    const doomedIds = new Set(doomed.map((d) => d.id));
    synapseStore.setState((s) => ({
      synapses: s.synapses.filter((x) => !doomedIds.has(x.id)),
      pathways: s.pathways.map((p) => {
        if (!p.nodeIds.includes(curioId) && !p.edgeIds.some((eid) => doomedIds.has(eid))) return p;
        const updated = {
          ...p,
          nodeIds: p.nodeIds.filter((nid) => nid !== curioId),
          edgeIds: p.edgeIds.filter((eid) => !doomedIds.has(eid)),
          updatedAt: Date.now(),
        };
        pathwayStorage.saveItem(updated);
        return updated;
      }),
    }));
  },

  importSynapses(rawList = []) {
    const res = importAndDedupeSynapses(synapseStore.getState().synapses, rawList);
    synapseStorage.replaceAll(res.merged);
    synapseStore.setState({ synapses: res.merged });
    return res;
  },

  savePathway({ id = '', name, subject = '', nodeIds = [], edgeIds = [] }) {
    const existingList = synapseStore.getState().pathways;
    const matched = id ? existingList.find((p) => p.id === id) : null;
    const now = Date.now();
    const clean = normalizePathway({
      id: matched?.id || id || uid('pw'),
      name,
      subject,
      nodeIds,
      edgeIds,
      createdAt: matched?.createdAt || now,
      updatedAt: now,
    });
    if (!clean) return null;
    pathwayStorage.saveItem(clean);
    synapseStore.setState((s) => ({
      pathways: [clean, ...s.pathways.filter((p) => p.id !== clean.id)],
    }));
    return clean;
  },

  deletePathway(id) {
    if (!id) return;
    pathwayStorage.deleteItem(id);
    synapseStore.setState((s) => ({
      pathways: s.pathways.filter((p) => p.id !== id),
    }));
  },

  replaceAllSynapses(items = []) {
    const clean = synapseStorage.replaceAll(items);
    synapseStore.setState({ synapses: clean });
    return clean;
  },

  replaceAllPathways(items = []) {
    const clean = pathwayStorage.replaceAll(items);
    synapseStore.setState({ pathways: clean });
    return clean;
  },

  clearAll() {
    const cur = synapseStore.getState();
    cur.synapses.forEach((x) => synapseStorage.deleteItem(x.id));
    cur.pathways.forEach((p) => pathwayStorage.deleteItem(p.id));
    synapseStorage.saveLocal([]);
    pathwayStorage.saveLocal([]);
    synapseStore.setState({ synapses: [], pathways: [] });
  },

  exportAll: () => ({
    synapses: synapseStore.getState().synapses,
    pathways: synapseStore.getState().pathways,
  }),
};
