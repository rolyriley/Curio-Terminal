import React, { useMemo, useRef, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { labStore, labActions } from '../../store/labStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { hertaStore, hertaActions } from '../../store/hertaStore.js';
import { replayStore } from '../../store/replayStore.js';
import { dfmStore, dfmActions } from '../../store/dfmStore.js';
import { updateSettings } from '../../services/settings.js';
import { toModelRef } from '../../services/modelStorage.js';
import { checkBuildEnvelope } from '../../lib/labGeometry.js';
import { ThreeViewport } from './ThreeViewport.jsx';
import { TelemetryReplayBar } from '../telemetry/TelemetryReplayBar.jsx';
import { DfmSuiteDrawer } from './DfmSuiteDrawer.jsx';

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
  const compareModel = useStore(labStore, (s) => s.compareModel);
  const compareBuffer = useStore(labStore, (s) => s.compareBuffer);
  const compareLoadSeq = useStore(labStore, (s) => s.compareLoadSeq);
  const rev1Visible = useStore(labStore, (s) => s.rev1Visible);
  const rev2Visible = useStore(labStore, (s) => s.rev2Visible);
  const rev1Opacity = useStore(labStore, (s) => s.rev1Opacity);
  const rev2Opacity = useStore(labStore, (s) => s.rev2Opacity);
  const replay = useStore(replayStore);
  const missing = useStore(labStore, (s) => s.missingModelPrompt);
  const savedModels = useStore(labStore, (s) => s.savedModels);
  const renderMode = useStore(labStore, (s) => s.renderMode);
  const autoRotate = useStore(labStore, (s) => s.autoRotate);
  const gridVisible = useStore(labStore, (s) => s.gridVisible);
  const resetTick = useStore(labStore, (s) => s.resetCameraTick);
  const clipEnabled = useStore(labStore, (s) => s.clipEnabled);
  const clipAxis = useStore(labStore, (s) => s.clipAxis);
  const clipPercent = useStore(labStore, (s) => s.clipPercent);
  const clipCoordMm = useStore(labStore, (s) => s.clipCoordMm);
  const envelopeVisible = useStore(labStore, (s) => s.envelopeVisible);
  const buildEnvelope = useStore(labStore, (s) => s.buildEnvelope);
  const measureMode = useStore(labStore, (s) => s.measureMode);
  const showOpenEdges = useStore(labStore, (s) => s.showOpenEdges);
  const pinMode = useStore(labStore, (s) => s.pinMode);
  const measurePoints = useStore(labStore, (s) => s.measurePoints);
  const measureResult = useStore(labStore, (s) => s.measureResult);
  const measureClearTick = useStore(labStore, (s) => s.measureClearTick);
  const loading = useStore(labStore, (s) => s.loading);
  const error = useStore(labStore, (s) => s.error);
  const curios = useStore(vaultStore, (s) => s.curios);
  const allPins = useStore(dfmStore, (s) => s.pins);
  const isHertaStreaming = useStore(hertaStore, (s) => s.isStreaming);

  const [dragging, setDragging] = useState(false);
  const [linkTargetId, setLinkTargetId] = useState('');
  const [sending, setSending] = useState(false);
  const [sendingTri, setSendingTri] = useState(false);
  const [dfmOpen, setDfmOpen] = useState(false);
  const fileRef = useRef(null);
  const compareFileRef = useRef(null);
  const reattachRef = useRef(null);

  const modelPins = useMemo(
    () => (activeModel?.name ? allPins.filter((p) => p.modelName === activeModel.name) : []),
    [allPins, activeModel?.name],
  );

  const activeReplayJoints = replay.active ? (replay.frames[replay.index]?.joints || null) : null;
  const meta = activeModel?.meta;
  const envelopeCheck = useMemo(
    () => (meta?.dimensions ? checkBuildEnvelope(meta.dimensions, buildEnvelope) : { fits: true, exceededAxes: [], overflow: { x: 0, y: 0, z: 0 } }),
    [meta?.dimensions, buildEnvelope],
  );
  const envelopeExceeds = Boolean(meta?.dimensions && !envelopeCheck.fits);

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

  const formatMetadataBlock = (m, label = '3D HOLOGRAM LAB TELEMETRY') => {
    const dims = m.dimensions ? `${m.dimensions.x} × ${m.dimensions.y} × ${m.dimensions.z} mm` : 'unknown';
    const lines = [
      `[${label}]`,
      `Model: ${m.name} (${String(m.format).toUpperCase()}, ${formatBytes(m.sizeBytes)})`,
      `Bounding Box: ${dims}`,
      `Triangles: ${m.triangles?.toLocaleString?.() ?? 'unknown'} | Vertices: ${m.vertices?.toLocaleString?.() ?? 'unknown'} | Meshes: ${m.meshes ?? 'unknown'}`,
      `Render Mode: ${m.renderMode}`,
    ];
    if (m.clipPlane) {
      lines.push(`Cross-Section Clip: ${m.clipPlane.axis.toUpperCase()} axis @ ${m.clipPlane.coordMm} mm (${m.clipPlane.percent}%)`);
    }
    if (m.buildEnvelope) {
      lines.push(`Build Envelope: ${m.buildEnvelope.x}×${m.buildEnvelope.y}×${m.buildEnvelope.z} mm (${m.buildEnvelope.fits ? 'FITS' : `EXCEEDS ${m.buildEnvelope.exceededAxes.join('/')}`})`);
    }
    if (m.measurement) {
      lines.push(`2-Point Ruler: ${m.measurement.distanceMm} mm (ΔX ${m.measurement.dx}, ΔY ${m.measurement.dy}, ΔZ ${m.measurement.dz})`);
    }
    return lines.join('\n');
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
      const metadataText = formatMetadataBlock(capture.metadata);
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

  const handleTriViewToHerta = async () => {
    if (!activeModel) return vaultActions.toast('Load a .stl/.glb model first.', 'warn');
    if (hertaStore.getState().isStreaming) {
      return vaultActions.toast('The Herta is still responding — wait a moment or click Stop.', 'warn');
    }
    setSendingTri(true);
    try {
      const capture = await labActions.captureTriView();
      if (!capture) return vaultActions.toast('Could not capture tri-view composite.', 'error');
      const metadataText = formatMetadataBlock(capture.metadata, '3D HOLOGRAM LAB TRI-VIEW (ISO / TOP / SIDE)');
      updateSettings({ ui: { dockOpen: true } });
      const sendPromise = hertaActions.sendMessage(
        'Inspect this orthogonal tri-view composite (Isometric, Top, Side) plus geometry metadata. Evaluate print orientation, overhangs, wall proportions, symmetry, and DFM risks from first principles.',
        { imageDataUrl: capture.dataUrl, metadataText },
      );
      sendPromise?.catch?.((err) => {
        vaultActions.toast(`Failed to send tri-view: ${err?.message || err}`, 'error');
      });
    } catch (err) {
      vaultActions.toast(`Failed to send tri-view: ${err?.message || err}`, 'error');
    } finally {
      setSendingTri(false);
    }
  };

  const handleSnapshot = async () => {
    if (!activeModel) return vaultActions.toast('Load a .stl/.glb model first.', 'warn');
    const capture = await labActions.captureActiveView();
    if (!capture) return vaultActions.toast('Could not capture viewport snapshot.', 'error');
    dfmActions.setSnapshotPreview(capture.dataUrl);
    hertaActions.stageAttachments([{
      id: `snap_${Date.now()}`,
      name: `${activeModel.name}-snapshot.png`,
      mimeType: 'image/png',
      dataUrl: capture.dataUrl,
      base64: capture.base64,
    }]);
    vaultActions.toast('Snapshot saved to Herta strip & DFM preview (RAM-only).', 'success');
  };

  const showToolsBar = clipEnabled || envelopeVisible || measureMode || pinMode || measureResult || Boolean(compareModel);

  return (
    <div
      className="relative w-full h-full flex flex-col overflow-hidden bg-void"
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {/* Top HUD Bar */}
      <div className="shrink-0 z-10 p-2.5 border-b border-violet-500/20 bg-abyss/80 backdrop-blur-md flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center bg-void rounded-lg p-0.5 border border-slate-800">
            {[['solid', 'Solid'], ['clay', 'Clay'], ['wireframe', 'Wire'], ['hologram', 'Holo']].map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => labActions.setRenderMode(k)}
                className={`px-2 py-1 rounded-md text-[11px] font-mono cursor-pointer transition-colors ${
                  renderMode === k ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50' : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => labActions.toggleAutoRotate()} className={`btn !py-1 !text-[10px] cursor-pointer ${autoRotate ? 'chip-active' : ''}`}>Orbit</button>
          <button type="button" onClick={() => labActions.toggleGrid()} className={`btn !py-1 !text-[10px] cursor-pointer ${gridVisible ? 'chip-active' : ''}`}>Grid</button>
          <button type="button" onClick={() => labActions.toggleClip()} className={`btn !py-1 !text-[10px] cursor-pointer ${clipEnabled ? 'chip-active' : ''}`}>Clip</button>
          <button type="button" onClick={() => labActions.toggleEnvelope()} className={`btn !py-1 !text-[10px] cursor-pointer ${envelopeVisible ? (envelopeExceeds ? 'btn-danger' : 'chip-active') : ''}`}>
            Bed{envelopeVisible && envelopeExceeds ? ' !' : ''}
          </button>
          <button type="button" onClick={() => labActions.toggleMeasureMode()} className={`btn !py-1 !text-[10px] cursor-pointer ${measureMode ? '!border-amber-400/65 !bg-amber-500/15 !text-amber-200' : ''}`}>Caliper</button>
          <button
            type="button"
            onClick={() => labActions.toggleOpenEdges()}
            title="Highlight open / non-manifold STL edges in magenta"
            className={`btn !py-1 !text-[10px] cursor-pointer ${showOpenEdges ? '!border-fuchsia-400 !bg-fuchsia-500/20 !text-fuchsia-200' : ''}`}
          >
            Holes{meta?.openEdgeCount > 0 ? ` (${meta.openEdgeCount})` : ''}
          </button>
          <button
            type="button"
            onClick={() => labActions.togglePinMode()}
            title="Click mesh to drop numbered spatial pin annotation"
            className={`btn !py-1 !text-[10px] cursor-pointer ${pinMode ? '!border-fuchsia-400 !bg-fuchsia-500/20 !text-fuchsia-100' : ''}`}
          >
            Pin{modelPins.length > 0 ? ` (${modelPins.length})` : ''}
          </button>
          <button type="button" onClick={() => labActions.triggerResetCamera()} className="btn !py-1 !text-[10px] cursor-pointer">Reset</button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={() => fileRef.current?.click()} className="btn !py-1 !text-[10px] cursor-pointer">Upload .STL/.GLB</button>
          <button
            type="button"
            onClick={() => compareFileRef.current?.click()}
            className={`btn !py-1 !text-[10px] cursor-pointer ${compareModel ? '!border-rose-400/60 !text-rose-200 !bg-rose-500/15' : ''}`}
          >
            {compareModel ? 'Replace Rev 2' : 'Compare Rev'}
          </button>
          <button type="button" onClick={() => labActions.loadCalibrationSample()} className="btn !py-1 !text-[10px] cursor-pointer">Load Sample</button>
          <button
            type="button"
            onClick={() => setDfmOpen((v) => !v)}
            className={`btn !py-1 !text-[10px] cursor-pointer ${dfmOpen ? 'chip-active' : '!border-violet-500/40 !text-violet-200'}`}
          >
            📋 DFM Suite
          </button>
          <button
            type="button"
            onClick={handleSnapshot}
            disabled={!activeModel}
            className="btn !py-1 !text-[10px] !border-emerald-500/40 !text-emerald-200 cursor-pointer"
          >
            📸 Snapshot
          </button>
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
            onClick={handleTriViewToHerta}
            disabled={!activeModel || sendingTri || sending || isHertaStreaming}
            className="btn !py-1.5 !text-[11px] !border-cyan-400/45 !text-cyan-200 bg-cyan-500/10 hover:bg-cyan-500/20 cursor-pointer"
          >
            {sendingTri ? 'Capturing...' : 'Tri-View to Herta'}
          </button>
          <button
            type="button"
            onClick={handleSendToHerta}
            disabled={!activeModel || sending || sendingTri || isHertaStreaming}
            className="btn btn-primary !py-1.5 !text-[11px] glow-cyan cursor-pointer"
          >
            {sending ? 'Capturing...' : 'Send View to Herta'}
          </button>
          <input ref={fileRef} type="file" accept=".stl,.glb,.gltf" className="hidden" onChange={(e) => { labActions.loadFile(e.target.files?.[0]); e.target.value = ''; }} />
          <input ref={compareFileRef} type="file" accept=".stl,.glb,.gltf" className="hidden" onChange={(e) => { labActions.loadCompareFile(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      </div>

      {/* Engineering Tools Secondary Bar */}
      {showToolsBar && (
        <div className="shrink-0 z-10 px-3 py-2 border-b border-slate-800/80 bg-void/90 flex flex-wrap items-center gap-3 text-[10px] font-mono">
          {compareModel && (
            <div className="flex flex-wrap items-center gap-2 pr-3 border-r border-slate-800">
              <span className="text-rose-300 font-bold uppercase">Diff</span>
              <button type="button" onClick={() => labActions.toggleRev1Visible()} className={`px-1.5 py-0.5 rounded border cursor-pointer ${rev1Visible ? 'bg-rose-500/20 border-rose-400/60 text-rose-200' : 'bg-abyss border-slate-800 text-slate-500'}`}>
                Rev 1 (wire)
              </button>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={rev1Opacity}
                onChange={(e) => labActions.setRev1Opacity(e.target.value)}
                aria-label="Rev 1 opacity"
                className="w-16 accent-rose-400 cursor-pointer"
              />
              <button type="button" onClick={() => labActions.toggleRev2Visible()} className={`px-1.5 py-0.5 rounded border cursor-pointer ${rev2Visible ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200' : 'bg-abyss border-slate-800 text-slate-500'}`}>
                Rev 2 ({compareModel.name.slice(0, 14)})
              </button>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={rev2Opacity}
                onChange={(e) => labActions.setRev2Opacity(e.target.value)}
                aria-label="Rev 2 opacity"
                className="w-16 accent-cyan-400 cursor-pointer"
              />
              <button type="button" onClick={() => labActions.clearCompare()} className="btn !px-1.5 !py-0.5 !text-[10px] cursor-pointer">
                Clear Diff
              </button>
            </div>
          )}
          {clipEnabled && (
            <div className="flex flex-wrap items-center gap-1.5 pr-3 border-r border-slate-800">
              <span className="text-cyan-300 font-bold uppercase">Section</span>
              {['x', 'y', 'z'].map((ax) => (
                <button
                  key={ax}
                  type="button"
                  onClick={() => labActions.setClipAxis(ax)}
                  className={`px-2 py-0.5 rounded border uppercase cursor-pointer ${clipAxis === ax ? 'chip-active' : 'bg-abyss border-slate-800 text-slate-400'}`}
                >
                  {ax}
                </button>
              ))}
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={clipPercent}
                onChange={(e) => labActions.setClipPercent(Number(e.target.value))}
                className="w-28 accent-cyan-400 cursor-pointer"
                aria-label="Cross-section clip position"
              />
              <span className="text-slate-300 min-w-14">{clipCoordMm.toFixed(1)} mm</span>
            </div>
          )}

          {envelopeVisible && (
            <div className="flex flex-wrap items-center gap-1.5 pr-3 border-r border-slate-800">
              <span className="text-violet-300 font-bold uppercase">Bed (mm)</span>
              {['x', 'y', 'z'].map((ax) => (
                <label key={ax} className="flex items-center gap-1 text-slate-400 uppercase">
                  <span>{ax}</span>
                  <input
                    type="number"
                    min={10}
                    max={2000}
                    value={buildEnvelope[ax]}
                    onChange={(e) => labActions.setBuildEnvelope({ [ax]: e.target.value })}
                    className="input-hud !w-14 !px-1.5 !py-0.5 !text-[10px] font-mono !rounded-md"
                  />
                </label>
              ))}
              <button
                type="button"
                onClick={() => labActions.resetBuildEnvelope()}
                className="btn !px-1.5 !py-0.5 !text-[10px] cursor-pointer"
                title="Reset to 256×256×256 mm"
              >
                256³
              </button>
              {envelopeExceeds && (
                <span className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-500/50 text-rose-200 font-bold">
                  ⚠ EXCEEDS BED ({envelopeCheck.exceededAxes.join('/')})
                </span>
              )}
            </div>
          )}

          {(measureMode || measureResult) && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-amber-300 font-bold uppercase">Caliper</span>
              {measureResult ? (
                <span className="text-white">
                  <strong className="text-amber-300">{measureResult.distanceMm} mm</strong>{' '}
                  <span className="text-slate-400">(ΔX {measureResult.dx}, ΔY {measureResult.dy}, ΔZ {measureResult.dz})</span>
                </span>
              ) : (
                <span className="text-slate-300">
                  {measurePoints.length === 0 ? 'Click point 1 on mesh' : 'Click point 2 on mesh'}
                </span>
              )}
              {(measurePoints.length > 0 || measureResult) && (
                <button
                  type="button"
                  onClick={() => labActions.clearMeasurement()}
                  className="btn !px-1.5 !py-0.5 !text-[10px] cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          )}

          {pinMode && (
            <div className="flex items-center gap-2 text-fuchsia-200">
              <span className="font-bold uppercase">Pin Mode</span>
              <span className="text-slate-300">Click anywhere on mesh to drop numbered note pin</span>
            </div>
          )}
        </div>
      )}

      {/* Error Banner */}
      {error && (
        <div className="shrink-0 z-10 mx-3 mt-2 p-2.5 rounded-xl bg-rose-950/55 border border-rose-500/50 flex items-center justify-between gap-2 text-xs font-mono text-rose-200">
          <span className="min-w-0 break-words">⚠ {error}</span>
          <button type="button" onClick={() => labActions.clearError()} className="btn !py-0.5 !px-2 !text-[10px] shrink-0 cursor-pointer">✕</button>
        </div>
      )}

      {/* Missing Local Binary Banner */}
      {missing && (
        <div className="shrink-0 z-10 mx-3 mt-2 p-3 rounded-xl bg-amber-950/50 border border-amber-500/50 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="min-w-0">
            <span className="font-mono text-amber-300 font-bold">Model Not Cached Locally:</span>{' '}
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
      <div className="relative flex-1 min-h-0">
        {(activeModel && activeBuffer) || replay.active ? (
          <ThreeViewport
            model={activeModel}
            buffer={activeBuffer}
            loadSeq={loadSeq}
            compareModel={compareModel}
            compareBuffer={compareBuffer}
            compareLoadSeq={compareLoadSeq}
            rev1Visible={rev1Visible}
            rev2Visible={rev2Visible}
            rev1Opacity={rev1Opacity}
            rev2Opacity={rev2Opacity}
            replayJoints={activeReplayJoints}
            renderMode={renderMode}
            autoRotate={autoRotate}
            gridVisible={gridVisible}
            resetCameraTick={resetTick}
            clipEnabled={clipEnabled}
            clipAxis={clipAxis}
            clipPercent={clipPercent}
            envelopeVisible={envelopeVisible}
            buildEnvelope={buildEnvelope}
            envelopeExceeds={envelopeExceeds}
            measureMode={measureMode}
            showOpenEdges={showOpenEdges}
            pinMode={pinMode}
            pins={modelPins}
            onDropPin={(coords) => {
              if (!activeModel?.name) return;
              const added = dfmActions.addPin({ modelName: activeModel.name, ...coords });
              if (added) {
                setDfmOpen(true);
                vaultActions.toast(`Dropped Pin #${added.number} at [${added.x}, ${added.y}, ${added.z}] mm`, 'success');
              }
            }}
            measureClearTick={measureClearTick}
          />
        ) : (
          <div className="h-full flex items-center justify-center p-6">
            <div className="glass hud-corners rounded-2xl p-8 max-w-md text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-cyan-500/15 border border-cyan-400/50 flex items-center justify-center text-2xl glow-cyan">
                🧊
              </div>
              <div className="space-y-1">
                <span className="hud-label text-cyan-300">Holographic Engineering Lab</span>
                <h2 className="text-lg font-extrabold text-white">Drop CAD Mesh (.STL / .GLB / .GLTF)</h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Fusion 360 exports load strictly in your browser (IndexedDB). Inspect cross-sections, open edges, clay shader, spatial pins, build-plate fit, caliper measurements, and DFM print logs.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                <button type="button" onClick={() => fileRef.current?.click()} className="btn btn-primary cursor-pointer">Choose CAD File</button>
                <button type="button" onClick={() => labActions.loadCalibrationSample()} className="btn cursor-pointer">Load Calibration Bracket</button>
              </div>
            </div>
          </div>
        )}

        {/* Geometry Telemetry HUD */}
        {activeModel && (
          <div className="absolute bottom-3 left-3 glass-strong hud-corners rounded-xl p-3 text-[11px] font-mono space-y-1 min-w-56 pointer-events-none">
            <div className="flex items-center justify-between gap-2">
              <span className="text-cyan-300 font-bold truncate max-w-44">{activeModel.name}</span>
              <span className="px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200 text-[9px] uppercase">{renderMode}</span>
            </div>
            {meta?.dimensions ? (
              <>
                <div className="text-white">
                  {meta.dimensions.x} × {meta.dimensions.y} × {meta.dimensions.z} <span className="text-slate-400">mm</span>
                </div>
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>{meta.triangles.toLocaleString()} tris</span>
                  <span>{meta.vertices.toLocaleString()} verts</span>
                  <span>{formatBytes(activeModel.sizeBytes)}</span>
                </div>
                {typeof meta.isWatertight === 'boolean' && (
                  <div className={`text-[10px] font-bold ${meta.isWatertight ? 'text-emerald-300' : 'text-fuchsia-300'}`}>
                    {meta.isWatertight ? '● Watertight manifold' : `▲ ${meta.openEdgeCount} open/non-manifold edge${meta.openEdgeCount === 1 ? '' : 's'}`}
                  </div>
                )}
                {envelopeVisible && envelopeExceeds && (
                  <div className="pt-1 text-[10px] text-rose-300 font-bold">
                    ⚠ Exceeds {buildEnvelope.x}×{buildEnvelope.y}×{buildEnvelope.z} mm ({envelopeCheck.exceededAxes.join('/')})
                  </div>
                )}
              </>
            ) : (
              <div className="text-[10px] text-slate-400">{loading ? 'Parsing geometry...' : 'Computing bounding box...'}</div>
            )}
          </div>
        )}

        {/* Drag Overlay */}
        {dragging && (
          <div className="absolute inset-0 bg-violet-950/70 backdrop-blur-sm border-2 border-dashed border-cyan-400 flex items-center justify-center z-20 pointer-events-none">
            <div className="text-center space-y-1">
              <div className="text-2xl font-extrabold text-cyan-200 text-glow-cyan">DROP CAD FILE</div>
              <div className="text-xs font-mono text-violet-200">.STL • .GLB • .GLTF</div>
            </div>
          </div>
        )}
      </div>

      {/* Black-Box Telemetry Replay Scrubber */}
      <div className="shrink-0 px-3 py-2 border-t border-slate-800/80 bg-abyss/90">
        <TelemetryReplayBar />
      </div>

      {/* Saved Local Models Strip */}
      {savedModels.length > 0 && (
        <div className="shrink-0 px-3 py-2 border-t border-slate-800/80 bg-abyss/80 flex items-center gap-2 overflow-x-auto">
          <span className="hud-label shrink-0">Local Cache</span>
          {savedModels.map((m) => (
            <div
              key={m.id}
              className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[10px] font-mono shrink-0 ${
                activeModel?.id === m.id ? 'chip-active' : 'bg-void border-slate-800 text-slate-300'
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

      <DfmSuiteDrawer open={dfmOpen} onClose={() => setDfmOpen(false)} activeModelName={activeModel?.name || ''} />
    </div>
  );
}
