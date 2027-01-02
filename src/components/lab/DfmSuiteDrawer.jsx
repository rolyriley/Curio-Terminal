import React, { useMemo, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { dfmStore, dfmActions } from '../../store/dfmStore.js';
import { vaultActions } from '../../store/vaultStore.js';
import {
  DFM_FILAMENTS,
  DFM_FIT_VERDICTS,
  FASTENER_POCKET_CHART,
  BEARING_POCKET_CHART,
} from '../../lib/dfmData.js';

export function DfmSuiteDrawer({ open, onClose, activeModelName = '' }) {
  const logs = useStore(dfmStore, (s) => s.logs);
  const pins = useStore(dfmStore, (s) => s.pins);
  const presets = useStore(dfmStore, (s) => s.nozzlePresets);
  const snapshotPreviewUrl = useStore(dfmStore, (s) => s.snapshotPreviewUrl);

  const [tab, setTab] = useState('logs'); // 'logs' | 'chart' | 'pins'
  const [search, setSearch] = useState('');
  const [form, setForm] = useState({
    project: '',
    revision: 'Rev 1',
    filament: 'PETG',
    nozzleMm: '0.6',
    layerHeightMm: '0.24',
    clearanceMm: '0.30',
    wallsInfill: '4 walls / 30% gyroid',
    orientation: 'Flat on Z',
    fitVerdict: 'Clean Slip',
    notes: '',
  });

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter((l) => `${l.project} ${l.revision} ${l.filament} ${l.fitVerdict} ${l.notes} ${l.modelName}`.toLowerCase().includes(q));
  }, [logs, search]);

  const modelPins = useMemo(
    () => (activeModelName ? pins.filter((p) => p.modelName === activeModelName) : pins),
    [pins, activeModelName],
  );

  if (!open) return null;

  const submitLog = (e) => {
    e.preventDefault();
    dfmActions.addLog({
      ...form,
      project: form.project.trim() || activeModelName || 'Untitled Part',
      nozzleMm: Number(form.nozzleMm) || 0.6,
      layerHeightMm: Number(form.layerHeightMm) || 0.24,
      clearanceMm: Number(form.clearanceMm) || 0.3,
      modelName: activeModelName,
    });
    setForm({ ...form, notes: '' });
    vaultActions.toast('DFM Print Log entry saved (metadata only, no binaries).', 'success');
  };

  return (
    <div className="fixed inset-y-0 right-0 z-50 w-full max-w-md glass-strong border-l border-cyan-500/40 shadow-2xl flex flex-col">
      <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between gap-2 bg-void/90">
        <div>
          <div className="text-xs font-mono font-bold text-cyan-300">📋 0.6 mm DFM Suite &amp; Print Handbook</div>
          <div className="text-[10px] font-mono text-slate-400 truncate">
            {activeModelName ? `Part: ${activeModelName}` : 'Cross-project tolerance reference'}
          </div>
        </div>
        <button type="button" onClick={onClose} className="btn !py-1 !px-2 text-xs cursor-pointer">✕</button>
      </div>

      <div className="flex gap-1 px-3 py-2 border-b border-slate-800 bg-abyss/80">
        {[
          ['logs', `Print Log (${logs.length})`],
          ['chart', 'Pocket Chart'],
          ['pins', `Pins (${modelPins.length})`],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-2 py-1 rounded-lg text-[11px] font-mono border cursor-pointer ${tab === id ? 'chip-active' : 'border-slate-800 text-slate-400'}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
        {tab === 'logs' && (
          <>
            {snapshotPreviewUrl && (
              <div className="p-2 rounded-xl bg-void border border-cyan-500/35 space-y-1">
                <div className="flex items-center justify-between text-[10px] font-mono text-cyan-300">
                  <span>Latest Viewport Snapshot (RAM-only preview)</span>
                  <button type="button" onClick={() => dfmActions.setSnapshotPreview(null)} className="text-slate-400 hover:text-white cursor-pointer">Clear</button>
                </div>
                <img src={snapshotPreviewUrl} alt="3D viewport preview" className="w-full h-32 object-contain rounded bg-black/50" />
              </div>
            )}

            <form onSubmit={submitLog} className="p-3 rounded-xl bg-void/85 border border-slate-800 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <input value={form.project} onChange={(e) => setForm({ ...form, project: e.target.value })} placeholder={activeModelName || 'Project / Part'} className="input-hud text-xs" />
                <input value={form.revision} onChange={(e) => setForm({ ...form, revision: e.target.value })} placeholder="Rev 1" className="input-hud text-xs font-mono" />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <select value={form.filament} onChange={(e) => setForm({ ...form, filament: e.target.value })} className="input-hud text-xs">
                  {DFM_FILAMENTS.map((f) => <option key={f}>{f}</option>)}
                </select>
                <input type="number" step="0.1" value={form.nozzleMm} onChange={(e) => setForm({ ...form, nozzleMm: e.target.value })} title="Nozzle (mm)" className="input-hud text-xs font-mono" placeholder="0.6" />
                <input type="number" step="0.02" value={form.clearanceMm} onChange={(e) => setForm({ ...form, clearanceMm: e.target.value })} title="Clearance (mm)" className="input-hud text-xs font-mono" placeholder="0.30" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input value={form.layerHeightMm} onChange={(e) => setForm({ ...form, layerHeightMm: e.target.value })} placeholder="Layer (e.g. 0.24)" className="input-hud text-xs font-mono" />
                <select value={form.fitVerdict} onChange={(e) => setForm({ ...form, fitVerdict: e.target.value })} className="input-hud text-xs">
                  {DFM_FIT_VERDICTS.map((v) => <option key={v}>{v}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input value={form.wallsInfill} onChange={(e) => setForm({ ...form, wallsInfill: e.target.value })} placeholder="Walls / Infill" className="input-hud text-xs" />
                <input value={form.orientation} onChange={(e) => setForm({ ...form, orientation: e.target.value })} placeholder="Orientation" className="input-hud text-xs" />
              </div>
              <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Measured fit, elephant-foot notes, tolerance tweaks..." className="input-hud text-xs" />
              <button type="submit" className="btn btn-primary w-full !text-xs cursor-pointer">+ Log Print Test</button>
            </form>

            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tolerance handbook..."
              className="input-hud text-xs font-mono"
            />
            <div className="space-y-2">
              {filteredLogs.length === 0 ? (
                <div className="text-center py-4 text-xs font-mono text-slate-500">No print-test logs yet.</div>
              ) : filteredLogs.map((l) => (
                <div key={l.id} className="p-2.5 rounded-xl bg-void border border-slate-800 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-white truncate">{l.project} <span className="text-cyan-300 font-mono text-[10px]">{l.revision}</span></span>
                    <button type="button" onClick={() => dfmActions.deleteLog(l.id)} className="text-[10px] text-rose-300 cursor-pointer">✕</button>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
                    <span className="px-1.5 py-0.5 rounded bg-slate-900 text-slate-200">{l.filament}</span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-900 text-slate-300">{l.nozzleMm}mm / {l.layerHeightMm}mm</span>
                    <span className="px-1.5 py-0.5 rounded bg-cyan-950/60 text-cyan-200">clr {l.clearanceMm}mm</span>
                    <span className="px-1.5 py-0.5 rounded bg-violet-950/60 text-violet-200">{l.fitVerdict}</span>
                  </div>
                  {l.notes && <div className="text-[11px] text-slate-300">{l.notes}</div>}
                </div>
              ))}
            </div>
          </>
        )}

        {tab === 'chart' && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="text-[11px] font-mono font-bold text-cyan-300">Metric Fastener Pocket Chart (mm)</div>
              <div className="overflow-x-auto max-w-full rounded-xl border border-slate-800">
                <table className="w-full min-w-[360px] text-[11px] font-mono">
                  <thead className="bg-void text-slate-400">
                    <tr>
                      <th className="px-2 py-1.5 text-left">Size</th>
                      <th className="px-2 py-1.5 text-right">Clr</th>
                      <th className="px-2 py-1.5 text-right">Tap</th>
                      <th className="px-2 py-1.5 text-right">C-Bore</th>
                      <th className="px-2 py-1.5 text-right">Insert</th>
                    </tr>
                  </thead>
                  <tbody>
                    {FASTENER_POCKET_CHART.map((r) => (
                      <tr key={r.size} className="border-t border-slate-800/80 text-slate-200">
                        <td className="px-2 py-1.5 font-bold text-white">{r.size}</td>
                        <td className="px-2 py-1.5 text-right">{r.closeClearance}/{r.freeClearance}</td>
                        <td className="px-2 py-1.5 text-right">{r.tapHole}</td>
                        <td className="px-2 py-1.5 text-right">{r.counterboreDia}×{r.counterboreDepth}</td>
                        <td className="px-2 py-1.5 text-right text-amber-300">{r.heatSetBore}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-mono font-bold text-cyan-300">Bearing Pocket Chart (mm)</div>
              <div className="overflow-x-auto max-w-full rounded-xl border border-slate-800">
                <table className="w-full min-w-[340px] text-[11px] font-mono">
                  <thead className="bg-void text-slate-400">
                    <tr>
                      <th className="px-2 py-1.5 text-left">Type</th>
                      <th className="px-2 py-1.5 text-right">ID×OD×W</th>
                      <th className="px-2 py-1.5 text-right">Press</th>
                      <th className="px-2 py-1.5 text-right">Slip</th>
                    </tr>
                  </thead>
                  <tbody>
                    {BEARING_POCKET_CHART.map((b) => (
                      <tr key={b.bearing} className="border-t border-slate-800/80 text-slate-200">
                        <td className="px-2 py-1.5 font-bold text-white">{b.bearing}</td>
                        <td className="px-2 py-1.5 text-right">{b.id}×{b.od}×{b.width}</td>
                        <td className="px-2 py-1.5 text-right text-rose-200">{b.pressOd}</td>
                        <td className="px-2 py-1.5 text-right text-emerald-300">{b.slipOd}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-mono font-bold text-violet-300">Editable 0.6 mm XY-Compensation Presets</div>
              {presets.map((p) => (
                <div key={p.id} className="p-2.5 rounded-xl bg-void border border-slate-800 space-y-1 text-[11px] font-mono">
                  <div className="text-white font-bold">{p.label}</div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-slate-400">Hole XY (mm)
                      <input
                        type="number"
                        step="0.02"
                        value={p.xyHoleCompMm}
                        onChange={(e) => dfmActions.saveNozzlePreset({ ...p, xyHoleCompMm: Number(e.target.value) })}
                        className="input-hud !py-1 !text-[11px] mt-0.5"
                      />
                    </label>
                    <label className="text-slate-400">Contour XY (mm)
                      <input
                        type="number"
                        step="0.02"
                        value={p.xyContourCompMm}
                        onChange={(e) => dfmActions.saveNozzlePreset({ ...p, xyContourCompMm: Number(e.target.value) })}
                        className="input-hud !py-1 !text-[11px] mt-0.5"
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'pins' && (
          <div className="space-y-2">
            <div className="text-[11px] font-mono text-slate-400">
              Toggle <strong>Pin</strong> in the 3D toolbar, then click anywhere on the mesh to drop numbered spatial annotations.
            </div>
            {modelPins.length === 0 ? (
              <div className="py-6 text-center text-xs font-mono text-slate-500">No spatial pins on this part yet.</div>
            ) : modelPins.map((pin) => (
              <div key={pin.id} className="p-2.5 rounded-xl bg-void border border-slate-800 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold text-fuchsia-300">Pin #{pin.number} • [{pin.x}, {pin.y}, {pin.z}] mm</span>
                  <button type="button" onClick={() => dfmActions.deletePin(pin.id)} className="text-[10px] text-rose-300 cursor-pointer">✕</button>
                </div>
                <input
                  value={pin.note}
                  onChange={(e) => dfmActions.updatePin(pin.id, { note: e.target.value })}
                  placeholder="e.g. 0.35 mm slip fit"
                  className="input-hud !py-1 text-xs"
                />
                {logs.length > 0 && (
                  <select
                    value={pin.dfmLogId || ''}
                    onChange={(e) => dfmActions.updatePin(pin.id, { dfmLogId: e.target.value || null })}
                    className="input-hud !py-1 text-[10px] font-mono"
                  >
                    <option value="">Link to DFM log entry...</option>
                    {logs.map((l) => <option key={l.id} value={l.id}>{l.project} {l.revision} ({l.fitVerdict})</option>)}
                  </select>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
