import React from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { timerStore, formatMMSS } from '../../store/timerStore.js';
import { inboxStore } from '../../store/inboxStore.js';
import { sandboxStore, sandboxActions } from '../../store/sandboxStore.js';
import { offlineQueueStore, offlineQueue } from '../../services/offlineQueue.js';
import { mqttStore, mqttActions } from '../../store/mqttStore.js';
import { HARDWARE_ESTOP_DISCLAIMER } from '../../lib/hardwareSafety.js';
import {
  settingsStore,
  updateSettings,
  hasAnyConfiguredProvider,
  toggleLocalLabMode,
  setWorkspacePreset,
} from '../../services/settings.js';
import { getLevelFromXP, getRankName } from '../../lib/constants.js';

const SYNC_DOTS = {
  synced: 'bg-emerald-400',
  guest: 'bg-cyan-400',
  syncing: 'bg-amber-400 animate-pulse',
  signedout: 'bg-slate-500',
  local: 'bg-amber-400',
  error: 'bg-rose-400',
  offline: 'bg-rose-400',
};

const PRESET_OPTIONS = [
  { id: 'exam', label: 'Exam' },
  { id: 'workbench', label: 'Bench' },
  { id: 'commute', label: 'Commute' },
];

export function TopBar() {
  const profile = useStore(vaultStore, (s) => s.profile);
  const syncStatus = useStore(vaultStore, (s) => s.syncStatus);
  const centerTab = useStore(vaultStore, (s) => s.centerTab);
  const offlineState = useStore(offlineQueueStore);
  const curios = useStore(vaultStore, (s) => s.curios);
  const pendingInbox = useStore(inboxStore, (s) => s.items.filter((it) => it.status === 'pending').length);
  const sandboxActive = useStore(sandboxStore, (s) => s.active);
  const mqttHalted = useStore(mqttStore, (s) => s.halted);
  const mqttStatus = useStore(mqttStore, (s) => s.status);
  const mqttArmed = useStore(mqttStore, (s) => s.armed);
  const timer = useStore(timerStore, (s) => ({
    mode: s.mode,
    remainingSec: s.remainingSec,
    running: s.running,
    examCurrentQ: s.examCurrentQ,
    examTotalQuestions: s.examTotalQuestions,
  }));
  const hasAnyKey = useStore(settingsStore, (s) => hasAnyConfiguredProvider(s));
  const localLabEnabled = useStore(settingsStore, (s) => Boolean(s.localLab?.enabled));
  const workspacePreset = useStore(settingsStore, (s) => s.workspacePreset || 'workbench');
  const ui = useStore(settingsStore, (s) => s.ui);

  const lvl = getLevelFromXP(profile.xp);
  const xpIntoLevel = (profile.xp || 0) % 100;
  const drillable = curios.filter((c) => c.drillable !== false);
  const repaired = drillable.filter((c) => c.status === 'repaired').length;
  const integrityPct = drillable.length > 0 ? Math.round((repaired / drillable.length) * 100) : null;

  const pillDot = offlineState.syncing
    ? SYNC_DOTS.syncing
    : !offlineState.online
      ? SYNC_DOTS.offline
      : offlineState.pendingCount > 0
        ? 'bg-amber-400'
        : (SYNC_DOTS[syncStatus.key] || 'bg-slate-400');
  const pillLabel = offlineState.syncing
    ? 'Syncing…'
    : !offlineState.online
      ? `Offline${offlineState.pendingCount > 0 ? ` · ${offlineState.pendingCount} queued` : ''}`
      : offlineState.pendingCount > 0
        ? `Queued · ${offlineState.pendingCount}`
        : syncStatus.label;

  const showHalt = workspacePreset !== 'exam' || mqttStatus === 'connected' || mqttArmed || mqttHalted;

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

  const handlePresetSwitch = (preset) => {
    setWorkspacePreset(preset);
    if (preset === 'exam' && (centerTab === 'lab' || centerTab === 'telemetry')) {
      vaultActions.setCenterTab('repair');
    } else if (preset === 'commute') {
      updateSettings({ ui: { sidebarOpen: false } });
    }
  };

  return (
    <header data-surface="header" className={`w-full max-w-[100vw] box-border min-h-14 shrink-0 border-b backdrop-blur-md px-2 sm:px-3 pt-[env(safe-area-inset-top)] flex items-center justify-between gap-2 z-30 overflow-hidden ${
      sandboxActive ? 'border-amber-400/60 bg-amber-950/20' : 'border-violet-500/20 bg-void/90'
    }`}>
      <div className="flex items-center gap-2 min-w-0 shrink-0 md:shrink">
        <button
          type="button"
          onClick={() => updateSettings({ ui: { sidebarOpen: !ui.sidebarOpen } })}
          title="Toggle Vault Sidebar"
          aria-label="Toggle Menu"
          className="btn !px-2 !py-1.5 min-w-[40px] min-h-[40px] md:min-w-0 md:min-h-0 shrink-0 cursor-pointer"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h10M4 18h16" />
          </svg>
        </button>

        {/* Mobile-only compact status / brand badge in normal flex flow */}
        {mqttHalted ? (
          <button
            type="button"
            onClick={() => vaultActions.setCenterTab('telemetry')}
            title={`Software Emergency HALT latched. ${HARDWARE_ESTOP_DISCLAIMER}`}
            className="md:hidden shrink-0 px-2 py-1 rounded-lg text-xs font-mono font-extrabold bg-rose-700 border border-rose-300 text-white animate-pulse cursor-pointer"
          >
            HALTED
          </button>
        ) : mqttArmed ? (
          <button
            type="button"
            onClick={() => mqttActions.triggerEmergencyHalt('Mobile TopBar ARMED HALT')}
            title={`Motion ARMED — tap to HALT. ${HARDWARE_ESTOP_DISCLAIMER}`}
            className="md:hidden shrink-0 px-2 py-1 rounded-lg text-xs font-mono font-extrabold bg-amber-600/90 border border-amber-300 text-white cursor-pointer"
          >
            ARMED
          </button>
        ) : (
          <div className="md:hidden flex items-center gap-1.5 shrink-0 px-2 py-1 rounded-lg bg-abyss/80 border border-violet-500/35 text-xs font-mono font-extrabold tracking-wider text-white">
            <span className="text-cyan-300 leading-none">◈</span>
            <span>CURIO</span>
          </div>
        )}

        <div className="hidden md:flex items-center gap-2 min-w-0">
          <div data-brand-icon="true" className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-600/35 to-cyan-500/25 border border-violet-400/50 flex items-center justify-center shrink-0 glow-violet">
            <svg className="w-5 h-5 text-cyan-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M12 2l8.5 5v10L12 22l-8.5-5V7z" />
              <circle cx="12" cy="12" r="2.6" fill="currentColor" />
            </svg>
          </div>
          <div className="min-w-0 block">
            <div className="text-xs font-extrabold tracking-widest text-white leading-none flex items-center gap-1.5">
              <span>CURIO TERMINAL</span>
              <span className="hidden xl:inline text-[9px] font-mono px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 border border-violet-500/35">
                HERTA-OS
              </span>
            </div>
            <div className="text-[10px] font-mono text-slate-400 truncate mt-0.5">
              LV.{lvl} // {getRankName(lvl)}
            </div>
          </div>
        </div>

        {/* 3-Way Workspace Preset Switcher */}
        <div data-preset-group="true" className="hidden md:flex items-center bg-abyss/90 rounded-lg p-0.5 border border-slate-800 ml-1 shrink-0 text-[10px] font-mono">
          {PRESET_OPTIONS.map((p) => (
            <button
              key={p.id}
              type="button"
              data-active-preset={workspacePreset === p.id ? 'true' : undefined}
              onClick={() => handlePresetSwitch(p.id)}
              className={`px-2 py-1 rounded-md cursor-pointer transition-colors ${
                workspacePreset === p.id
                  ? 'bg-violet-500/25 text-white border border-violet-400/50'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="hidden 2xl:flex items-center gap-2 ml-2 pl-3 border-l border-slate-800/80">
          <div className="w-20">
            <div className="flex justify-between text-[9px] font-mono text-slate-400 mb-0.5">
              <span>XP</span>
              <span className="text-violet-300">{xpIntoLevel}/100</span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-violet-500 to-cyan-400 transition-all duration-300"
                style={{ width: `${xpIntoLevel}%` }}
              />
            </div>
          </div>
          <div className="px-2 py-1 rounded-lg bg-abyss/80 border border-slate-800 text-[10px] font-mono">
            <span className="text-slate-500 mr-1">INT</span>
            <span className={integrityPct === null ? 'text-slate-400' : integrityPct >= 75 ? 'text-emerald-300' : 'text-amber-300'}>
              {integrityPct === null ? '—' : `${integrityPct}%`}
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        {showHalt && (
          <button
            type="button"
            onClick={() => mqttActions.triggerEmergencyHalt('TopBar HALT button')}
            title={`Software Emergency HALT (Shift+Esc). ${HARDWARE_ESTOP_DISCLAIMER}`}
            className={`btn !px-2 !py-1.5 cursor-pointer !text-[10px] font-extrabold hidden md:inline-flex ${
              mqttHalted
                ? '!bg-rose-700 !border-rose-300 !text-white animate-pulse'
                : '!bg-rose-600/85 hover:!bg-rose-500 !border-rose-400/70 !text-white'
            }`}
          >
            {mqttHalted ? 'HALTED' : 'HALT'}
          </button>
        )}

        <button
          type="button"
          onClick={handleToggleLocalLab}
          title="1-Click Local Lab Mode (switch MQTT & LLM to Ubuntu/Tailscale endpoints)"
          className={`btn !px-2 !py-1.5 cursor-pointer !text-[10px] hidden md:inline-flex ${
            localLabEnabled
              ? '!border-emerald-400/70 !bg-emerald-500/20 !text-emerald-200'
              : '!text-slate-400'
          }`}
        >
          <span>{localLabEnabled ? '● Local Lab' : '○ Local Lab'}</span>
        </button>

        {workspacePreset !== 'exam' && (
          <button
            type="button"
            onClick={() => vaultActions.setModal('parts-bin')}
            title="Parts Bin & Salvage Inventory"
            className="btn !px-2 !py-1.5 cursor-pointer !text-[10px] hidden lg:inline-flex"
          >
            <span>Parts</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => sandboxActions.toggleSandbox()}
          title="Zero-Trace Sandbox (ephemeral RAM-only chat, scratchpad & graph nodes)"
          className={`btn !px-2 !py-1.5 cursor-pointer !text-[10px] hidden md:inline-flex ${
            sandboxActive ? '!border-amber-400/75 !bg-amber-500/20 !text-amber-200' : '!text-slate-400'
          }`}
        >
          <span>{sandboxActive ? '◉ Sandbox' : '◌ Sandbox'}</span>
        </button>

        <button
          type="button"
          onClick={() => vaultActions.setModal('command-palette')}
          title="Command Palette (Ctrl+K / Cmd+K)"
          aria-label="Open Command Palette"
          className="btn !px-2 !py-1.5 min-w-[40px] min-h-[40px] md:min-w-0 md:min-h-0 shrink-0 cursor-pointer !text-cyan-200 !border-violet-500/35 hover:!border-cyan-400/60"
        >
          <span className="md:hidden text-sm leading-none" aria-hidden="true">🔍</span>
          <span className="hidden md:inline text-[11px] font-mono">⌘K</span>
        </button>

        <button
          type="button"
          data-sync-state={!offlineState.syncing && offlineState.online && offlineState.pendingCount === 0 && syncStatus.key === 'synced' ? 'synced' : undefined}
          onClick={() => {
            if (offlineState.online && offlineState.pendingCount > 0) offlineQueue.flush();
            else vaultActions.setModal('account');
          }}
          title={offlineState.pendingCount > 0 ? 'Click to retry queued offline sync writes' : 'Firebase Cloud Sync & Account'}
          aria-label="Sync status and account"
          className="btn !py-1.5 !px-2 md:!px-3 min-w-[40px] min-h-[40px] md:min-w-0 md:min-h-0 shrink-0 cursor-pointer"
        >
          <span className={`w-2.5 h-2.5 md:w-2 md:h-2 rounded-full ${pillDot}`} />
          <span className="hidden md:inline">{pillLabel}</span>
        </button>

        <button
          type="button"
          onClick={() => vaultActions.setModal('scratch-inbox')}
          title="Scratch Inbox (Alt+N)"
          aria-label="Open Scratch Inbox"
          className="btn !px-2 !py-1.5 relative cursor-pointer hidden md:inline-flex"
        >
          <span className="text-[11px]">📥</span>
          {pendingInbox > 0 && (
            <span className="absolute -top-1 -right-1 min-w-3.5 h-3.5 px-0.5 rounded-full bg-amber-500 text-void text-[8px] font-mono font-bold leading-none flex items-center justify-center border border-void">
              {pendingInbox}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => vaultActions.setModal('timer')}
          title={timer.mode === 'exam' ? 'Exam Pace Timer' : 'Focus Sprint Timer'}
          className="btn !py-1.5 !px-2 sm:!px-3 cursor-pointer hidden md:inline-flex"
        >
          <span className={`w-2 h-2 rounded-full ${timer.running ? 'bg-cyan-400 animate-pulse' : 'bg-slate-600'}`} />
          <span>
            {timer.mode === 'exam' ? `Q${timer.examCurrentQ}/${timer.examTotalQuestions} • ` : ''}
            {formatMMSS(timer.remainingSec)}
          </span>
        </button>

        <button
          type="button"
          onClick={() => vaultActions.setScratchpadOpen()}
          title="Blank-Sheet Scratchpad"
          className="btn !px-2 !py-1.5 cursor-pointer hidden md:inline-flex"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.4-9.4a2 2 0 112.8 2.8L12 15l-4 1 1-4 8.6-8.4z" />
          </svg>
        </button>

        <button
          type="button"
          onClick={() => vaultActions.toggleSound()}
          title={profile.soundEnabled ? 'Mute Terminal Audio' : 'Enable Terminal Audio (Muted by default)'}
          className={`btn !px-2 !py-1.5 cursor-pointer hidden md:inline-flex ${profile.soundEnabled ? '!text-cyan-300 !border-cyan-500/45' : '!text-slate-500'}`}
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
          onClick={() => {
            const cur = settingsStore.getState().theme || 'default';
            const order = ['default', 'amber', 'daylight'];
            const next = order[(order.indexOf(cur) + 1) % order.length];
            updateSettings({ theme: next });
            const names = { default: 'Herta Terminal', amber: 'Warm Amber Night', daylight: 'High-Contrast Daylight' };
            vaultActions.toast(`Theme: ${names[next]}`, 'info');
          }}
          title="Switch Eye-Care Theme (Default / Warm Amber / Daylight)"
          className="btn !px-2 !py-1.5 cursor-pointer hidden lg:inline-flex"
        >
          <span className="text-[11px]">◐</span>
        </button>

        <button
          type="button"
          onClick={() => vaultActions.setModal('ambient')}
          title="Ambient Focus Mixer (Brown / Pink / Soft Rain)"
          className="btn !px-2 !py-1.5 cursor-pointer hidden lg:inline-flex"
        >
          <span className="text-[11px]">🎧</span>
        </button>

        <button
          type="button"
          onClick={() => vaultActions.setModal('trash')}
          title="Trash Bin (Restore soft-deleted items)"
          className="btn !px-2 !py-1.5 cursor-pointer hidden lg:inline-flex"
        >
          <span className="text-[11px]">🗑</span>
        </button>

        <button
          type="button"
          onClick={() => vaultActions.setModal('shortcuts')}
          title="Keyboard Shortcuts (?)"
          className="btn !px-2 !py-1.5 cursor-pointer hidden lg:inline-flex text-[11px] font-mono"
        >
          ?
        </button>

        <button
          type="button"
          onClick={() => vaultActions.setModal('settings')}
          title="Settings (LLM Providers, Failover & MQTT)"
          aria-label="Open Settings"
          className="btn !px-2 !py-1.5 min-w-[40px] min-h-[40px] md:min-w-0 md:min-h-0 shrink-0 relative cursor-pointer"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M10.3 4.3a1.7 1.7 0 013.4 0l.2 1a7 7 0 011.6.9l.9-.4a1.7 1.7 0 012.3 2.3l-.4.9a7 7 0 01.9 1.6l1 .2a1.7 1.7 0 010 3.4l-1 .2a7 7 0 01-.9 1.6l.4.9a1.7 1.7 0 01-2.3 2.3l-.9-.4a7 7 0 01-1.6.9l-.2 1a1.7 1.7 0 01-3.4 0l-.2-1a7 7 0 01-1.6-.9l-.9.4a1.7 1.7 0 01-2.3-2.3l.4-.9a7 7 0 01-.9-1.6l-1-.2a1.7 1.7 0 010-3.4l1-.2a7 7 0 01.9-1.6l-.4-.9a1.7 1.7 0 012.3-2.3l.9.4a7 7 0 011.6-.9l.2-1z" />
            <circle cx="12" cy="12" r="2.8" />
          </svg>
          {!hasAnyKey && <span className="absolute top-1 right-1 md:-top-0.5 md:-right-0.5 w-2 h-2 rounded-full bg-amber-400" />}
        </button>

        <button
          type="button"
          onClick={() => updateSettings({ ui: { dockOpen: !ui.dockOpen } })}
          title="Toggle Herta AI Terminal"
          className={`btn !py-1.5 cursor-pointer hidden md:inline-flex ${ui.dockOpen ? 'chip-active' : ''}`}
        >
          <span className="text-violet-300">◈</span>
          <span className="hidden md:inline">Herta</span>
        </button>
      </div>
    </header>
  );
}
