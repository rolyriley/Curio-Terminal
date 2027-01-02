import { createStore } from './createStore.js';
import { createCollectionStorage } from '../services/collectionStorage.js';
import {
  BUILTIN_SLASH_MACROS,
  SLASH_MACROS_STORAGE_KEY,
  normalizeSlashMacro,
  toFirestoreSlashMacro,
} from '../lib/slashMacros.js';
import { uid } from '../lib/schema.js';

const storage = createCollectionStorage({
  storageKey: SLASH_MACROS_STORAGE_KEY,
  collectionName: 'slashMacros',
  normalize: normalizeSlashMacro,
  toFirestore: toFirestoreSlashMacro,
});

export const slashMacroStore = createStore({
  customMacros: [],
});

let booted = false;

export const slashMacroActions = {
  boot() {
    if (booted) return;
    booted = true;
    slashMacroStore.setState({ customMacros: storage.loadLocal() });
    storage.subscribeCloud({
      onItems: (items) => slashMacroStore.setState({ customMacros: items.filter((m) => m && !m.builtin) }),
    });
  },

  getAllMacros() {
    return [...BUILTIN_SLASH_MACROS, ...slashMacroStore.getState().customMacros];
  },

  addMacro({ command, label, prompt }) {
    const clean = normalizeSlashMacro({ id: uid('smac'), command, label, prompt, builtin: false });
    if (!clean) return null;
    slashMacroStore.setState((s) => ({
      customMacros: [clean, ...s.customMacros.filter((x) => x.command !== clean.command)],
    }));
    storage.saveItem(clean);
    return clean;
  },

  deleteMacro(id) {
    slashMacroStore.setState((s) => ({ customMacros: s.customMacros.filter((x) => x.id !== id) }));
    storage.deleteItem(id);
  },

  replaceAll(items = []) {
    const next = storage.replaceAll((Array.isArray(items) ? items : []).filter((m) => !m?.builtin));
    slashMacroStore.setState({ customMacros: next });
    return next;
  },
};
