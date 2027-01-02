import React, { useMemo, useState } from 'react';
import {
  GEARBOX_PRESETS,
  computeGearboxMetrics,
  sampleMotionProfiles,
  generateEsp32CppConstants,
} from '../../lib/motionProfile.js';
import { vaultActions } from '../../store/vaultStore.js';

export function MotionGearboxPanel() {
  const [name, setName] = useState('JOINT_1');
  const [presetId, setPresetId] = useState('cyclo10');
  const [stepsPerRev, setStepsPerRev] = useState(200);
  const [microstepping, setMicrostepping] = useState(16);
  const [gearRatio, setGearRatio] = useState(10);
  const [efficiency, setEfficiency] = useState(0.78);
  const [maxMotorRpm, setMaxMotorRpm] = useState(600);
  const [distanceDeg, setDistanceDeg] = useState(90);
  const [accelDegS2, setAccelDegS2] = useState(360);

  const metrics = useMemo(
    () => computeGearboxMetrics({ stepsPerRev, microstepping, gearRatio, maxMotorRpm, efficiency }),
    [stepsPerRev, microstepping, gearRatio, maxMotorRpm, efficiency],
  );
  const profiles = useMemo(
    () => sampleMotionProfiles({ distanceDeg, maxVelDegS: metrics.maxOutputDegPerSec, accelDegS2, samples: 60 }),
    [distanceDeg, metrics.maxOutputDegPerSec, accelDegS2],
  );
  const cpp = useMemo(
    () => generateEsp32CppConstants({ name, stepsPerRev, microstepping, gearRatio, maxMotorRpm, accelDegS2, efficiency }),
    [name, stepsPerRev, microstepping, gearRatio, maxMotorRpm, accelDegS2, efficiency],
  );

  const applyPreset = (id) => {
    setPresetId(id);
    const p = GEARBOX_PRESETS.find((x) => x.id === id);
    if (p && id !== 'custom') {
      setGearRatio(p.ratio);
      setEfficiency(p.efficiency);
    }
  };

  const copyCpp = async () => {
    try {
      await navigator.clipboard.writeText(cpp);
      vaultActions.toast('Copied ESP32 C++ constants.', 'success');
    } catch {
      vaultActions.toast('Clipboard unavailable.', 'warn');
    }
  };

  const W = 540;
  const H = 150;
  const pad = 24;
  const maxT = Math.max(0.01, profiles.totalTimeTrapSec, profiles.totalTimeSCurveSec);
  const maxV = Math.max(1, profiles.vPeak);
  const toPath = (pts) => pts
    .map((p) => `${(pad + (p.t / maxT) * (W - pad * 2)).toFixed(1)},${(H - pad - (p.v / maxV) * (H - pad * 2)).toFixed(1)}`)
    .join(' ');

  return (
    <div className="space-y-4">
      <div className="glass rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {GEARBOX_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border cursor-pointer ${presetId === p.id ? 'chip-active' : 'bg-void border-slate-800 text-slate-400'}`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
          <label className="text-slate-400">Joint Constant Name
            <input value={name} onChange={(e) => setName(e.target.value)} className="input-hud text-xs mt-0.5" />
          </label>
          <label className="text-slate-400">Steps / Rev
            <input type="number" value={stepsPerRev} onChange={(e) => setStepsPerRev(Number(e.target.value))} className="input-hud text-xs mt-0.5" />
          </label>
          <label className="text-slate-400">Microstepping
            <select value={microstepping} onChange={(e) => setMicrostepping(Number(e.target.value))} className="input-hud text-xs mt-0.5">
              {[1, 2, 4, 8, 16, 32, 64, 128, 256].map((m) => <option key={m} value={m}>1/{m}</option>)}
            </select>
          </label>
          <label className="text-slate-400">Gear Ratio (:1)
            <input type="number" step="0.5" value={gearRatio} onChange={(e) => { setPresetId('custom'); setGearRatio(Number(e.target.value)); }} className="input-hud text-xs mt-0.5" />
          </label>
          <label className="text-slate-400">Max Motor RPM
            <input type="number" value={maxMotorRpm} onChange={(e) => setMaxMotorRpm(Number(e.target.value))} className="input-hud text-xs mt-0.5" />
          </label>
          <label className="text-slate-400">Efficiency (0–1)
            <input type="number" step="0.02" min="0.1" max="1" value={efficiency} onChange={(e) => setEfficiency(Number(e.target.value))} className="input-hud text-xs mt-0.5" />
          </label>
          <label className="text-slate-400">Move Dist (°)
            <input type="number" value={distanceDeg} onChange={(e) => setDistanceDeg(Number(e.target.value))} className="input-hud text-xs mt-0.5" />
          </label>
          <label className="text-slate-400">Accel (°/s²)
            <input type="number" value={accelDegS2} onChange={(e) => setAccelDegS2(Number(e.target.value))} className="input-hud text-xs mt-0.5" />
          </label>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono">
        <div className="glass rounded-xl p-3 border border-slate-800">
          <div className="hud-label">Deg / Microstep</div>
          <div className="text-lg font-extrabold text-cyan-300">{metrics.degPerStep}°</div>
          <div className="text-[10px] text-slate-400">{metrics.stepsPerDeg} steps/deg</div>
        </div>
        <div className="glass rounded-xl p-3 border border-slate-800">
          <div className="hud-label">Max Output RPM</div>
          <div className="text-lg font-extrabold text-white">{metrics.maxOutputRpm}</div>
          <div className="text-[10px] text-slate-400">{metrics.maxOutputDegPerSec}°/s</div>
        </div>
        <div className="glass rounded-xl p-3 border border-slate-800">
          <div className="hud-label">Torque Multiplier</div>
          <div className="text-lg font-extrabold text-emerald-300">{metrics.torqueMultiplier}×</div>
          <div className="text-[10px] text-slate-400">incl. {Math.round(efficiency * 100)}% eff</div>
        </div>
        <div className="glass rounded-xl p-3 border border-slate-800">
          <div className="hud-label">Max Step Rate</div>
          <div className="text-lg font-extrabold text-violet-200">{(metrics.maxStepRateHz / 1000).toFixed(1)} kHz</div>
          <div className="text-[10px] text-slate-400">{metrics.microstepsPerOutputRev} μs/rev</div>
        </div>
      </div>

      <div className="glass rounded-2xl p-4 space-y-2 overflow-x-auto max-w-full">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
          <span className="font-bold text-white">Trapezoidal vs S-Curve Velocity Profile</span>
          <span className="flex gap-3 text-[10px]">
            <span className="text-cyan-300">── Trap ({profiles.totalTimeTrapSec}s)</span>
            <span className="text-violet-300">── S-Curve ({profiles.totalTimeSCurveSec}s)</span>
          </span>
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[320px] max-w-2xl h-40">
          <line x1={pad} y1={H - pad} x2={W - pad} y2={H - pad} stroke="#334155" />
          <line x1={pad} y1={pad} x2={pad} y2={H - pad} stroke="#334155" />
          <polyline fill="none" stroke="#22d3ee" strokeWidth="2.4" points={toPath(profiles.trapPoints)} />
          <polyline fill="none" stroke="#a78bfa" strokeWidth="2.4" strokeDasharray="5 3" points={toPath(profiles.sCurvePoints)} />
          <text x={pad + 4} y={pad + 10} fontSize="9" fill="#94a3b8" fontFamily="monospace">{profiles.vPeak}°/s</text>
          <text x={W - pad} y={H - 6} textAnchor="end" fontSize="9" fill="#94a3b8" fontFamily="monospace">{maxT.toFixed(2)}s</text>
        </svg>
      </div>

      <div className="glass rounded-2xl p-4 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-mono font-bold text-emerald-300">ESP32 Firmware Constants</span>
          <button type="button" onClick={copyCpp} className="btn btn-primary !py-1 !text-[11px] cursor-pointer">Copy C++ Constants</button>
        </div>
        <pre className="p-3 rounded-xl bg-void border border-slate-800 text-[11px] font-mono text-cyan-100 overflow-x-auto">{cpp}</pre>
      </div>
    </div>
  );
}
