import { createStore } from './createStore.js';
import { createCollectionStorage } from '../services/collectionStorage.js';
import { uid } from '../lib/schema.js';
import { trashActions } from './trashStore.js';
import { vaultActions } from './vaultStore.js';

export const KANBAN_COLUMNS = ['backlog', 'doing', 'done'];

function normalizeCard(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  const title = String(raw.title || '').trim();
  if (!id || !title) return null;
  return {
    id,
    title: title.slice(0, 100),
    project: String(raw.project || 'Build').trim().slice(0, 40) || 'Build',
    column: KANBAN_COLUMNS.includes(raw.column) ? raw.column : 'backlog',
    notes: String(raw.notes || '').trim().slice(0, 400),
    updatedAt: Number(raw.updatedAt) || Date.now(),
  };
}

function toFirestoreCard(item) {
  const n = normalizeCard(item);
  if (!n) return {};
  return { title: n.title, project: n.project, column: n.column, notes: n.notes, updatedAt: n.updatedAt };
}

const storage = createCollectionStorage({
  storageKey: 'curio.kanban.v1',
  collectionName: 'kanban',
  normalize: normalizeCard,
  toFirestore: toFirestoreCard,
  sort: (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0),
});

export const kanbanStore = createStore({
  cards: storage.loadLocal(),
  mode: 'local',
});

let booted = false;

export const kanbanActions = {
  boot() {
    if (booted) return;
    booted = true;
    kanbanStore.setState({ cards: storage.loadLocal() });
    storage.subscribeCloud({
      onModeChange: (mode) => kanbanStore.setState({ mode }),
      onItems: (cards) => kanbanStore.setState({ cards }),
    });
  },

  addCard({ title, project = 'Build', column = 'backlog', notes = '' }) {
    const clean = normalizeCard({ id: uid('kb'), title, project, column, notes, updatedAt: Date.now() });
    if (!clean) return null;
    storage.saveItem(clean);
    kanbanStore.setState((s) => ({ cards: [clean, ...s.cards.filter((x) => x.id !== clean.id)] }));
    return clean;
  },

  moveCard(id, column) {
    if (!KANBAN_COLUMNS.includes(column)) return;
    const target = kanbanStore.getState().cards.find((c) => c.id === id);
    if (!target) return;
    const updated = normalizeCard({ ...target, column, updatedAt: Date.now() });
    storage.saveItem(updated);
    kanbanStore.setState((s) => ({ cards: s.cards.map((c) => (c.id === id ? updated : c)) }));
  },

  restoreCard(card) {
    const clean = normalizeCard({ ...card, updatedAt: Date.now() });
    if (!clean) return null;
    storage.saveItem(clean);
    kanbanStore.setState((s) => ({ cards: [clean, ...s.cards.filter((x) => x.id !== clean.id)] }));
    return clean;
  },

  deleteCard(id) {
    const target = kanbanStore.getState().cards.find((c) => c.id === id) || null;
    storage.deleteItem(id);
    kanbanStore.setState((s) => ({ cards: s.cards.filter((c) => c.id !== id) }));
    if (target) {
      const entry = trashActions.softDelete('kanban', target, target.title);
      vaultActions.toast(`Moved "${target.title}" to Trash.`, 'info', {
        durationMs: 5000,
        actionLabel: 'Undo',
        onAction: () => entry && trashActions.restore(entry.trashId),
      });
    }
    return target;
  },

  replaceAll(items = []) {
    const clean = storage.replaceAll(items);
    kanbanStore.setState({ cards: clean });
    return clean;
  },
};

trashActions.registerRestoreHandler('kanban', (card) => kanbanActions.restoreCard(card));
