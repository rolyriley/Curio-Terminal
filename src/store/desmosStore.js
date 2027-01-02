import { createStore } from './createStore.js';
import { vaultStore, vaultActions } from './vaultStore.js';
import { getDesmosApiKey } from '../services/desmosLoader.js';

export const DESMOS_THEME_STORAGE_KEY = 'curio.desmos.theme.v1';

export function normalizeDesmosTheme(value) {
  return value === 'light' ? 'light' : 'dark';
}

function resolveThemeStorage(explicit) {
  if (explicit) return explicit;
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch { /* ignore restricted storage access */ }
  return null;
}

export function loadDesmosTheme(storage) {
  const s = resolveThemeStorage(storage);
  if (!s) return 'dark';
  try {
    return normalizeDesmosTheme(s.getItem(DESMOS_THEME_STORAGE_KEY));
  } catch {
    return 'dark';
  }
}

export function saveDesmosTheme(theme, storage) {
  const normalized = normalizeDesmosTheme(theme);
  const s = resolveThemeStorage(storage);
  if (s) {
    try {
      s.setItem(DESMOS_THEME_STORAGE_KEY, normalized);
    } catch { /* ignore quota errors */ }
  }
  return normalized;
}

export const desmosStore = createStore({
  mode: '2d',
  desmosTheme: loadDesmosTheme(),
  pendingPlot: null,
  lastPlot: null,
  plotSeq: 0,
});

export function normalizeDesmosMode(mode) {
  if (mode === '3d') return '3d';
  if (mode === 'geometry') return 'geometry';
  return '2d';
}

export function normalizeDesmosPlotPayload(args = {}) {
  const rawList = Array.isArray(args?.expressions) ? args.expressions : [];
  const expressions = rawList
    .map((entry, idx) => {
      const latex = typeof entry?.latex === 'string' ? entry.latex.trim() : '';
      if (!latex) return null;
      const id = typeof entry?.id === 'string' && entry.id.trim()
        ? entry.id.trim()
        : `herta_expr_${idx + 1}`;
      const color = typeof entry?.color === 'string' && entry.color.trim()
        ? entry.color.trim()
        : undefined;
      return color ? { id, latex, color } : { id, latex };
    })
    .filter(Boolean);

  let bounds = null;
  if (args?.bounds && typeof args.bounds === 'object') {
    const left = Number(args.bounds.left);
    const right = Number(args.bounds.right);
    const bottom = Number(args.bounds.bottom);
    const top = Number(args.bounds.top);
    if (
      Number.isFinite(left)
      && Number.isFinite(right)
      && Number.isFinite(bottom)
      && Number.isFinite(top)
      && right > left
      && top > bottom
    ) {
      bounds = { left, right, bottom, top };
    }
  }

  return {
    mode: normalizeDesmosMode(args?.mode),
    expressions,
    bounds,
    degreeMode: typeof args?.degreeMode === 'boolean' ? args.degreeMode : undefined,
  };
}

export const desmosActions = {
  setMode(mode) {
    desmosStore.setState({ mode: normalizeDesmosMode(mode) });
  },

  setDesmosTheme(theme) {
    const next = saveDesmosTheme(theme);
    desmosStore.setState({ desmosTheme: next });
    return next;
  },

  toggleDesmosTheme() {
    const cur = desmosStore.getState().desmosTheme || 'dark';
    return desmosActions.setDesmosTheme(cur === 'dark' ? 'light' : 'dark');
  },

  enqueuePlot(payload) {
    const normalized = normalizeDesmosPlotPayload(payload);
    const nextSeq = desmosStore.getState().plotSeq + 1;
    const entry = { seq: nextSeq, ...normalized, createdAt: Date.now() };
    desmosStore.setState({
      mode: normalized.mode,
      plotSeq: nextSeq,
      pendingPlot: entry,
      lastPlot: entry,
    });
    return entry;
  },

  markPlotApplied(seq) {
    const cur = desmosStore.getState().pendingPlot;
    if (cur && cur.seq === seq) {
      desmosStore.setState({ pendingPlot: null });
    }
  },

  openDesmos({ preferSplit = false } = {}) {
    const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 1024;
    const curTab = vaultStore.getState().centerTab;
    if (preferSplit && isDesktop && curTab !== 'desmos' && typeof vaultActions.openSplitPane === 'function') {
      vaultActions.openSplitPane('desmos');
    } else {
      vaultActions.setCenterTab('desmos');
    }
  },

  plotFromHerta(args = {}) {
    const normalized = normalizeDesmosPlotPayload(args);
    if (normalized.expressions.length === 0) {
      return {
        ok: false,
        error: 'At least one expression with a non-empty latex string is required.',
      };
    }
    const entry = desmosActions.enqueuePlot(normalized);
    desmosActions.openDesmos({ preferSplit: true });
    const hasApiKey = Boolean(getDesmosApiKey());
    return {
      ok: true,
      seq: entry.seq,
      mode: normalized.mode,
      plottedCount: normalized.expressions.length,
      expressions: normalized.expressions,
      bounds: normalized.bounds,
      degreeMode: normalized.degreeMode ?? null,
      hasApiKey,
      message: hasApiKey
        ? `Opened Desmos (${normalized.mode.toUpperCase()}) and queued ${normalized.expressions.length} expression(s).`
        : `Queued ${normalized.expressions.length} expression(s) and opened Desmos Lab. Operator must enter a personal Desmos API key (https://www.desmos.com/my-api) to render.`,
    };
  },
};
