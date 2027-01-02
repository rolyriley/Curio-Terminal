import React, { useEffect, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { shortcutStore, shortcutActions } from '../../store/shortcutStore.js';
import { formatKeyEventCombo } from '../../lib/shortcuts.js';

export function ShortcutModal() {
  const open = useStore(vaultStore, (s) => s.modal === 'shortcuts');
  const resolved = useStore(shortcutStore, (s) => s.resolved);
  const [rebindingId, setRebindingId] = useState(null);

  useEffect(() => {
    if (!open || !rebindingId) return undefined;
    const onKey = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRebindingId(null);
        return;
      }
      const combo = formatKeyEventCombo(e);
      if (!combo) return;
      shortcutActions.setOverride(rebindingId, combo);
      setRebindingId(null);
      vaultActions.toast(`Rebound shortcut to ${combo}.`, 'success');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, rebindingId]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[65] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => { setRebindingId(null); vaultActions.setModal(null); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard Shortcuts and Remapper"
        className="glass-strong hud-corners rounded-2xl w-full max-w-lg max-h-[82dvh] flex flex-col overflow-hidden border border-cyan-500/40"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-void/85">
          <div>
            <div className="text-sm font-bold text-white">⌨ Keyboard Shortcuts (?)</div>
            <div className="text-[10px] font-mono text-slate-400">Click any unlocked combo to rebind • Shift+Esc kill switch locked</div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                shortcutActions.resetAll();
                vaultActions.toast('Shortcuts reset to defaults.', 'info');
              }}
              className="btn !py-1 !text-[10px] cursor-pointer"
            >
              Reset
            </button>
            <button type="button" onClick={() => { setRebindingId(null); vaultActions.setModal(null); }} className="btn !py-1 !px-2 text-xs cursor-pointer">✕</button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
          {resolved.map((sc) => {
            const listening = rebindingId === sc.id;
            return (
              <div key={sc.id} className="p-2.5 rounded-xl bg-void border border-slate-800 flex items-center justify-between gap-2 text-xs font-mono">
                <span className="text-slate-200">{sc.label}</span>
                {sc.locked ? (
                  <span className="px-2 py-1 rounded bg-rose-950/50 border border-rose-500/40 text-rose-200 text-[10px]">
                    🔒 {sc.combo}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setRebindingId(listening ? null : sc.id)}
                    className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${listening ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100 animate-pulse' : 'border-slate-700 bg-abyss text-cyan-200 hover:border-cyan-400'}`}
                  >
                    {listening ? 'Press key combo…' : sc.combo}
                  </button>
                )}
              </div>
            );
          })}
          <div className="pt-2 mt-2 border-t border-slate-800 text-[10px] font-mono text-slate-400 space-y-1">
            <div><strong className="text-slate-200">Repair Speedrun:</strong> Space flip/cloze • 1–4 SM-2 grade • D scratchpad • H ask Herta why</div>
            <div><strong className="text-slate-200">Scratchpad Pro:</strong> F fullscreen • Hold Shift for straight lines/shapes</div>
          </div>
        </div>
      </div>
    </div>
  );
}
