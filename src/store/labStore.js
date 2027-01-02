import { createStore } from './createStore.js';
import { vaultActions, vaultStore } from './vaultStore.js';
import { hertaActions } from './hertaStore.js';
import {
  saveModelFile, saveModelBuffer, loadModelRecord, listModelRecords,
  deleteModelRecord, updateModelMeta, toModelRef,
} from '../services/modelStorage.js';
import { createCalibrationStlBuffer } from '../components/lab/hologramMaterial.js';
import { DEFAULT_BUILD_VOLUME, checkBuildEnvelope } from '../lib/labGeometry.js';

const clampEnv = (v) => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return 256;
  return Math.max(10, Math.min(2000, n));
};

export const labStore = createStore({
  activeModel: null,
  activeBuffer: null,
  loadSeq: 0,
  missingModelPrompt: null,
  savedModels: [],
  renderMode: 'hologram',
  autoRotate: true,
  gridVisible: true,
  resetCameraTick: 0,
  // Engineering tools
  clipEnabled: false,
  clipAxis: 'y',
  clipPercent: 50,
  envelopeVisible: false,
  buildEnvelope: { ...DEFAULT_BUILD_VOLUME },
  measureMode: false,
  showOpenEdges: false,
  pinMode: false,
  measurePoints: [],
  measureResult: null,
  measureClearTick: 0,
  clipCoordMm: 0,
  loading: false,
  error: null,
  // Revision diff overlay (Rev 1 vs Rev 2 — kept strictly in memory)
  compareModel: null,
  compareBuffer: null,
  compareLoadSeq: 0,
  rev1Visible: true,
  rev2Visible: true,
  rev1Opacity: 0.35,
  rev2Opacity: 0.92,
});

let captureCallback = null;
let triViewCaptureCallback = null;
let latestRequestSeq = 0;
let compareRequestSeq = 0;
const set = (p) => labStore.setState(p);
const get = () => labStore.getState();

function waitForCallback(getter, timeoutMs = 1000) {
  return new Promise((resolve) => {
    const start = Date.now();
    const tick = () => {
      const cb = getter();
      if (cb) return resolve(cb);
      if (Date.now() - start >= timeoutMs) return resolve(null);
      setTimeout(tick, 40);
    };
    tick();
  });
}

function buildCaptureMetadata(active) {
  const s = get();
  const envelopeCheck = active?.meta?.dimensions
    ? checkBuildEnvelope(active.meta.dimensions, s.buildEnvelope)
    : null;
  return {
    name: active.name,
    format: active.format,
    sizeBytes: active.sizeBytes,
    renderMode: s.renderMode,
    ...(active.meta || {}),
    clipPlane: s.clipEnabled ? { axis: s.clipAxis, percent: s.clipPercent, coordMm: s.clipCoordMm } : null,
    buildEnvelope: s.envelopeVisible ? { ...s.buildEnvelope, fits: envelopeCheck?.fits ?? true, exceededAxes: envelopeCheck?.exceededAxes || [] } : null,
    measurement: s.measureResult ? { ...s.measureResult } : null,
  };
}

