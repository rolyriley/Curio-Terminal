import { createStore } from './createStore.js';
import { createCollectionStorage } from '../services/collectionStorage.js';
import { uid } from '../lib/schema.js';

function normalizeFormula(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  const title = String(raw.title || '').trim();
  const latex = String(raw.latex || '').trim();
  if (!id || !title || !latex) return null;
  return {
    id,
    subject: String(raw.subject || 'Custom').trim().slice(0, 32) || 'Custom',
    category: String(raw.category || 'Pinned').trim().slice(0, 48) || 'Pinned',
    title: title.slice(0, 80),
    latex: latex.slice(0, 500),
    note: String(raw.note || '').trim().slice(0, 300),
    custom: true,
    createdAt: Number(raw.createdAt) || Date.now(),
  };
}

function toFirestoreFormula(item) {
  const n = normalizeFormula(item);
  if (!n) return {};
  return {
    subject: n.subject,
    category: n.category,
    title: n.title,
    latex: n.latex,
    note: n.note,
    custom: true,
    createdAt: n.createdAt,
  };
}

const storage = createCollectionStorage({
  storageKey: 'curio.formulas.v1',
  collectionName: 'formulas',
  normalize: normalizeFormula,
  toFirestore: toFirestoreFormula,
  sort: (a, b) => (b.createdAt || 0) - (a.createdAt || 0),
});

export const formulaStore = createStore({
  items: storage.loadLocal(),
  mode: 'local',
});

let booted = false;

export const formulaActions = {
  boot() {
    if (booted) return;
    booted = true;
    formulaStore.setState({ items: storage.loadLocal() });
    storage.subscribeCloud({
      onModeChange: (mode) => formulaStore.setState({ mode }),
      onItems: (items) => formulaStore.setState({ items }),
    });
  },

  addFormula({ title, latex, subject = 'Custom', category = 'Pinned', note = '' }) {
    const clean = normalizeFormula({
      id: uid('frm'),
      title,
      latex,
      subject,
      category,
      note,
      createdAt: Date.now(),
    });
    if (!clean) return null;
    storage.saveItem(clean);
    formulaStore.setState((s) => ({ items: [clean, ...s.items.filter((x) => x.id !== clean.id)] }));
    return clean;
  },

  deleteFormula(id) {
    storage.deleteItem(id);
    formulaStore.setState((s) => ({ items: s.items.filter((x) => x.id !== id) }));
  },

  replaceAll(items = []) {
    const clean = storage.replaceAll(items);
    formulaStore.setState({ items: clean });
    return clean;
  },

  exportAll: () => formulaStore.getState().items,
};
