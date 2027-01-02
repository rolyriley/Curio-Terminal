import React, { useMemo, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { spoolStore, spoolActions } from '../../store/spoolStore.js';
import { vaultActions } from '../../store/vaultStore.js';
import {
  ESP32_DEVKIT_PINS,
  ESP32_S3_ZERO_PINS,
  detectGpioDuplicates,
  computeBatteryRuntime,
  findVoltageDividerPair,
} from '../../lib/workshopMath.js';

export function WorkshopBenchPanel() {
  const spools = useStore(spoolStore, (s) => s.spools);
  const allocations = useStore(spoolStore, (s) => s.gpioAllocations);

  const [tab, setTab] = useState('spools'); // 'spools' | 'gpio' | 'power'
  const [spoolForm, setSpoolForm] = useState({ material: 'PETG', color: 'Black', brand: 'eSUN', initialGrams: '1000', costPerKgMyr: '45', lastDesiccantDate: '' });
  const [deductMap, setDeductMap] = useState({});

  // GPIO
  const [board, setBoard] = useState('s3-zero');
  const [gpioForm, setGpioForm] = useState({ gpio: '1', signal: '', project: '7-DOF Arm' });

  // Power
  const [pwr, setPwr] = useState({ cellsSeries: 2, cellVoltage: 3.7, capacityMah: 3000, avgCurrentMa: 450, peakCurrentMa: 2200, buckEfficiency: 0.88, vin: 8.4, voutTarget: 3.3 });

  const duplicates = useMemo(() => detectGpioDuplicates(allocations), [allocations]);
  const dupKeys = useMemo(() => new Set(duplicates.map((d) => d.key)), [duplicates]);
  const pins = board === 's3-zero' ? ESP32_S3_ZERO_PINS : ESP32_DEVKIT_PINS;

  const runtime = useMemo(() => computeBatteryRuntime(pwr), [pwr]);
  const divider = useMemo(() => findVoltageDividerPair(pwr.vin, pwr.voutTarget), [pwr.vin, pwr.voutTarget]);

  const submitSpool = (e) => {
    e.preventDefault();
    spoolActions.addSpool({
      ...spoolForm,
      initialGrams: Number(spoolForm.initialGrams) || 1000,
      remainingGrams: Number(spoolForm.initialGrams) || 1000,
      costPerKgMyr: Number(spoolForm.costPerKgMyr) || 0,
    });
    vaultActions.toast('Added filament spool.', 'success');
  };

  const logPrint = (id) => {
    const g = Number(deductMap[id]);
    if (!g || g <= 0) return;
    const res = spoolActions.deductGrams(id, g);
    if (res) {
      setDeductMap((prev) => ({ ...prev, [id]: '' }));
      vaultActions.toast(`Logged ${res.gramsUsed}g — est. part cost MYR ${res.costMyr.toFixed(2)}.`, 'success');
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {[
          ['spools', `🧵 Filament Spools (${spools.length})`],
          ['gpio', `📌 GPIO Pinouts${duplicates.length ? ` (${duplicates.length} conflict)` : ''}`],
          ['power', '🔋 Power, Runtime & AWG'],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-mono border cursor-pointer ${tab === id ? 'chip-active' : 'bg-void border-slate-800 text-slate-400'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'spools' && (
        <div className="space-y-3">
          <form onSubmit={submitSpool} className="glass rounded-2xl p-3 grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
            <select value={spoolForm.material} onChange={(e) => setSpoolForm({ ...spoolForm, material: e.target.value })} className="input-hud text-xs">
              <option>PLA</option><option>PETG</option><option>PETG-CF</option><option>ABS</option><option>TPU</option>
            </select>
            <input value={spoolForm.color} onChange={(e) => setSpoolForm({ ...spoolForm, color: e.target.value })} placeholder="Color" className="input-hud text-xs" />
            <input value={spoolForm.brand} onChange={(e) => setSpoolForm({ ...spoolForm, brand: e.target.value })} placeholder="Brand" className="input-hud text-xs" />
            <input type="number" value={spoolForm.initialGrams} onChange={(e) => setSpoolForm({ ...spoolForm, initialGrams: e.target.value })} placeholder="g" className="input-hud text-xs font-mono" />
            <input type="number" step="0.5" value={spoolForm.costPerKgMyr} onChange={(e) => setSpoolForm({ ...spoolForm, costPerKgMyr: e.target.value })} placeholder="MYR/kg" className="input-hud text-xs font-mono" />
            <button type="submit" className="btn btn-primary !text-xs cursor-pointer">+ Add Spool</button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {spools.length === 0 ? (
              <div className="col-span-full p-6 rounded-xl bg-void/60 border border-dashed border-slate-700 text-center text-xs font-mono text-slate-400">
                No spools tracked yet.
              </div>
            ) : spools.map((sp) => {
              const pct = Math.min(100, Math.round((sp.remainingGrams / Math.max(1, sp.initialGrams)) * 100));
              return (
                <div key={sp.id} className="glass rounded-xl p-3 border border-slate-800 space-y-2 text-xs font-mono">
                  <div className="flex justify-between gap-2">
                    <span className="font-bold text-white">{sp.material} • {sp.color} {sp.brand ? `(${sp.brand})` : ''}</span>
                    <button type="button" onClick={() => spoolActions.deleteSpool(sp.id)} className="text-rose-300 cursor-pointer">✕</button>
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-300">
                    <span>{sp.remainingGrams}g / {sp.initialGrams}g ({pct}%)</span>
                    <span className="text-emerald-300">MYR {sp.costPerKgMyr}/kg</span>
                  </div>
                  <div className="h-2 rounded-full bg-void overflow-hidden">
                    <div className="h-full bg-gradient-to-r from-cyan-400 to-violet-500" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="1"
                      placeholder="Log grams"
                      value={deductMap[sp.id] || ''}
                      onChange={(e) => setDeductMap((prev) => ({ ...prev, [sp.id]: e.target.value }))}
                      className="input-hud !py-1 text-xs flex-1"
                    />
                    <button type="button" onClick={() => logPrint(sp.id)} className="btn !py-1 !text-[11px] cursor-pointer">Deduct</button>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span>Desiccant: {sp.lastDesiccantDate || 'unset'}</span>
                    <button
                      type="button"
                      onClick={() => spoolActions.rechargeDesiccant(sp.id, new Date().toISOString().slice(0, 10))}
                      className="text-cyan-300 hover:underline cursor-pointer"
                    >
                      Mark recharged today
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'gpio' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {[['s3-zero', 'ESP32-S3-Zero'], ['devkit', 'ESP32 DevKit v1']].map(([id, label]) => (
              <button key={id} type="button" onClick={() => setBoard(id)} className={`px-2.5 py-1 rounded-lg text-xs font-mono border cursor-pointer ${board === id ? 'chip-active' : 'bg-void border-slate-800 text-slate-400'}`}>
                {label}
              </button>
            ))}
          </div>

          {duplicates.length > 0 && (
            <div className="p-2.5 rounded-xl bg-rose-950/50 border border-rose-500/50 text-xs font-mono text-rose-200">
              ⚠ Duplicate GPIO assignment detected: {duplicates.map((d) => `${d.board} GPIO${d.gpio} (${d.entries.length}x)`).join(', ')}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!gpioForm.signal.trim()) return;
              spoolActions.addGpioAllocation({ board, gpio: gpioForm.gpio, signal: gpioForm.signal, project: gpioForm.project });
              setGpioForm({ ...gpioForm, signal: '' });
            }}
            className="glass rounded-xl p-3 flex flex-wrap gap-2 text-xs font-mono"
          >
            <select value={gpioForm.gpio} onChange={(e) => setGpioForm({ ...gpioForm, gpio: e.target.value })} className="input-hud !w-24 text-xs">
              {pins.map((p) => <option key={p.gpio} value={p.gpio}>GPIO {p.gpio}</option>)}
            </select>
            <input value={gpioForm.signal} onChange={(e) => setGpioForm({ ...gpioForm, signal: e.target.value })} placeholder="Signal (e.g. STEP_J1)" className="input-hud text-xs flex-1 min-w-[140px]" />
            <input value={gpioForm.project} onChange={(e) => setGpioForm({ ...gpioForm, project: e.target.value })} placeholder="Project" className="input-hud text-xs w-36" />
            <button type="submit" className="btn btn-primary !text-xs cursor-pointer">Assign</button>
          </form>

          <div className="overflow-x-auto max-w-full rounded-xl border border-slate-800">
            <table className="w-full min-w-[520px] text-xs font-mono">
              <thead className="bg-void text-slate-400">
                <tr>
                  <th className="px-2.5 py-1.5 text-left">GPIO</th>
                  <th className="px-2.5 py-1.5 text-left">Notes</th>
                  <th className="px-2.5 py-1.5 text-left">Flags</th>
                  <th className="px-2.5 py-1.5 text-left">Assigned</th>
                </tr>
              </thead>
              <tbody>
                {pins.map((p) => {
                  const key = `${board}:${p.gpio}`;
                  const assigned = allocations.filter((a) => `${a.board}:${a.gpio}` === key);
                  const isDup = dupKeys.has(key);
                  return (
                    <tr key={p.gpio} className={`border-t border-slate-800/80 ${isDup ? 'bg-rose-950/35' : ''}`}>
                      <td className="px-2.5 py-1.5 font-bold text-white">GPIO{p.gpio}</td>
                      <td className="px-2.5 py-1.5 text-slate-300">{p.note}</td>
                      <td className="px-2.5 py-1.5">
                        <div className="flex flex-wrap gap-1">
                          {p.flags.map((f) => (
                            <span
                              key={f}
                              className={`px-1 rounded text-[9px] ${
                                f === 'strapping' || f === 'input-only'
                                  ? 'bg-amber-500/20 text-amber-200'
                                  : f === 'adc2'
                                    ? 'bg-rose-500/20 text-rose-200'
                                    : 'bg-emerald-500/15 text-emerald-300'
                              }`}
                            >
                              {f}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-2.5 py-1.5">
                        {assigned.map((a) => (
                          <span key={a.id} className="inline-flex items-center gap-1 mr-1 px-1.5 py-0.5 rounded bg-cyan-950/60 border border-cyan-500/40 text-[10px] text-cyan-200">
                            {a.signal}
                            <button type="button" onClick={() => spoolActions.deleteGpioAllocation(a.id)} className="text-rose-300 cursor-pointer">×</button>
                          </span>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'power' && (
        <div className="space-y-3">
          <div className="glass rounded-2xl p-4 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
            <label className="text-slate-400">Series Cells (S)
              <input type="number" min="1" value={pwr.cellsSeries} onChange={(e) => setPwr({ ...pwr, cellsSeries: Number(e.target.value) })} className="input-hud text-xs mt-0.5" />
            </label>
            <label className="text-slate-400">Cell Nom. V
              <input type="number" step="0.1" value={pwr.cellVoltage} onChange={(e) => setPwr({ ...pwr, cellVoltage: Number(e.target.value) })} className="input-hud text-xs mt-0.5" />
            </label>
            <label className="text-slate-400">Capacity (mAh)
              <input type="number" value={pwr.capacityMah} onChange={(e) => setPwr({ ...pwr, capacityMah: Number(e.target.value) })} className="input-hud text-xs mt-0.5" />
            </label>
            <label className="text-slate-400">Avg Draw (mA)
              <input type="number" value={pwr.avgCurrentMa} onChange={(e) => setPwr({ ...pwr, avgCurrentMa: Number(e.target.value) })} className="input-hud text-xs mt-0.5" />
            </label>
            <label className="text-slate-400">Peak Draw (mA)
              <input type="number" value={pwr.peakCurrentMa} onChange={(e) => setPwr({ ...pwr, peakCurrentMa: Number(e.target.value) })} className="input-hud text-xs mt-0.5" />
            </label>
            <label className="text-slate-400">Buck Eff (0–1)
              <input type="number" step="0.02" min="0.1" max="1" value={pwr.buckEfficiency} onChange={(e) => setPwr({ ...pwr, buckEfficiency: Number(e.target.value) })} className="input-hud text-xs mt-0.5" />
            </label>
            <label className="text-slate-400">Divider Vin (V)
              <input type="number" step="0.1" value={pwr.vin} onChange={(e) => setPwr({ ...pwr, vin: Number(e.target.value) })} className="input-hud text-xs mt-0.5" />
            </label>
            <label className="text-slate-400">Target Vout (V)
              <input type="number" step="0.1" value={pwr.voutTarget} onChange={(e) => setPwr({ ...pwr, voutTarget: Number(e.target.value) })} className="input-hud text-xs mt-0.5" />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono">
            <div className="glass rounded-xl p-3 border border-slate-800">
              <div className="hud-label">Pack Energy</div>
              <div className="text-lg font-extrabold text-white">{runtime.packWh} Wh</div>
              <div className="text-[10px] text-slate-400">{runtime.packVoltage} V nom.</div>
            </div>
            <div className="glass rounded-xl p-3 border border-slate-800">
              <div className="hud-label">Est. Runtime</div>
              <div className="text-lg font-extrabold text-emerald-300">{runtime.runtimeHours} h</div>
              <div className="text-[10px] text-slate-400">{runtime.runtimeMinutes} min (80% DoD)</div>
            </div>
            <div className="glass rounded-xl p-3 border border-slate-800">
              <div className="hud-label">Wire Gauge</div>
              <div className="text-lg font-extrabold text-cyan-300">{runtime.recommendedAwg}</div>
              <div className="text-[10px] text-slate-400">min conservative</div>
            </div>
            <div className="glass rounded-xl p-3 border border-slate-800">
              <div className="hud-label">Fuse Rating</div>
              <div className="text-lg font-extrabold text-amber-300">{runtime.fuseRatingA} A</div>
              <div className="text-[10px] text-slate-400">1.25× peak draw</div>
            </div>
          </div>

          {divider && (
            <div className="glass rounded-xl p-3 border border-violet-500/35 text-xs font-mono text-slate-200">
              E24 Voltage Divider for {pwr.vin}V → {pwr.voutTarget}V:{' '}
              <strong className="text-cyan-300">R1 = {(divider.r1 / 1000).toFixed(1)} kΩ</strong> (high side) +{' '}
              <strong className="text-violet-300">R2 = {(divider.r2 / 1000).toFixed(1)} kΩ</strong> (to GND) →{' '}
              <span className="text-emerald-300">{divider.vout} V</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
