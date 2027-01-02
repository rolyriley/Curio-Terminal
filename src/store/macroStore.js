/**
 * Local-only Trusted Macros store (strictly localStorage — NEVER synced to
 * Firestore and NEVER writable by Herta AI tools).
 */
import { createStore } from './createStore.js';
import {
  DEFAULT_TRUSTED_MACROS,
  TRUSTED_MACROS_STORAGE_KEY,
  normalizeTrustedMacro,
} from '../lib/trustedMacros.js';

function loadMacros() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return DEFAULT_TRUSTED_MACROS.map((m) => ({ ...m, joints: [...m.joints] }));
    }
    const raw = window.localStorage.getItem(TRUSTED_MACROS_STORAGE_KEY);
    if (!raw) return DEFAULT_TRUSTED_MACROS.map((m) => ({ ...m, joints: [...m.joints] }));
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_TRUSTED_MACROS.map((m) => ({ ...m, joints: [...m.joints] }));
    return parsed.map(normalizeTrustedMacro).filter(Boolean);
  } catch {
    return DEFAULT_TRUSTED_MACROS.map((m) => ({ ...m, joints: [...m.joints] }));
  }
}

function persistMacros(macros) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(TRUSTED_MACROS_STORAGE_KEY, JSON.stringify(macros));
  } catch { /* noop */ }
}

export const macroStore = createStore({
  macros: loadMacros(),
});

export const macroActions = {
  addMacro(input) {
    const m = normalizeTrustedMacro(input);
    if (!m) return null;
    macroStore.setState((s) => {
      const next = [m, ...s.macros.filter((x) => x.id !== m.id)];
      persistMacros(next);
      return { macros: next };
    });
    return m;
  },

  updateMacro(id, patch) {
    const cur = macroStore.getState().macros.find((x) => x.id === id);
    if (!cur) return null;
    const nextMacro = normalizeTrustedMacro({ ...cur, ...patch, id: cur.id });
    if (!nextMacro) return null;
    macroStore.setState((s) => {
      const next = s.macros.map((x) => (x.id === id ? nextMacro : x));
      persistMacros(next);
      return { macros: next };
    });
    return nextMacro;
  },

  deleteMacro(id) {
    macroStore.setState((s) => {
      const next = s.macros.filter((x) => x.id !== id);
      persistMacros(next);
      return { macros: next };
    });
  },

  resetDefaults() {
    const next = DEFAULT_TRUSTED_MACROS.map((m) => ({ ...m, joints: [...m.joints] }));
    persistMacros(next);
    macroStore.setState({ macros: next });
    return next;
  },

  replaceAll(items = []) {
    const next = (Array.isArray(items) ? items : []).map(normalizeTrustedMacro).filter(Boolean);
    persistMacros(next);
    macroStore.setState({ macros: next });
    return next;
  },
};
