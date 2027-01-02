import React, { useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { mqttStore, mqttActions } from '../../store/mqttStore.js';
import { sandboxStore, sandboxActions } from '../../store/sandboxStore.js';
import { timerStore, formatMMSS } from '../../store/timerStore.js';
import { settingsStore, updateSettings, toggleLocalLabMode } from '../../services/settings.js';
import { isCurioDue } from '../../lib/sm2.js';

const MORE_ITEMS = [
  { id: 'forge', icon: '+', label: 'Forge Curio', action: () => vaultActions.setCenterTab('forge') },
  { id: 'desmos', icon: '📈', label: 'Desmos Lab', action: () => vaultActions.setCenterTab('desmos') },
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
  const localLabEnabled = useStore(settingsStore, (s) => Boolean(s.localLab?.enabled));
  const theme = useStore(settingsStore, (s) => s.theme || 'default');
  const mqttHalted = useStore(mqttStore, (s) => s.halted);
  const mqttStatus = useStore(mqttStore, (s) => s.status);
  const sandboxActive = useStore(sandboxStore, (s) => s.active);
  const timer = useStore(timerStore, (s) => ({
    remainingSec: s.remainingSec,
    running: s.running,
  }));
  const [moreOpen, setMoreOpen] = useState(false);

  const dueCount = curios.filter((c) => isCurioDue(c)).length;

  const goTab = (tab) => {
    setMoreOpen(false);
    updateSettings({ ui: { dockOpen: false } });
    vaultActions.setCenterTab(tab);
  };

  const handleToggleLocalLab = () => {
    const nextEnabled = !localLabEnabled;
    if (mqttStatus === 'connected' || mqttStatus === 'connecting') {
      mqttActions.disconnect();
    }
    const nextSettings = toggleLocalLabMode(nextEnabled);
    vaultActions.toast(
      nextEnabled
        ? `Local Lab Mode ON → ${nextSettings.localLab.llmModel} & ${nextSettings.localLab.mqttUrl}`
        : 'Local Lab Mode OFF — restored cloud MQTT & LLM endpoints.',
      nextEnabled ? 'success' : 'info',
    );
  };

  const handleCycleTheme = () => {
    const order = ['default', 'amber', 'daylight'];
    const next = order[(order.indexOf(theme) + 1) % order.length];
    updateSettings({ theme: next });
    const names = { default: 'Herta Terminal', amber: 'Warm Amber Night', daylight: 'High-Contrast Daylight' };
    vaultActions.toast(`Theme: ${names[next]}`, 'info');
  };

  return (
    <>
      {moreOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="w-full glass-strong border-t border-violet-500/40 rounded-t-2xl p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] space-y-2.5 max-h-[80dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-mono font-bold text-cyan-300">More Modules &amp; Tools</span>
              <button type="button" onClick={() => setMoreOpen(false)} className="btn !py-1 !px-2.5 text-xs">✕</button>
            </div>

            <div className="space-y-1.5">
              <div className="px-1 text-[10px] font-mono uppercase tracking-wider text-slate-400">
                Quick Controls &amp; Safety
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => mqttActions.triggerEmergencyHalt('Mobile More Drawer HALT')}
                  className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-mono font-extrabold cursor-pointer ${
                    mqttHalted
                      ? 'bg-rose-700 border-rose-300 text-white animate-pulse'
                      : 'bg-rose-600/85 hover:bg-rose-500 border-rose-400/70 text-white'
                  }`}
                >
                  ■ HALT
                </button>
                {mqttHalted && (
                  <button
                    type="button"
                    onClick={() => mqttActions.resetHaltLatch()}
                    className="min-h-[44px] px-3 py-2 rounded-xl border border-amber-400/60 bg-amber-500/15 text-amber-200 text-xs font-mono font-bold cursor-pointer"
                  >
                    ↺ Reset HALT
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleToggleLocalLab}
                  className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-mono cursor-pointer ${
                    localLabEnabled
                      ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                      : 'bg-void border-slate-800 text-slate-200'
                  }`}
                >
                  {localLabEnabled ? '● Local Lab' : '○ Local Lab'}
                </button>
                <button
                  type="button"
                  onClick={() => sandboxActions.toggleSandbox()}
                  className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-mono cursor-pointer ${
                    sandboxActive
                      ? 'border-amber-400/75 bg-amber-500/20 text-amber-200'
                      : 'bg-void border-slate-800 text-slate-200'
                  }`}
                >
                  {sandboxActive ? '◉ Sandbox' : '◌ Sandbox'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    vaultActions.setModal('timer');
                  }}
                  className="min-h-[44px] px-3 py-2 rounded-xl border bg-void border-slate-800 text-xs font-mono text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <span className={`w-2 h-2 rounded-full ${timer.running ? 'bg-cyan-400 animate-pulse' : 'bg-slate-600'}`} />
                  <span>⏱ Timer {formatMMSS(timer.remainingSec)}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    vaultActions.setScratchpadOpen(true);
                  }}
                  className="min-h-[44px] px-3 py-2 rounded-xl border bg-void border-slate-800 text-xs font-mono text-slate-200 cursor-pointer"
                >
                  ✎ Scratchpad
                </button>
                <button
                  type="button"
                  onClick={handleCycleTheme}
                  className="min-h-[44px] px-3 py-2 rounded-xl border bg-void border-slate-800 text-xs font-mono text-slate-200 cursor-pointer"
                >
                  ◐ Theme ({theme})
                </button>
              </div>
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
        data-surface="header"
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
