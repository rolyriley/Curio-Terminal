import React, { useEffect, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { labStore } from '../../store/labStore.js';
import { replayStore } from '../../store/replayStore.js';
import { arrayBufferToBase64, buildShowcaseBundle } from '../../lib/showcase.js';
import { buildTelemetryCsv } from '../../lib/telemetryTools.js';

export function ShowcaseExportModal() {
  const open = useStore(vaultStore, (s) => s.modal === 'showcase-export');
  const sectors = useStore(vaultStore, (s) => s.sectors);
  const curios = useStore(vaultStore, (s) => s.curios);
  const activeModel = useStore(labStore, (s) => s.activeModel);
  const activeBuffer = useStore(labStore, (s) => s.activeBuffer);
  const replay = useStore(replayStore);

  const [title, setTitle] = useState('Curio Engineering Showcase');
  const [description, setDescription] = useState('');
  const [sectorId, setSectorId] = useState('All');
  const [includeAssembly, setIncludeAssembly] = useState(true);
  const [includeTelemetry, setIncludeTelemetry] = useState(true);

  useEffect(() => {
    if (!open) return;
    setIncludeAssembly(Boolean(activeModel && activeBuffer));
    setIncludeTelemetry(Boolean(replay.active && replay.frames.length > 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const matchingCount = sectorId === 'All'
    ? curios.length
    : curios.filter((c) => c.sectorId === sectorId).length;

  const createBundle = () => {
    const assembly = (includeAssembly && activeModel && activeBuffer)
      ? {
        name: activeModel.name,
        format: activeModel.format,
        dataBase64: arrayBufferToBase64(activeBuffer),
        meta: activeModel.meta || null,
      }
      : null;

    let telemetry = null;
    if (includeTelemetry && replay.active && replay.frames.length > 0) {
      const rows = replay.frames.map((f) => ({
        ts: f.ts,
        isoTime: new Date(f.ts).toISOString(),
        topic: 'showcase/replay',
        raw: '',
        parsed: {
          voltage: f.voltage,
          current: f.current,
          temp_c: f.temp_c,
          ...(f.joints || {}),
        },
      }));
      telemetry = {
        fileName: replay.fileName || 'showcase-replay.csv',
        csvText: buildTelemetryCsv(rows),
      };
    }

    return buildShowcaseBundle({
      title,
      description,
      sectorId,
      sectors,
      curios,
      assembly,
      telemetry,
    });
  };

  const handleDownload = () => {
    const bundle = createBundle();
    const json = JSON.stringify(bundle, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = (title || 'showcase').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'showcase';
    a.download = `${slug}.curio-showcase.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    vaultActions.toast('Exported sanitized .curio-showcase.json bundle.', 'success');
    vaultActions.setModal(null);
  };

  const handlePreview = () => {
    const bundle = createBundle();
    vaultActions.setModal(null);
    vaultActions.openShowcase(bundle);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => vaultActions.setModal(null)}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Generate Read-Only Showcase"
        className="glass-strong hud-corners rounded-2xl w-full max-w-lg p-5 space-y-4 animate-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <span className="hud-label !text-cyan-300">Shareable Portfolio Export</span>
            <h2 className="text-lg font-extrabold text-white">Generate Read-Only Showcase</h2>
          </div>
          <button type="button" onClick={() => vaultActions.setModal(null)} className="btn !px-2.5 !py-1 cursor-pointer">✕</button>
        </div>

        <p className="text-[11px] font-mono text-emerald-200/90 bg-emerald-950/35 border border-emerald-500/35 rounded-xl p-2.5">
          Strictly sanitized: strips chat history, &lt;USER_MEMORY&gt;, API keys, MQTT credentials, auth UIDs, and SM-2 review stats.
        </p>

        <div className="space-y-3 text-xs">
          <div>
            <label className="hud-label block mb-1">Showcase Title</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} className="input-hud" placeholder="e.g. 6-DOF Harmonic Arm Rev 2" />
          </div>
          <div>
            <label className="hud-label block mb-1">Summary / Notes</label>
            <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className="input-hud" placeholder="Brief overview of the build..." />
          </div>
          <div>
            <label className="hud-label block mb-1">Project / Subject ({matchingCount} Curios)</label>
            <select value={sectorId} onChange={(e) => setSectorId(e.target.value)} className="input-hud font-mono">
              <option value="All">All Sectors ({curios.length})</option>
              {sectors.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.icon} {s.name} ({curios.filter((c) => c.sectorId === s.id).length})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5 font-mono text-[11px]">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                disabled={!activeModel || !activeBuffer}
                checked={Boolean(includeAssembly && activeModel && activeBuffer)}
                onChange={(e) => setIncludeAssembly(e.target.checked)}
              />
              <span className={activeModel ? 'text-slate-200' : 'text-slate-500'}>
                Embed active 3D assembly {activeModel ? `(${activeModel.name})` : '(none loaded)'}
              </span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                disabled={!replay.active || replay.frames.length === 0}
                checked={Boolean(includeTelemetry && replay.active && replay.frames.length > 0)}
                onChange={(e) => setIncludeTelemetry(e.target.checked)}
              />
              <span className={replay.active ? 'text-slate-200' : 'text-slate-500'}>
                Embed Black-Box replay CSV {replay.active ? `(${replay.frames.length} frames)` : '(none loaded)'}
              </span>
            </label>
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-800">
          <button type="button" onClick={handlePreview} className="btn !border-cyan-500/45 !text-cyan-200 cursor-pointer">
            Preview Viewer
          </button>
          <button type="button" onClick={handleDownload} className="btn btn-primary cursor-pointer">
            Download .curio-showcase.json
          </button>
        </div>
      </div>
    </div>
  );
}
