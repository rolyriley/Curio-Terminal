import { createStore } from './createStore.js';
import { inventoryStorage } from '../services/inventory/inventoryStorage.js';
import { normalizeInventoryItem, sortInventoryItems } from '../services/inventory/inventoryModel.js';
import { uid } from '../lib/schema.js';
import { trashActions } from './trashStore.js';
import { vaultActions } from './vaultStore.js';

export const inventoryStore = createStore({
  items: [],
  syncMode: 'local',
});

let booted = false;

export const inventoryActions = {
  boot() {
    if (booted) return;
    booted = true;
    const localItems = inventoryStorage.loadLocal();
    inventoryStore.setState({ items: localItems, syncMode: 'local' });

    inventoryStorage.subscribeCloud({
      onModeChange: (mode) => inventoryStore.setState({ syncMode: mode }),
      onItems: (cloudItems) => inventoryStore.setState({ items: cloudItems }),
    });
  },

  addItem(input) {
    const cleanName = String(input?.name || '').trim();
    if (!cleanName) return null;
    const item = normalizeInventoryItem({
      ...input,
      id: input?.id || uid('part'),
      name: cleanName,
      updatedAt: Date.now(),
    });
    inventoryStore.setState((s) => ({
      items: sortInventoryItems([item, ...s.items.filter((x) => x.id !== item.id)]),
    }));
    inventoryStorage.saveItem(item);
    return item;
  },

  updateItem(id, patch) {
    let saved = null;
    inventoryStore.setState((s) => {
      const next = s.items.map((it) => {
        if (it.id !== id) return it;
        saved = normalizeInventoryItem({ ...it, ...patch, id: it.id, updatedAt: Date.now() });
        return saved;
      });
      return { items: sortInventoryItems(next) };
    });
    if (saved) inventoryStorage.saveItem(saved);
    return saved;
  },

  adjustQty(id, delta) {
    const cur = inventoryStore.getState().items.find((x) => x.id === id);
    if (!cur) return null;
    return inventoryActions.updateItem(id, { qty: Math.max(0, (Number(cur.qty) || 0) + Number(delta || 0)) });
  },

  deleteItem(id) {
    if (!id) return;
    const removed = inventoryStore.getState().items.find((x) => x.id === id) || null;
    inventoryStore.setState((s) => ({ items: s.items.filter((x) => x.id !== id) }));
    inventoryStorage.deleteItem(id);
    if (removed) {
      const entry = trashActions.softDelete('part', removed, removed.name);
      vaultActions.toast(`Moved "${removed.name}" to Trash.`, 'info', {
        durationMs: 5000,
        actionLabel: 'Undo',
        onAction: () => entry && trashActions.restore(entry.trashId),
      });
    }
  },
};

trashActions.registerRestoreHandler('part', (part) => inventoryActions.addItem(part));