export const labActions = {
  setRenderMode: (renderMode) => set({ renderMode }),
  toggleAutoRotate: () => set((s) => ({ autoRotate: !s.autoRotate })),
  toggleGrid: () => set((s) => ({ gridVisible: !s.gridVisible })),
  triggerResetCamera: () => set((s) => ({ resetCameraTick: s.resetCameraTick + 1 })),
  toggleClip: () => set((s) => ({ clipEnabled: !s.clipEnabled })),
  setClipAxis: (axis) => set({ clipAxis: axis === 'x' || axis === 'z' ? axis : 'y' }),
  setClipPercent: (percent) => set({ clipPercent: Math.max(0, Math.min(100, Number(percent) || 0)) }),
  setClipCoordMm: (coordMm) => set({ clipCoordMm: Number.isFinite(Number(coordMm)) ? Number(coordMm) : 0 }),
  toggleEnvelope: () => set((s) => ({ envelopeVisible: !s.envelopeVisible })),
  setBuildEnvelope: (patch) => set((s) => ({
    buildEnvelope: {
      x: patch?.x !== undefined ? clampEnv(patch.x) : s.buildEnvelope.x,
      y: patch?.y !== undefined ? clampEnv(patch.y) : s.buildEnvelope.y,
      z: patch?.z !== undefined ? clampEnv(patch.z) : s.buildEnvelope.z,
    },
  })),
  resetBuildEnvelope: () => set({ buildEnvelope: { ...DEFAULT_BUILD_VOLUME } }),
  toggleMeasureMode: () => set((s) => ({ measureMode: !s.measureMode, pinMode: !s.measureMode ? false : s.pinMode })),
  toggleOpenEdges: () => set((s) => ({ showOpenEdges: !s.showOpenEdges })),
  togglePinMode: () => set((s) => ({ pinMode: !s.pinMode, measureMode: !s.pinMode ? false : s.measureMode })),
  setMeasureState: (measurePoints, measureResult) => set({
    measurePoints: Array.isArray(measurePoints) ? measurePoints : [],
    measureResult: measureResult || null,
  }),
  clearMeasurement: () => set((s) => ({
    measurePoints: [],
    measureResult: null,
    measureClearTick: s.measureClearTick + 1,
  })),
  toggleRev1Visible: () => set((s) => ({ rev1Visible: !s.rev1Visible })),
  toggleRev2Visible: () => set((s) => ({ rev2Visible: !s.rev2Visible })),
  setRev1Opacity: (v) => set({ rev1Opacity: Math.max(0.1, Math.min(1, Number(v) || 0.35)) }),
  setRev2Opacity: (v) => set({ rev2Opacity: Math.max(0.1, Math.min(1, Number(v) || 0.92)) }),
  clearCompare: () => set({
    compareModel: null,
    compareBuffer: null,
    rev1Visible: true,
    rev2Visible: true,
  }),
  async loadCompareFile(file) {
    if (!file) return null;
    const req = ++compareRequestSeq;
    const name = String(file.name || 'rev2.stl');
    const ext = name.split('.').pop()?.toLowerCase() || '';
    if (!['stl', 'glb', 'gltf'].includes(ext)) {
      vaultActions.toast('Compare Rev supports .stl, .glb, or .gltf files.', 'error');
      return null;
    }
    try {
      const buffer = await file.arrayBuffer();
      if (req !== compareRequestSeq) return null;
      set({
        compareModel: { name, format: ext, sizeBytes: file.size || buffer.byteLength },
        compareBuffer: buffer,
        compareLoadSeq: req,
        rev1Visible: true,
        rev2Visible: true,
      });
      vaultActions.toast(`Loaded Rev 2 overlay: ${name} (local memory only).`, 'success');
      return { name, format: ext };
    } catch (err) {
      if (req !== compareRequestSeq) return null;
      vaultActions.toast(err?.message || 'Failed to read compare model.', 'error');
      return null;
    }
  },
  clearMissingPrompt: () => set({ missingModelPrompt: null }),
  clearError: () => set({ error: null }),
  reportError: (msg) => {
    const text = String(msg || 'Failed to parse 3D model.');
    set({ error: text, loading: false });
    vaultActions.toast(text, 'error');
  },
  registerCapture: (fn) => { captureCallback = fn; },
  registerTriViewCapture: (fn) => { triViewCaptureCallback = fn; },

  async refreshSavedModels() {
    try {
      const savedModels = await listModelRecords();
      set({ savedModels });
    } catch (err) {
      console.warn('Could not list IndexedDB models:', err);
    }
  },

  async loadFile(file, { targetId = null, linkToCurioId = null } = {}) {
    if (!file) return null;
    const req = ++latestRequestSeq;
    set({ loading: true, error: null });
    try {
      const rec = await saveModelFile(file, targetId);
      if (req !== latestRequestSeq) return null;
      set({
        activeModel: { ...toModelRef(rec), linkedCurioId: linkToCurioId || null },
        activeBuffer: rec.buffer,
        loadSeq: req,
        missingModelPrompt: null,
        measurePoints: [],
        measureResult: null,
        loading: false,
      });
      await labActions.refreshSavedModels();
      if (linkToCurioId) vaultActions.attachModelToCurio(linkToCurioId, toModelRef(rec));
      vaultActions.toast(`Loaded ${rec.name} (${rec.format.toUpperCase()}).`, 'success');
      return rec;
    } catch (err) {
      if (req !== latestRequestSeq) return null;
      set({ loading: false, error: err?.message || 'Failed to load model.' });
      vaultActions.toast(err?.message || 'Failed to load model.', 'error');
      return null;
    }
  },

  async loadSavedById(id, linkedCurioId = null) {
    const req = ++latestRequestSeq;
    set({ loading: true, error: null });
    try {
      const rec = await loadModelRecord(id);
      if (req !== latestRequestSeq) return null;
      if (!rec) {
        set({ loading: false });
        return null;
      }
      set({
        activeModel: { ...toModelRef(rec), linkedCurioId },
        activeBuffer: rec.buffer,
        loadSeq: req,
        missingModelPrompt: null,
        measurePoints: [],
        measureResult: null,
        loading: false,
      });
      return rec;
    } catch (err) {
      if (req !== latestRequestSeq) return null;
      set({ loading: false, error: err?.message || 'Failed to read local model.' });
      return null;
    }
  },

  async loadCalibrationSample() {
    const req = ++latestRequestSeq;
    set({ loading: true, error: null });
    try {
      const buffer = createCalibrationStlBuffer();
      const rec = await saveModelBuffer({
        id: 'mdl_calibration_bracket',
        name: 'herta-calibration-bracket.stl',
        format: 'stl',
        buffer,
      });
      if (req !== latestRequestSeq) return;
      set({
        activeModel: { ...toModelRef(rec), linkedCurioId: null },
        activeBuffer: rec.buffer,
        loadSeq: req,
        missingModelPrompt: null,
        measurePoints: [],
        measureResult: null,
        loading: false,
      });
      await labActions.refreshSavedModels();
      vaultActions.toast('Calibration bracket loaded (40×22×24 mm STL).', 'info');
    } catch (err) {
      if (req !== latestRequestSeq) return;
      set({ loading: false, error: err?.message || 'Sample generation failed.' });
    }
  },

  async reportComputedMeta(modelId, meta) {
    const cur = get().activeModel;
    if (!cur || cur.id !== modelId) return;
    set({ activeModel: { ...cur, meta } });
    try {
      const ref = await updateModelMeta(modelId, meta);
      if (ref && cur.linkedCurioId) {
        const owner = vaultStore.getState().curios.find((c) => c.id === cur.linkedCurioId);
        if (owner?.modelRef?.id === modelId) vaultActions.attachModelToCurio(owner.id, ref);
      }
      await labActions.refreshSavedModels();
    } catch {
      /* metadata caching is best-effort */
    }
  },

  async deleteSavedModel(id) {
    await deleteModelRecord(id);
    if (get().activeModel?.id === id) set({ activeModel: null, activeBuffer: null, measurePoints: [], measureResult: null });
    await labActions.refreshSavedModels();
    vaultActions.toast('Removed local 3D model cache.', 'info');
  },

  async openModelForCurio(curio) {
    vaultActions.setCenterTab('lab');
    if (!curio?.modelRef?.id) return;
    const rec = await labActions.loadSavedById(curio.modelRef.id, curio.id);
    if (!rec) {
      set({
        missingModelPrompt: {
          modelRef: curio.modelRef,
          curioId: curio.id,
          curioTitle: curio.title,
        },
      });
      vaultActions.toast(`"${curio.modelRef.name}" is not cached on this device — re-attach to view.`, 'warn');
    }
  },

  async captureActiveView() {
    const active = get().activeModel;
    if (!active) return null;
    if (!captureCallback) {
      vaultActions.setCenterTab('lab');
      await waitForCallback(() => captureCallback, 1000);
    }
    if (!captureCallback) return null;
    const dataUrl = captureCallback();
    if (!dataUrl) return null;
    const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
    return {
      dataUrl,
      base64,
      metadata: buildCaptureMetadata(active),
    };
  },

  async captureTriView() {
    const active = get().activeModel;
    if (!active) return null;
    if (!triViewCaptureCallback) {
      vaultActions.setCenterTab('lab');
      await waitForCallback(() => triViewCaptureCallback, 1000);
    }
    if (!triViewCaptureCallback) return null;
    const dataUrl = triViewCaptureCallback();
    if (!dataUrl) return null;
    const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
    return {
      dataUrl,
      base64,
      metadata: buildCaptureMetadata(active),
    };
  },
};

hertaActions.registerBridges({
  capture3DModel: () => labActions.captureActiveView(),
  getActiveModelMeta: () => get().activeModel,
});
