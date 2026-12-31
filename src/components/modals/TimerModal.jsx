import React, { useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { timerStore, timerActions, formatMMSS } from '../../store/timerStore.js';

export function TimerModal() {
  const open = useStore(vaultStore, (s) => s.modal === 'timer');
  const timer = useStore(timerStore);
  const [customMin, setCustomMin] = useState('');

  if (!open) return null;

  const applyCustom = () => {
    const val = parseInt(customMin, 10);
    if (!val || val < 1 || val > 180) return vaultActions.toast('Enter 1–180 minutes.', 'warn');
    timerActions.setPreset(val, `${val}m Custom`);
    setCustomMin('');
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => vaultActions.setModal(null)}>
      <div className="glass-strong hud-corners rounded-lg w-full max-w-sm p-5 space-y-4 animate-in" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-400/15 pb-2.5">
          <div>
            <span className="hud-label">Focus Sprint</span>
            <h2 className="text-base font-bold text-white">Chrono Terminal</h2>
          </div>
          <button type="button" onClick={() => vaultActions.setModal(null)} className="btn !px-2.5 !py-1 cursor-pointer">✕</button>
        </div>

        <div className="text-center py-4 rounded-md bg-void border border-cyan-400/30 space-y-1">
          <div className="text-4xl font-bold font-mono tabular-nums text-[#00f0ff] text-glow-cyan">{formatMMSS(timer.remainingSec)}</div>
          <div className="text-[10px] font-mono tabular-nums text-slate-400">
            {timer.running ? `ACTIVE // ${timer.label.toUpperCase()}` : `READY // ${timer.label.toUpperCase()} (+30 XP)`}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button type="button" onClick={() => timerActions.setPreset(25, 'Deep Study')} className="btn !text-[10px] cursor-pointer">25m Study</button>
          <button type="button" onClick={() => timerActions.setPreset(15, 'Pre-Flight Recall')} className="btn !text-[10px] cursor-pointer">15m Recall</button>
          <button type="button" onClick={() => timerActions.setPreset(5, 'Reset Break')} className="btn !text-[10px] cursor-pointer">5m Break</button>
        </div>

        <div className="flex gap-2">
          <input type="number" min={1} max={180} value={customMin} onChange={(e) => setCustomMin(e.target.value)} placeholder="Custom min (1-180)" className="input-hud font-mono text-xs flex-1" />
          <button type="button" onClick={applyCustom} className="btn cursor-pointer">Set</button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => timerActions.toggleRunning()} className="btn btn-primary !py-2 cursor-pointer">
            {timer.running ? 'Pause Sprint' : 'Start Sprint'}
          </button>
          <button type="button" onClick={() => timerActions.reset()} className="btn !py-2 cursor-pointer">Reset</button>
        </div>
      </div>
    </div>
  );
}
