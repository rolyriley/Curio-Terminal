import React, { useRef } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { sandboxStore, sandboxActions } from '../../store/sandboxStore.js';
import { SymbolBar } from '../common/SymbolBar.jsx';

export function ScratchpadDrawer() {
  const open = useStore(vaultStore, (s) => s.scratchpadOpen);
  const sandboxActive = useStore(sandboxStore, (s) => s.active);
  const vaultText = useStore(vaultStore, (s) => s.profile.scratchpad);
  const sandboxText = useStore(sandboxStore, (s) => s.scratchpad);
  const taRef = useRef(null);

  if (!open) return null;

  const text = sandboxActive ? sandboxText : vaultText;
  const setText = (next) => {
    if (sandboxActive) sandboxActions.setScratchpad(next);
    else vaultActions.updateScratchpad(next);
  };

  const insertSym = (sym) => {
    const el = taRef.current;
    if (!el) return;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const next = el.value.slice(0, start) + sym + el.value.slice(end);
    setText(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + sym.length, start + sym.length);
    });
  };

  const handlePromoteToForge = () => {
    if (!sandboxActive) {
      vaultActions.scratchpadToForge();
      return;
    }
    const clean = (sandboxText || '').trim();
    const lines = clean.split('\n').filter(Boolean);
    vaultStore.setState({
      scratchpadOpen: false,
      editingCurioId: null,
      forgeDraft: clean ? { title: (lines[0] || '').slice(0, 70), lore: clean } : null,
      centerTab: 'forge',
    });
  };

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/55 backdrop-blur-xs" onClick={() => vaultActions.setScratchpadOpen(false)} />
      <div className={`fixed inset-y-0 right-0 z-50 w-full max-w-md glass-strong flex flex-col p-4 gap-3 animate-in ${sandboxActive ? 'border-l-2 border-dashed border-amber-400/70' : 'border-l border-violet-500/35'}`}>
        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
          <div>
            <span className={`hud-label ${sandboxActive ? '!text-amber-300' : ''}`}>
              {sandboxActive ? 'Zero-Trace Sandbox (Memory Only)' : 'Synced Notes'}
            </span>
            <h2 className="text-base font-extrabold text-white">Blank-Sheet Scratchpad</h2>
          </div>
          <button type="button" onClick={() => vaultActions.setScratchpadOpen(false)} className="btn !px-2.5 !py-1 cursor-pointer">✕</button>
        </div>

        <SymbolBar onInsert={insertSym} />

        <textarea
          ref={taRef}
          autoFocus
          value={text || ''}
          onChange={(e) => setText(e.target.value)}
          placeholder={sandboxActive ? 'Ephemeral notes — wiped on Sandbox exit unless promoted...' : 'Dump equations, derivations, pinouts, or rough thoughts. Auto-syncs to cloud...'}
          className="input-hud flex-1 font-mono text-xs resize-none"
        />

        <div className="grid grid-cols-3 gap-2">
          <button type="button" onClick={() => setText('')} className="btn btn-danger cursor-pointer">Clear</button>
          <button
            type="button"
            disabled={sandboxActive}
            title={sandboxActive ? 'Disabled in Zero-Trace Sandbox' : 'Send to Curiosity Queue'}
            onClick={() => vaultActions.scratchpadToQueue()}
            className="btn cursor-pointer"
          >
            → Queue
          </button>
          <button type="button" onClick={handlePromoteToForge} className="btn btn-primary cursor-pointer">
            {sandboxActive ? 'Promote →' : '→ Forge'}
          </button>
        </div>
      </div>
    </>
  );
}
