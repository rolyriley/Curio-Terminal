import { createStore } from './createStore.js';
import { createCollectionStorage } from '../services/collectionStorage.js';
import { uid } from '../lib/schema.js';
import {
  DEFAULT_NOZZLE_PRESETS,
  normalizeDfmLog,
  toFirestoreDfmLog,
  normalizeSpatialPin,
  toFirestoreSpatialPin,
} from '../lib/dfmData.js';

const PRESETS_KEY = 'curio.nozzlePresets.v1';

function loadNozzlePresets() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [...DEFAULT_NOZZLE_PRESETS];
    const raw = window.localStorage.getItem(PRESETS_KEY);
    if (!raw) return [...DEFAULT_NOZZLE_PRESETS];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : [...DEFAULT_NOZZLE_PRESETS];
  } catch {
    return [...DEFAULT_NOZZLE_PRESETS];
  }
}

function saveNozzlePresets(list) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(PRESETS_KEY, JSON.stringify(list));
    }
  } catch { /* ignore */ }
}

const logStorage = createCollectionStorage({
  storageKey: 'curio.dfmLogs.v1',
  collectionName: 'dfmLogs',
  normalize: normalizeDfmLog,
  toFirestore: toFirestoreDfmLog,
  sort: (a, b) => (b.createdAt || 0) - (a.createdAt || 0),
});

const pinStorage = createCollectionStorage({
  storageKey: 'curio.spatialPins.v1',
  collectionName: 'spatialPins',
  normalize: normalizeSpatialPin,
  toFirestore: toFirestoreSpatialPin,
  sort: (a, b) => (a.number || 0) - (b.number || 0),
});

export const dfmStore = createStore({
  logs: logStorage.loadLocal(),
  pins: pinStorage.loadLocal(),
  nozzlePresets: loadNozzlePresets(),
  snapshotPreviewUrl: null, // strictly RAM-only; never written to Firestore
  mode: 'local',
});

let booted = false;

export const dfmActions = {
  boot() {
    if (booted) return;
    booted = true;
    dfmStore.setState({
      logs: logStorage.loadLocal(),
      pins: pinStorage.loadLocal(),
      nozzlePresets: loadNozzlePresets(),
    });
    logStorage.subscribeCloud({
      onModeChange: (mode) => dfmStore.setState({ mode }),
      onItems: (logs) => dfmStore.setState({ logs }),
    });
    pinStorage.subscribeCloud({
      onItems: (pins) => dfmStore.setState({ pins }),
    });
  },

  setSnapshotPreview(dataUrl) {
    dfmStore.setState({ snapshotPreviewUrl: dataUrl || null });
  },

  addLog(input) {
    const clean = normalizeDfmLog({ ...input, id: input.id || uid('dfm'), createdAt: Date.now() });
    if (!clean) return null;
    logStorage.saveItem(clean);
    dfmStore.setState((s) => ({ logs: [clean, ...s.logs.filter((x) => x.id !== clean.id)] }));
    return clean;
  },

  deleteLog(id) {
    logStorage.deleteItem(id);
    dfmStore.setState((s) => ({ logs: s.logs.filter((x) => x.id !== id) }));
  },

  addPin({ modelName, x, y, z, note = '', dfmLogId = null }) {
    const existingForModel = dfmStore.getState().pins.filter((p) => p.modelName === modelName);
    const nextNum = existingForModel.reduce((m, p) => Math.max(m, p.number || 0), 0) + 1;
    const clean = normalizeSpatialPin({
      id: uid('pin'),
      modelName,
      number: nextNum,
      x,
      y,
      z,
      note: note || `Pin #${nextNum}`,
      dfmLogId,
      createdAt: Date.now(),
    });
    if (!clean) return null;
    pinStorage.saveItem(clean);
    dfmStore.setState((s) => ({ pins: [...s.pins, clean] }));
    return clean;
  },

  updatePin(id, patch) {
    const target = dfmStore.getState().pins.find((p) => p.id === id);
    if (!target) return null;
    const updated = normalizeSpatialPin({ ...target, ...patch, id });
    if (!updated) return null;
    pinStorage.saveItem(updated);
    dfmStore.setState((s) => ({ pins: s.pins.map((p) => (p.id === id ? updated : p)) }));
    return updated;
  },

  deletePin(id) {
    pinStorage.deleteItem(id);
    dfmStore.setState((s) => ({ pins: s.pins.filter((p) => p.id !== id) }));
  },

  saveNozzlePreset(preset) {
    const list = [...dfmStore.getState().nozzlePresets];
    const id = preset.id || uid('noz');
    const clean = {
      id,
      label: String(preset.label || 'Custom Nozzle').trim().slice(0, 48),
      nozzleMm: Number(preset.nozzleMm) || 0.6,
      layerHeightMm: Number(preset.layerHeightMm) || 0.24,
      xyHoleCompMm: Number(preset.xyHoleCompMm) || 0,
      xyContourCompMm: Number(preset.xyContourCompMm) || 0,
    };
    const idx = list.findIndex((p) => p.id === id);
    if (idx >= 0) list[idx] = clean;
    else list.push(clean);
    saveNozzlePresets(list);
    dfmStore.setState({ nozzlePresets: list });
  },

  replaceLogs(items = []) {
    const clean = logStorage.replaceAll(items);
    dfmStore.setState({ logs: clean });
    return clean;
  },

  replacePins(items = []) {
    const clean = pinStorage.replaceAll(items);
    dfmStore.setState({ pins: clean });
    return clean;
  },
};
