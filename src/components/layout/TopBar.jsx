import React from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { timerStore, formatMMSS } from '../../store/timerStore.js';
import { settingsStore, updateSettings } from '../../services/settings.js';
import { getLevelFromXP, getRankName } from '../../lib/constants.js';

const SYNC_DOTS = {
  synced: 'bg-emerald-400',
  guest: 'bg-[#00f0ff]',
  syncing: 'bg-[#f5c451] animate-pulse',
  signedout: 'bg-slate-500',
  local: 'bg-[#f5c451]',
  error: 'bg-rose-400',
};

export function TopBar() {
  const profile = useStore(vaultStore, (s) => s.profile);
  const syncStatus = useStore(vaultStore, (s) => s.syncStatus);
  const curios = useStore(vaultStore, (s) => s.curios);
  const timer = useStore(timerStore, (s) => ({ remainingSec: s.remainingSec, running: s.running }));
  const geminiKey = useStore(settingsStore, (s) => s.geminiApiKey);
  const ui = useStore(settingsStore, (s) => s.ui);

  const lvl = getLevelFromXP(profile.xp);
  const xpIntoLevel = (profile.xp || 0) % 100;
  const drillable = curios.filter((c) => c.drillable !== false);
  const repaired = drillable.filter((c) => c.status === 'repaired').length;
  const integrityPct = drillable.length > 0 ? Math.round((repaired / drillable.length) * 100) : null;

  return (
    <header className="h-12 shrink-0 border-b border-slate-400/15 bg-void/95 backdrop-blur-md px-2.5 flex items-center justify-between gap-2 z-30">
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={() => updateSettings({ ui: { sidebarOpen: !ui.sidebarOpen } })}
          title="Toggle Vault Sidebar"
          className="btn !px-2 !py-1.5 cursor-pointer"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h10M4 18h16" />
          </svg>
        </button>

        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-md bg-abyss border border-cyan-400/45 flex items-center justify-center shrink-0 relative overflow-hidden">
            <span className="absolute inset-x-0 bottom-0 h-0.5 cyber-prism-bar" />
            <svg className="w-4 h-4 text-[#00f0ff]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M12 2l8.5 5v10L12 22l-8.5-5V7z" />
              <circle cx="12" cy="12" r="2.2" fill="#f5c451" stroke="none" />
            </svg>
          </div>
          <div className="min-w-0 hidden sm:block">
            <div className="text-[11px] font-bold tracking-[0.16em] text-slate-100 leading-none flex items-center gap-1.5">
              <span>CURIO TERMINAL</span>
              <span className="hidden md:inline text-[9px] font-mono px-1.5 py-0.5 rounded-sm bg-panel text-cyan-300 border border-cyan-400/30">
                999 // HERTA-OS
              </span>
            </div>
            <div className="text-[10px] font-mono tabular-nums text-slate-500 truncate mt-0.5">
              LV.{lvl} // {getRankName(lvl)}
            </div>
          </div>
        </div>

        <div className="hidden lg:flex items-center gap-2.5 ml-2 pl-3 border-l border-slate-400/15">
          <div className="w-24">
            <div className="flex justify-between text-[9px] font-mono tabular-nums text-slate-500 mb-0.5">
              <span>XP</span>
              <span className="text-cyan-300">{xpIntoLevel}/100</span>
            </div>
            <div className="h-1 rounded-xs bg-panel border border-slate-400/15 overflow-hidden">
              <div className="h-full cyber-prism-bar transition-all duration-300" style={{ width: `${xpIntoLevel}%` }} />
            </div>
          </div>
          <div className="px-2 py-1 rounded-sm bg-abyss border border-slate-400/15 text-[10px] font-mono tabular-nums">
            <span className="text-slate-500 mr-1.5">INT</span>
            <span className={integrityPct === null ? 'text-slate-400' : integrityPct >= 75 ? 'text-emerald-300' : 'text-[#f5c451]'}>
              {integrityPct === null ? '—' : `${integrityPct}%`}
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => vaultActions.setModal('account')}
          title="Firebase Cloud Sync & Account"
          className="btn !py-1.5 !px-2 cursor-pointer"
        >
          <span className={`w-1.5 h-1.5 rounded-full ${SYNC_DOTS[syncStatus.key] || 'bg-slate-400'}`} />
          <span className="hidden sm:inline uppercase text-[10px] tracking-wider">{syncStatus.label}</span>
        </button>

        <button
          type="button"
          onClick={() => vaultActions.setModal('timer')}
          title="Focus Sprint Timer"
          className="btn !py-1.5 !px-2 cursor-pointer tabular-nums"
        >
          <span className={`w-1.5 h-1.5 rounded-full ${timer.running ? 'bg-[#00f0ff] animate-pulse' : 'bg-slate-600'}`} />
          <span className="text-[11px]">{formatMMSS(timer.remainingSec)}</span>
        </button>

        <button
          type="button"
          onClick={() => vaultActions.setScratchpadOpen()}
          title="Blank-Sheet Scratchpad"
          className="btn !px-2 !py-1.5 cursor-pointer"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.4-9.4a2 2 0 112.8 2.8L12 15l-4 1 1-4 8.6-8.4z" />
          </svg>
        </button>

        <button
          type="button"
          onClick={() => vaultActions.toggleSound()}
          title={profile.soundEnabled ? 'Mute Terminal Audio' : 'Enable Terminal Audio (Muted by default)'}
          className={`btn !px-2 !py-1.5 cursor-pointer ${profile.soundEnabled ? '!text-cyan-300 !border-cyan-400/50' : '!text-slate-500'}`}
        >
          {profile.soundEnabled ? (
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zm4.5 3.5a5 5 0 010 7m3-9.5a9 9 0 010 12" />
            </svg>
          ) : (
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zm6 4l4 6m0-6l-4 6" />
            </svg>
          )}
        </button>

        <button
          type="button"
          onClick={() => vaultActions.setModal('settings')}
          title="Settings (Gemini BYOK & MQTT Broker)"
          className="btn !px-2 !py-1.5 relative cursor-pointer"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M10.3 4.3a1.7 1.7 0 013.4 0l.2 1a7 7 0 011.6.9l.9-.4a1.7 1.7 0 012.3 2.3l-.4.9a7 7 0 01.9 1.6l1 .2a1.7 1.7 0 010 3.4l-1 .2a7 7 0 01-.9 1.6l.4.9a1.7 1.7 0 01-2.3 2.3l-.9-.4a7 7 0 01-1.6.9l-.2 1a1.7 1.7 0 01-3.4 0l-.2-1a7 7 0 01-1.6-.9l-.9.4a1.7 1.7 0 01-2.3-2.3l.4-.9a7 7 0 01-.9-1.6l-1-.2a1.7 1.7 0 010-3.4l1-.2a7 7 0 01.9-1.6l-.4-.9a1.7 1.7 0 012.3-2.3l.9.4a7 7 0 011.6-.9l.2-1z" />
            <circle cx="12" cy="12" r="2.8" />
          </svg>
          {!geminiKey && <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-[#f5c451]" />}
        </button>

        <button
          type="button"
          onClick={() => updateSettings({ ui: { dockOpen: !ui.dockOpen } })}
          title="Toggle Herta AI Terminal"
          className={`btn !py-1.5 !px-2.5 cursor-pointer ${
            ui.dockOpen
              ? '!bg-[#130f24] !border-purple-400/50 !text-slate-100'
              : ''
          }`}
        >
          <span className="text-[#f5c451]">◈</span>
          <span className="hidden md:inline">Herta</span>
        </button>
      </div>
    </header>
  );
}
