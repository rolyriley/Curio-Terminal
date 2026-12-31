import { createStore } from './createStore.js';
import { vaultActions, vaultStore } from './vaultStore.js';
import { hertaActions } from './hertaStore.js';
import {
  saveModelFile, saveModelBuffer, loadModelRecord, listModelRecords,
  deleteModelRecord, updateModelMeta, toModelRef,
} from '../services/modelStorage.js';
import { createCalibrationStlBuffer } from '../components/lab/hologramMaterial.js';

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
  loading: false,
  error: null,
});

let captureCallback = null;
let latestRequestSeq = 0;
const set = (p) => labStore.setState(p);
const get = () => labStore.getState();

function waitForCapture(timeoutMs = 1000) {
  return new Promise((resolve) => {
    const start = Date.now();
    const tick = () => {
      if (captureCallback) return resolve(captureCallback);
      if (Date.now() - start >= timeoutMs) return resolve(null);
      setTimeout(tick, 40);
    };
    tick();
  });
}

export const labActions = {
  setRenderMode: (renderMode) => set({ renderMode }),
  toggleAutoRotate: () => set((s) => ({ autoRotate: !s.autoRotate })),
  toggleGrid: () => set((s) => ({ gridVisible: !s.gridVisible })),
  triggerResetCamera: () => set((s) => ({ resetCameraTick: s.resetCameraTick + 1 })),
  clearMissingPrompt: () => set({ missingModelPrompt: null }),
  clearError: () => set({ error: null }),
  reportError: (msg) => {
    const text = String(msg || 'Failed to parse 3D model.');
    set({ error: text, loading: false });
    vaultActions.toast(text, 'error');
  },
  registerCapture: (fn) => { captureCallback = fn; },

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
    if (get().activeModel?.id === id) set({ activeModel: null, activeBuffer: null });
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
      await waitForCapture(1000);
    }
    if (!captureCallback) return null;
    const dataUrl = captureCallback();
    if (!dataUrl) return null;
    const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
    return {
      dataUrl,
      base64,
      metadata: {
        name: active.name,
        format: active.format,
        sizeBytes: active.sizeBytes,
        renderMode: get().renderMode,
        ...(active.meta || {}),
      },
    };
  },
};

hertaActions.registerBridges({
  capture3DModel: () => labActions.captureActiveView(),
  getActiveModelMeta: () => get().activeModel,
});
