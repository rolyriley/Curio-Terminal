import React, { useRef, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { labStore, labActions } from '../../store/labStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { hertaStore, hertaActions } from '../../store/hertaStore.js';
import { updateSettings } from '../../services/settings.js';
import { toModelRef } from '../../services/modelStorage.js';
import { ThreeViewport } from './ThreeViewport.jsx';

const formatBytes = (b) => {
  if (!b) return '0 B';
  if (b < 1024) return `${b} B`;
  if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1048576).toFixed(2)} MB`;
};

export function HologramLabView() {
  const activeModel = useStore(labStore, (s) => s.activeModel);
  const activeBuffer = useStore(labStore, (s) => s.activeBuffer);
  const loadSeq = useStore(labStore, (s) => s.loadSeq);
  const missing = useStore(labStore, (s) => s.missingModelPrompt);
  const savedModels = useStore(labStore, (s) => s.savedModels);
  const renderMode = useStore(labStore, (s) => s.renderMode);
  const autoRotate = useStore(labStore, (s) => s.autoRotate);
  const gridVisible = useStore(labStore, (s) => s.gridVisible);
  const resetTick = useStore(labStore, (s) => s.resetCameraTick);
  const loading = useStore(labStore, (s) => s.loading);
  const error = useStore(labStore, (s) => s.error);
  const curios = useStore(vaultStore, (s) => s.curios);
  const isHertaStreaming = useStore(hertaStore, (s) => s.isStreaming);

  const [dragging, setDragging] = useState(false);
  const [linkTargetId, setLinkTargetId] = useState('');
  const [sending, setSending] = useState(false);
  const fileRef = useRef(null);
  const reattachRef = useRef(null);

  const onDragOver = (e) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    setDragging(true);
  };

  const onDragLeave = (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false);
  };

  const onDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) labActions.loadFile(file);
  };

  const handleLinkCurio = () => {
    if (!activeModel || !linkTargetId) return;
    const ref = toModelRef(activeModel);
    vaultActions.attachModelToCurio(linkTargetId, ref);
    labStore.setState({ activeModel: { ...activeModel, linkedCurioId: linkTargetId } });
    vaultActions.toast(`Linked ${activeModel.name} to Curio & Knowledge Graph.`, 'success');
  };

  const handleSendToHerta = async () => {
    if (!activeModel) return vaultActions.toast('Load a .stl/.glb model first.', 'warn');
    if (hertaStore.getState().isStreaming) {
      return vaultActions.toast('The Herta is still responding — wait a moment or click Stop.', 'warn');
    }
    setSending(true);
    try {
      const capture = await labActions.captureActiveView();
      if (!capture) return vaultActions.toast('Could not capture 3D viewport.', 'error');
      const m = capture.metadata;
      const dims = m.dimensions ? `${m.dimensions.x} × ${m.dimensions.y} × ${m.dimensions.z} mm` : 'unknown';
      const metadataText = `[3D HOLOGRAM LAB TELEMETRY]\nModel: ${m.name} (${String(m.format).toUpperCase()}, ${formatBytes(m.sizeBytes)})\nBounding Box: ${dims}\nTriangles: ${m.triangles?.toLocaleString?.() ?? 'unknown'} | Vertices: ${m.vertices?.toLocaleString?.() ?? 'unknown'} | Meshes: ${m.meshes ?? 'unknown'}\nRender Mode: ${m.renderMode}`;
      updateSettings({ ui: { dockOpen: true } });
      const sendPromise = hertaActions.sendMessage(
        'Inspect this rendered 3D model view and geometry telemetry. Give me a crisp first-principles DFM, structural stiffness, printability, and stress-concentration critique.',
        { imageDataUrl: capture.dataUrl, metadataText },
      );
      sendPromise?.catch?.((err) => {
        vaultActions.toast(`Failed to send 3D view: ${err?.message || err}`, 'error');
      });
    } catch (err) {
      vaultActions.toast(`Failed to send 3D view: ${err?.message || err}`, 'error');
    } finally {
      setSending(false);
    }
  };

  const meta = activeModel?.meta;

  return (
    <div
      className="relative w-full h-full flex flex-col overflow-hidden bg-void"
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {/* Top HUD Bar */}
      <div className="shrink-0 z-10 px-2.5 py-2 border-b border-slate-400/15 bg-abyss/90 backdrop-blur-md flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center bg-void rounded-md p-0.5 border border-slate-400/15">
            {[['solid', 'Solid'], ['wireframe', 'Wireframe'], ['hologram', 'Hologram']].map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => labActions.setRenderMode(k)}
                className={`px-2.5 py-1 rounded-sm text-[11px] font-mono cursor-pointer transition-colors ${
                  renderMode === k ? 'bg-cyan-500/15 text-[#00f0ff] border border-cyan-400/50' : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => labActions.toggleAutoRotate()} className={`btn !py-1 !text-[10px] cursor-pointer ${autoRotate ? 'chip-active' : ''}`}>Orbit</button>
          <button type="button" onClick={() => labActions.toggleGrid()} className={`btn !py-1 !text-[10px] cursor-pointer ${gridVisible ? 'chip-active' : ''}`}>Grid</button>
          <button type="button" onClick={() => labActions.triggerResetCamera()} className="btn !py-1 !text-[10px] cursor-pointer">Reset</button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={() => fileRef.current?.click()} className="btn !py-1 !text-[10px] cursor-pointer">Upload .STL/.GLB</button>
          <button type="button" onClick={() => labActions.loadCalibrationSample()} className="btn !py-1 !text-[10px] cursor-pointer">Load Sample</button>
          {activeModel && curios.length > 0 && (
            <div className="flex items-center gap-1">
              <select
                value={linkTargetId}
                onChange={(e) => setLinkTargetId(e.target.value)}
                className="input-hud !w-36 !py-1 !text-[10px] font-mono"
              >
                <option value="">Link to Curio...</option>
                {curios.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
              <button type="button" disabled={!linkTargetId} onClick={handleLinkCurio} className="btn !py-1 !text-[10px] cursor-pointer">Link</button>
            </div>
          )}
          <button
            type="button"
            onClick={handleSendToHerta}
            disabled={!activeModel || sending || isHertaStreaming}
            className="btn btn-primary !py-1.5 !text-[11px] cursor-pointer"
          >
            {sending ? 'Capturing...' : 'Send View to Herta'}
          </button>
          <input ref={fileRef} type="file" accept=".stl,.glb,.gltf" className="hidden" onChange={(e) => { labActions.loadFile(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="shrink-0 z-10 mx-3 mt-2 p-2.5 rounded-md bg-rose-950/55 border border-rose-500/45 flex items-center justify-between gap-2 text-xs font-mono text-rose-200">
          <span className="min-w-0 break-words">⚠ {error}</span>
          <button type="button" onClick={() => labActions.clearError()} className="btn !py-0.5 !px-2 !text-[10px] shrink-0 cursor-pointer">✕</button>
        </div>
      )}

      {/* Missing Local Binary Banner */}
      {missing && (
        <div className="shrink-0 z-10 mx-3 mt-2 p-3 rounded-md bg-[#1a1508]/90 border border-[#f5c451]/45 flex flex-wrap items-center justify-between gap-2 text-xs hud-corners-gold">
          <div className="min-w-0">
            <span className="font-mono text-[#f5c451] font-bold">Model Not Cached Locally:</span>{' '}
            <span className="text-amber-100">Re-attach <code>{missing.modelRef.name}</code> to view the mesh linked to &ldquo;{missing.curioTitle}&rdquo;.</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => reattachRef.current?.click()} className="btn btn-gold !py-1 cursor-pointer">Re-attach File</button>
            <button type="button" onClick={() => labActions.clearMissingPrompt()} className="btn !py-1 cursor-pointer">Dismiss</button>
            <input
              ref={reattachRef}
              type="file"
              accept=".stl,.glb,.gltf"
              className="hidden"
              onChange={(e) => {
                labActions.loadFile(e.target.files?.[0], { targetId: missing.modelRef.id, linkToCurioId: missing.curioId });
                e.target.value = '';
              }}
            />
          </div>
        </div>
      )}

      {/* Viewport */}
      <div className="relative flex-1 min-h-0 hud-tech-grid">
        {activeModel && activeBuffer ? (
          <>
            <ThreeViewport
              model={activeModel}
              buffer={activeBuffer}
              loadSeq={loadSeq}
              renderMode={renderMode}
              autoRotate={autoRotate}
              gridVisible={gridVisible}
              resetCameraTick={resetTick}
            />
            <div className="absolute inset-0 pointer-events-none hud-tech-grid-overlay opacity-75" />
          </>
        ) : (
          <div className="h-full flex items-center justify-center p-6">
            <div className="glass hud-corners rounded-lg p-7 max-w-md text-center space-y-4">
              <div className="w-12 h-12 mx-auto rounded-md bg-cyan-500/10 border border-cyan-400/45 flex items-center justify-center text-xl">
                🧊
              </div>
              <div className="space-y-1">
                <span className="hud-label text-cyan-300">Holographic Engineering Lab</span>
                <h2 className="text-base font-bold text-white tracking-wide">Drop CAD Mesh (.STL / .GLB / .GLTF)</h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Fusion 360 exports load strictly in your browser (IndexedDB). Switch between Solid, Wireframe, and Fresnel Hologram shaders, inspect dimensions in mm, and send snapshots to Herta for DFM critique.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                <button type="button" onClick={() => fileRef.current?.click()} className="btn btn-primary cursor-pointer">Choose CAD File</button>
                <button type="button" onClick={() => labActions.loadCalibrationSample()} className="btn cursor-pointer">Load Calibration Bracket</button>
              </div>
            </div>
          </div>
        )}

        {/* Geometry Telemetry HUD Chip */}
        {activeModel && (
          <div className="absolute bottom-3 left-3 glass-strong hud-corners rounded-md px-3 py-2.5 text-[11px] font-mono tabular-nums space-y-1.5 min-w-60 pointer-events-none">
            <div className="flex items-center justify-between gap-2 border-b border-slate-400/15 pb-1">
              <span className="text-[#00f0ff] font-semibold truncate max-w-44">{activeModel.name}</span>
              <span className="px-1.5 py-0.5 rounded-sm bg-cyan-500/12 border border-cyan-400/35 text-cyan-200 text-[9px] uppercase tracking-wider">
                {renderMode}
              </span>
            </div>
            {meta?.dimensions ? (
              <>
                <div className="text-slate-100 font-semibold tracking-tight">
                  {meta.dimensions.x} × {meta.dimensions.y} × {meta.dimensions.z} <span className="text-slate-500 font-normal">mm</span>
                </div>
                <div className="flex items-center justify-between gap-3 text-[10px] text-slate-400">
                  <span>{meta.triangles.toLocaleString()} tris</span>
                  <span>{meta.vertices.toLocaleString()} verts</span>
                  <span className="text-slate-500">{formatBytes(activeModel.sizeBytes)}</span>
                </div>
              </>
            ) : (
              <div className="text-[10px] text-slate-400">{loading ? 'Parsing geometry...' : 'Computing bounding box...'}</div>
            )}
          </div>
        )}

        {/* Drag Overlay */}
        {dragging && (
          <div className="absolute inset-0 bg-[#06070b]/82 backdrop-blur-sm border border-dashed border-[#00f0ff]/80 flex items-center justify-center z-20 pointer-events-none">
            <div className="text-center space-y-1">
              <div className="text-xl font-bold font-mono tracking-widest text-[#00f0ff] text-glow-cyan">DROP CAD FILE</div>
              <div className="text-[11px] font-mono text-slate-300">.STL • .GLB • .GLTF</div>
            </div>
          </div>
        )}
      </div>

      {/* Saved Local Models Strip */}
      {savedModels.length > 0 && (
        <div className="shrink-0 px-3 py-1.5 border-t border-slate-400/15 bg-abyss/90 flex items-center gap-2 overflow-x-auto">
          <span className="hud-label shrink-0">Local Cache</span>
          {savedModels.map((m) => (
            <div
              key={m.id}
              className={`flex items-center gap-1.5 px-2 py-0.5 rounded-sm border text-[10px] font-mono shrink-0 ${
                activeModel?.id === m.id ? 'chip-active' : 'bg-void border-slate-400/15 text-slate-300'
              }`}
            >
              <button type="button" onClick={() => labActions.loadSavedById(m.id)} className="hover:text-white truncate max-w-40 cursor-pointer">
                {m.name}
              </button>
              <button type="button" onClick={() => labActions.deleteSavedModel(m.id)} className="text-slate-500 hover:text-rose-400 cursor-pointer">✕</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
