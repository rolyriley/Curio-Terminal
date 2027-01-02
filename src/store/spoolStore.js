import { createStore } from './createStore.js';
import { createCollectionStorage } from '../services/collectionStorage.js';
import { uid } from '../lib/schema.js';
import { normalizeSpool, toFirestoreSpool, computePrintCostMyr } from '../lib/workshopMath.js';

const GPIO_KEY = 'curio.gpioAllocations.v1';

function loadGpio() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(GPIO_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveGpio(list) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(GPIO_KEY, JSON.stringify(list));
    }
  } catch { /* ignore */ }
}

const storage = createCollectionStorage({
  storageKey: 'curio.spools.v1',
  collectionName: 'spools',
  normalize: normalizeSpool,
  toFirestore: toFirestoreSpool,
  sort: (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0),
});

export const spoolStore = createStore({
  spools: storage.loadLocal(),
  gpioAllocations: loadGpio(),
  mode: 'local',
});

let booted = false;

export const spoolActions = {
  boot() {
    if (booted) return;
    booted = true;
    spoolStore.setState({ spools: storage.loadLocal(), gpioAllocations: loadGpio() });
    storage.subscribeCloud({
      onModeChange: (mode) => spoolStore.setState({ mode }),
      onItems: (spools) => spoolStore.setState({ spools }),
    });
  },

  addSpool(input) {
    const clean = normalizeSpool({ ...input, id: input.id || uid('spl'), updatedAt: Date.now() });
    if (!clean) return null;
    storage.saveItem(clean);
    spoolStore.setState((s) => ({ spools: [clean, ...s.spools.filter((x) => x.id !== clean.id)] }));
    return clean;
  },

  deductGrams(id, grams) {
    const target = spoolStore.getState().spools.find((s) => s.id === id);
    if (!target) return null;
    const g = Math.max(0, Math.round(Number(grams) || 0));
    const costMyr = computePrintCostMyr(g, target.costPerKgMyr);
    const updated = normalizeSpool({
      ...target,
      remainingGrams: Math.max(0, target.remainingGrams - g),
      updatedAt: Date.now(),
    });
    storage.saveItem(updated);
    spoolStore.setState((s) => ({ spools: s.spools.map((x) => (x.id === id ? updated : x)) }));
    return { spool: updated, gramsUsed: g, costMyr };
  },

  rechargeDesiccant(id, dateStr) {
    const target = spoolStore.getState().spools.find((s) => s.id === id);
    if (!target) return;
    const updated = normalizeSpool({ ...target, lastDesiccantDate: dateStr, updatedAt: Date.now() });
    storage.saveItem(updated);
    spoolStore.setState((s) => ({ spools: s.spools.map((x) => (x.id === id ? updated : x)) }));
  },

  deleteSpool(id) {
    storage.deleteItem(id);
    spoolStore.setState((s) => ({ spools: s.spools.filter((x) => x.id !== id) }));
  },

  addGpioAllocation({ board, gpio, signal, project = 'Main Rig' }) {
    const entry = {
      id: uid('gpio'),
      board: board === 's3-zero' ? 's3-zero' : 'devkit',
      gpio: Number(gpio),
      signal: String(signal || '').trim().slice(0, 64),
      project: String(project || 'Main Rig').trim().slice(0, 48),
    };
    if (!entry.signal) return null;
    const next = [...spoolStore.getState().gpioAllocations, entry];
    saveGpio(next);
    spoolStore.setState({ gpioAllocations: next });
    return entry;
  },

  deleteGpioAllocation(id) {
    const next = spoolStore.getState().gpioAllocations.filter((x) => x.id !== id);
    saveGpio(next);
    spoolStore.setState({ gpioAllocations: next });
  },

  replaceSpools(items = []) {
    const clean = storage.replaceAll(items);
    spoolStore.setState({ spools: clean });
    return clean;
  },
};
