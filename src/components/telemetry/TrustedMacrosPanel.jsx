import React, { useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { macroStore, macroActions } from '../../store/macroStore.js';
import { mqttStore, mqttActions } from '../../store/mqttStore.js';
import { vaultActions } from '../../store/vaultStore.js';
import { isWatchdogGreen } from '../../lib/trustedMacros.js';

export function TrustedMacrosPanel() {
  const macros = useStore(macroStore, (s) => s.macros);
  const safetyProfile = useStore(mqttStore, (s) => s.safetyProfile);
  const watchdog = useStore(mqttStore, (s) => s.watchdog);
  const halted = useStore(mqttStore, (s) => s.halted);

  const [adding, setAdding] = useState(false);
  const [id, setId] = useState('');
  const [label, setLabel] = useState('');
  const [rig, setRig] = useState('7-DOF Arm');
  const [topic, setTopic] = useState('esp32/cmd/macro');
  const [jointsRaw, setJointsRaw] = useState('0, 0, 0, 0, 0, 0, 0');
  const [maxVel, setMaxVel] = useState('20');
  const [desc, setDesc] = useState('');

  const wdGreen = isWatchdogGreen(watchdog);
  const profileOk = safetyProfile === 'bench' || safetyProfile === 'full_rig';
  const bypassReady = profileOk && wdGreen && !halted;

  const handleAdd = (e) => {
    e.preventDefault();
    const joints = jointsRaw.split(',').map((v) => Number(v.trim())).filter((n) => Number.isFinite(n));
    const saved = macroActions.addMacro({
      id,
      label: label || id,
      rig,
      topic,
      joints,
      maxVelDegPerSec: Number(maxVel) || 20,
      description: desc,
    });
    if (!saved) return vaultActions.toast('Enter a valid macro ID (e.g. REST_POSE).', 'warn');
    vaultActions.toast(`Saved trusted macro ${saved.id} (localStorage only).`, 'success');
    setId('');
    setLabel('');
    setDesc('');
    setAdding(false);
  };

  return (
    <div className="glass rounded-2xl p-4 space-y-3 border border-violet-500/25">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="hud-label !text-violet-300">Allowlisted Fast-Path (localStorage only)</span>
          <h3 className="text-sm font-bold text-white">Trusted Macros</h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
          <span className={`px-2 py-0.5 rounded border ${
            bypassReady
              ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
              : 'bg-amber-950/50 border-amber-500/45 text-amber-200'
          }`}>
            {bypassReady ? 'BYPASS READY (1.2s grace)' : `GATED (${!profileOk ? 'Sim Only' : halted ? 'HALTED' : 'Watchdog not green'})`}
          </span>
          <button type="button" onClick={() => setAdding((v) => !v)} className="btn !py-1 !text-[10px] cursor-pointer">
            {adding ? 'Close' : '+ Macro'}
          </button>
          <button type="button" onClick={() => { macroActions.resetDefaults(); vaultActions.toast('Restored default trusted macros.', 'info'); }} className="btn !py-1 !text-[10px] cursor-pointer">
            Reset
          </button>
        </div>
      </div>

      <p className="text-[10px] font-mono text-slate-400">
        Herta can invoke <code>run_trusted_macro(macroId)</code> strictly for exact IDs below — NEVER modify them. Freeform angles or unknown IDs always fall back to <code>[CONFIRM / ABORT]</code>.
      </p>

      {adding && (
        <form onSubmit={handleAdd} className="p-3 rounded-xl bg-void border border-violet-500/35 space-y-2 text-[11px] font-mono">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input required value={id} onChange={(e) => setId(e.target.value)} placeholder="ID (e.g. REST_LOW)" className="input-hud !py-1 !text-xs" />
            <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label" className="input-hud !py-1 !text-xs" />
            <select value={rig} onChange={(e) => setRig(e.target.value)} className="input-hud !py-1 !text-xs">
              <option value="7-DOF Arm">7-DOF Arm</option>
              <option value="Spider Robot">Spider Robot</option>
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="esp32/cmd/macro" className="input-hud !py-1 !text-xs" />
            <input value={jointsRaw} onChange={(e) => setJointsRaw(e.target.value)} placeholder="0, -20, 30, 0" className="input-hud !py-1 !text-xs" />
            <input type="number" min={1} max={120} value={maxVel} onChange={(e) => setMaxVel(e.target.value)} placeholder="Max °/s" className="input-hud !py-1 !text-xs" />
          </div>
          <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Notes (optional)" className="input-hud !py-1 !text-xs" />
          <div className="flex justify-end gap-1.5">
            <button type="submit" className="btn btn-primary !py-1 !px-3 !text-[10px] cursor-pointer">Save Macro</button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        {macros.map((m) => (
          <div key={m.id} className="p-2.5 rounded-xl bg-void/85 border border-slate-800 space-y-1.5 text-[10px] font-mono">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-cyan-300 font-bold">{m.id}</span>
                <span className="px-1.5 py-0.2 rounded bg-abyss border border-slate-700 text-slate-300 text-[9px] shrink-0">{m.rig}</span>
              </div>
              <span className="text-amber-300 shrink-0">≤{m.maxVelDegPerSec}°/s</span>
            </div>
            <div className="text-slate-400 truncate">{m.topic} • [{(m.joints || []).join(', ')}]</div>
            {m.description && <div className="text-slate-300 text-[10px] font-sans">{m.description}</div>}
            <div className="flex items-center justify-end gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => mqttActions.executeTrustedMacro(m.id)}
                className="btn !py-0.5 !px-2 !text-[10px] !border-cyan-500/40 !text-cyan-200 cursor-pointer"
              >
                Run {m.id}
              </button>
              <button
                type="button"
                onClick={() => macroActions.deleteMacro(m.id)}
                className="btn btn-danger !py-0.5 !px-2 !text-[10px] cursor-pointer"
              >
                ✕
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
