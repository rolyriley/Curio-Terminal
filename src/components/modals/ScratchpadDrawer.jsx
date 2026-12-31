import React, { useRef } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { SymbolBar } from '../common/SymbolBar.jsx';

export function ScratchpadDrawer() {
  const open = useStore(vaultStore, (s) => s.scratchpadOpen);
  const text = useStore(vaultStore, (s) => s.profile.scratchpad);
  const taRef = useRef(null);

  if (!open) return null;

  const insertSym = (sym) => {
    const el = taRef.current;
    if (!el) return;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const next = el.value.slice(0, start) + sym + el.value.slice(end);
    vaultActions.updateScratchpad(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + sym.length, start + sym.length);
    });
  };

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/55 backdrop-blur-xs" onClick={() => vaultActions.setScratchpadOpen(false)} />
      <div className="fixed inset-y-0 right-0 z-50 w-full max-w-md glass-strong border-l border-violet-500/35 flex flex-col p-4 gap-3 animate-in">
        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
          <div>
            <span className="hud-label">Synced Notes</span>
            <h2 className="text-base font-extrabold text-white">Blank-Sheet Scratchpad</h2>
          </div>
          <button type="button" onClick={() => vaultActions.setScratchpadOpen(false)} className="btn !px-2.5 !py-1 cursor-pointer">✕</button>
        </div>

        <SymbolBar onInsert={insertSym} />

        <textarea
          ref={taRef}
          autoFocus
          value={text || ''}
          onChange={(e) => vaultActions.updateScratchpad(e.target.value)}
          placeholder="Dump equations, derivations, pinouts, or rough thoughts. Auto-syncs to cloud..."
          className="input-hud flex-1 font-mono text-xs resize-none"
        />

        <div className="grid grid-cols-3 gap-2">
          <button type="button" onClick={() => vaultActions.updateScratchpad('')} className="btn btn-danger cursor-pointer">Clear</button>
          <button type="button" onClick={() => vaultActions.scratchpadToQueue()} className="btn cursor-pointer">→ Queue</button>
          <button type="button" onClick={() => vaultActions.scratchpadToForge()} className="btn btn-primary cursor-pointer">→ Forge</button>
        </div>
      </div>
    </>
  );
}
