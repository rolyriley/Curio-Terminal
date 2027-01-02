import { createStore } from './createStore.js';
import { applyShortcutOverride, resolveShortcuts } from '../lib/shortcuts.js';

const STORAGE_KEY = 'curio.shortcuts.v1';

function loadOverrides() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveOverrides(map) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    }
  } catch { /* ignore */ }
}

const initialOverrides = loadOverrides();

export const shortcutStore = createStore({
  overrides: initialOverrides,
  resolved: resolveShortcuts(initialOverrides),
});

export const shortcutActions = {
  setOverride(id, combo) {
    const next = applyShortcutOverride(shortcutStore.getState().overrides, id, combo);
    saveOverrides(next);
    shortcutStore.setState({ overrides: next, resolved: resolveShortcuts(next) });
  },

  resetAll() {
    saveOverrides({});
    shortcutStore.setState({ overrides: {}, resolved: resolveShortcuts({}) });
  },

  getCombo(id) {
    return shortcutStore.getState().resolved.find((s) => s.id === id)?.combo || '';
  },

  replaceOverrides(map) {
    const clean = map && typeof map === 'object' ? map : {};
    saveOverrides(clean);
    shortcutStore.setState({ overrides: clean, resolved: resolveShortcuts(clean) });
  },
};
