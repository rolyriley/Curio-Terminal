import React, { useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { settingsStore, updateSettings } from '../../services/settings.js';
import { isCurioDue } from '../../lib/sm2.js';

const MORE_ITEMS = [
  { id: 'forge', icon: '+', label: 'Forge Curio', action: () => vaultActions.setCenterTab('forge') },
  { id: 'analytics', icon: '📊', label: 'Analytics & Papers', action: () => vaultActions.setCenterTab('analytics') },
  { id: 'lab', icon: '🧊', label: '3D Lab', action: () => vaultActions.setCenterTab('lab') },
  { id: 'telemetry', icon: '📡', label: 'Telemetry & Bench', action: () => vaultActions.setCenterTab('telemetry') },
  { id: 'kanban', icon: '▦', label: 'Kanban', action: () => vaultActions.setCenterTab('kanban') },
  { id: 'hub', icon: '⚙', label: 'Hub', action: () => vaultActions.setCenterTab('hub') },
  { id: 'formulas', icon: '∑', label: 'Formulas & Mr', action: () => vaultActions.setModal('formulas') },
  { id: 'calc', icon: '🧮', label: 'Calc & Logic', action: () => vaultActions.setModal('calculator') },
  { id: 'parts', icon: '🔩', label: 'Parts Bin', action: () => vaultActions.setModal('parts-bin') },
  { id: 'inbox', icon: '📥', label: 'Scratch Inbox', action: () => vaultActions.setModal('scratch-inbox') },
  { id: 'code', icon: '</>', label: 'Code Pad', action: () => vaultActions.setModal('code-pad') },
  { id: 'ambient', icon: '🎧', label: 'Ambient Audio', action: () => vaultActions.setModal('ambient') },
  { id: 'trash', icon: '🗑', label: 'Trash Bin', action: () => vaultActions.setModal('trash') },
  { id: 'shortcuts', icon: '⌨', label: 'Shortcuts', action: () => vaultActions.setModal('shortcuts') },
  { id: 'deck', icon: '🖥', label: 'Curio Deck', action: () => vaultActions.openDeck() },
  { id: 'settings', icon: '🛠', label: 'Settings', action: () => vaultActions.setModal('settings') },
];

export function MobileBottomNav() {
  const centerTab = useStore(vaultStore, (s) => s.centerTab);
  const curios = useStore(vaultStore, (s) => s.curios);
  const dockOpen = useStore(settingsStore, (s) => s.ui.dockOpen);
  const [moreOpen, setMoreOpen] = useState(false);

  const dueCount = curios.filter((c) => isCurioDue(c)).length;

  const goTab = (tab) => {
    setMoreOpen(false);
    updateSettings({ ui: { dockOpen: false } });
    vaultActions.setCenterTab(tab);
  };

  return (
    <>
      {moreOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="w-full glass-strong border-t border-violet-500/40 rounded-t-2xl p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] space-y-2.5 max-h-[75dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-mono font-bold text-cyan-300">More Modules &amp; Tools</span>
              <button type="button" onClick={() => setMoreOpen(false)} className="btn !py-1 !px-2.5 text-xs">✕</button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {MORE_ITEMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    item.action();
                  }}
                  className="min-h-[54px] p-2 rounded-xl bg-void border border-slate-800 hover:border-cyan-400/50 flex flex-col items-center justify-center gap-1 text-[10px] font-mono text-slate-200 cursor-pointer"
                >
                  <span className="text-base leading-none">{item.icon}</span>
                  <span className="truncate max-w-full">{item.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <nav
        aria-label="Mobile navigation"
        className="md:hidden shrink-0 border-t border-violet-500/30 bg-abyss/95 backdrop-blur-md grid grid-cols-5 gap-1 px-1.5 pt-1 pb-[calc(0.35rem+env(safe-area-inset-bottom))] z-40"
      >
        <button
          type="button"
          onClick={() => goTab('repair')}
          className={`min-h-[48px] rounded-xl text-[10px] font-mono flex flex-col items-center justify-center gap-0.5 cursor-pointer ${!dockOpen && centerTab === 'repair' ? 'chip-active border' : 'text-slate-300'}`}
        >
          <span className="text-sm leading-none">⚡</span>
          <span>Repair{dueCount > 0 ? `(${dueCount})` : ''}</span>
        </button>
        <button
          type="button"
          onClick={() => goTab('vault')}
          className={`min-h-[48px] rounded-xl text-[10px] font-mono flex flex-col items-center justify-center gap-0.5 cursor-pointer ${!dockOpen && centerTab === 'vault' ? 'chip-active border' : 'text-slate-300'}`}
        >
          <span className="text-sm leading-none">◈</span>
          <span>Vault</span>
        </button>
        <button
          type="button"
          onClick={() => goTab('graph')}
          className={`min-h-[48px] rounded-xl text-[10px] font-mono flex flex-col items-center justify-center gap-0.5 cursor-pointer ${!dockOpen && centerTab === 'graph' ? 'chip-active border' : 'text-slate-300'}`}
        >
          <span className="text-sm leading-none">🕸</span>
          <span>Graph</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setMoreOpen(false);
            updateSettings({ ui: { dockOpen: !dockOpen } });
          }}
          className={`min-h-[48px] rounded-xl text-[10px] font-mono flex flex-col items-center justify-center gap-0.5 cursor-pointer ${dockOpen ? 'chip-active border text-violet-100' : 'text-violet-200'}`}
        >
          <span className="text-sm leading-none">◈</span>
          <span>Herta</span>
        </button>
        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          className={`min-h-[48px] rounded-xl text-[10px] font-mono flex flex-col items-center justify-center gap-0.5 cursor-pointer ${moreOpen ? 'chip-active border' : 'text-slate-300'}`}
        >
          <span className="text-sm leading-none">☰</span>
          <span>More</span>
        </button>
      </nav>
    </>
  );
}
