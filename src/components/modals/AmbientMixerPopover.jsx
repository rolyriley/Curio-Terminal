import React, { useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import {
  getAmbientLevels,
  setAmbientChannel,
  muteAllAmbient,
} from '../../lib/ambientAudio.js';

const CHANNELS = [
  ['brown', 'Brown Noise', 'Deep rumble — blocks chatter'],
  ['pink', 'Pink Noise', 'Balanced soft hiss'],
  ['rain', 'Soft Rain', 'Filtered rainfall texture'],
];

export function AmbientMixerPopover() {
  const open = useStore(vaultStore, (s) => s.modal === 'ambient');
  const [levels, setLevels] = useState(getAmbientLevels);

  if (!open) return null;

  const updateLevel = (ch, val) => {
    const num = Number(val);
    setAmbientChannel(ch, num);
    setLevels(getAmbientLevels());
  };

  return (
    <div
      className="fixed inset-0 z-[65] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => vaultActions.setModal(null)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Ambient Focus Mixer"
        className="glass-strong hud-corners rounded-2xl w-full max-w-sm p-4 space-y-4 border border-violet-400/45"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-bold text-white">🎧 Ambient Focus Mixer</div>
            <div className="text-[10px] font-mono text-slate-400">Web Audio synth • auto-fades when timer finishes</div>
          </div>
          <button type="button" onClick={() => vaultActions.setModal(null)} className="btn !py-1 !px-2 text-xs cursor-pointer">✕</button>
        </div>

        <div className="space-y-3">
          {CHANNELS.map(([id, label, desc]) => (
            <div key={id} className="space-y-1">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-slate-200 font-semibold">{label}</span>
                <span className="text-cyan-300">{Math.round((levels[id] || 0) * 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={levels[id] || 0}
                onChange={(e) => updateLevel(id, e.target.value)}
                className="w-full accent-cyan-400 cursor-pointer"
              />
              <div className="text-[10px] text-slate-500">{desc}</div>
            </div>
          ))}
        </div>

        <div className="flex justify-between pt-2 border-t border-slate-800">
          <button
            type="button"
            onClick={() => {
              muteAllAmbient();
              setLevels(getAmbientLevels());
            }}
            className="btn !text-xs cursor-pointer"
          >
            Mute All
          </button>
          <button type="button" onClick={() => vaultActions.setModal(null)} className="btn btn-primary !text-xs cursor-pointer">
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
