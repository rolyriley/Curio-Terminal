import React from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { settingsStore, updateSettings } from '../../services/settings.js';
import { KnowledgeGraphView } from '../graph/KnowledgeGraphView.jsx';
import { VaultView } from '../vault/VaultView.jsx';
import { RepairView } from '../repair/RepairView.jsx';
import { ForgeView } from '../forge/ForgeView.jsx';
import { HubView } from '../hub/HubView.jsx';
import { HologramLabView } from '../lab/HologramLabView.jsx';
import { TelemetryView } from '../telemetry/TelemetryView.jsx';
import { AnalyticsView } from '../analytics/AnalyticsView.jsx';
import { KanbanView } from '../workshop/KanbanView.jsx';
import { labStore, labActions } from '../../store/labStore.js';
import { isCurioDue } from '../../lib/sm2.js';

const COMMAND_TABS = [
  { id: 'graph', label: 'Knowledge Graph', icon: '🕸' },
  { id: 'lab', label: '3D Hologram Lab', icon: '🧊' },
  { id: 'telemetry', label: 'Hardware Telemetry', icon: '📡' },
];

const OPS_TABS = [
  { id: 'vault', label: 'Vault', icon: '◈' },
  { id: 'repair', label: 'Repair', icon: '⚡' },
  { id: 'forge', label: 'Forge', icon: '+' },
  { id: 'analytics', label: 'Analytics', icon: '📊' },
  { id: 'kanban', label: 'Kanban', icon: '▦' },
  { id: 'hub', label: 'Hub', icon: '⚙' },
];

export function CenterStage() {
  const centerTab = useStore(vaultStore, (s) => s.centerTab);
  const curios = useStore(vaultStore, (s) => s.curios);
  const editingCurioId = useStore(vaultStore, (s) => s.editingCurioId);
  const savedModels = useStore(labStore, (s) => s.savedModels);
  const workspacePreset = useStore(settingsStore, (s) => s.workspacePreset || 'workbench');

  const dueCount = curios.filter((c) => isCurioDue(c)).length;
  const visibleCommandTabs = workspacePreset === 'exam'
    ? COMMAND_TABS.filter((t) => t.id === 'graph')
    : COMMAND_TABS;
  const effectiveTab = (workspacePreset === 'exam' && (centerTab === 'lab' || centerTab === 'telemetry'))
    ? 'repair'
    : centerTab;

  const renderTabBtn = (t, badge = null) => {
    const active = effectiveTab === t.id;
    const label = t.id === 'forge' && editingCurioId ? 'Editing' : t.label;
    const isDueBadge = t.id === 'repair' && typeof badge === 'number' && badge > 0;
    return (
      <button
        key={t.id}
        type="button"
        onClick={() => vaultActions.setCenterTab(t.id)}
        className={`px-2.5 py-1.5 rounded-lg text-xs font-mono flex items-center gap-1.5 shrink-0 border transition-all cursor-pointer ${
          active
            ? 'bg-gradient-to-r from-violet-600/30 to-cyan-500/20 text-white border-violet-400/55 shadow-[0_0_16px_-6px_rgba(139,92,246,0.7)]'
            : 'border-transparent text-slate-400 hover:text-slate-100 hover:bg-white/5'
        }`}
      >
        <span className={active ? 'text-cyan-300' : 'opacity-70'}>{t.icon}</span>
        <span>{label}</span>
        {badge !== null && (
          <span className={`px-1.5 py-0.2 rounded text-[10px] ${
            isDueBadge
              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/35'
              : 'bg-void/80 text-slate-400 border border-slate-800'
          }`}>
            {isDueBadge ? `Due ${badge}` : badge}
          </span>
        )}
      </button>
    );
  };

  return (
    <main className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
      <nav className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b border-violet-500/15 bg-void/60 backdrop-blur-sm overflow-x-auto">
        <div className="flex items-center gap-1 shrink-0">
          {visibleCommandTabs.map((t) => renderTabBtn(t))}
          {workspacePreset === 'workbench' && (
            <button
              type="button"
              onClick={() => vaultActions.setModal('parts-bin')}
              className="px-2 py-1.5 rounded-lg text-[11px] font-mono border border-cyan-500/25 text-cyan-200 hover:bg-cyan-500/10 shrink-0 cursor-pointer"
            >
              🔩 Parts Bin
            </button>
          )}
          <button
            type="button"
            onClick={() => vaultActions.setModal('formulas')}
            title="Formula Drawer & Periodic Table (Alt+F)"
            className="px-2 py-1.5 rounded-lg text-[11px] font-mono border border-violet-500/25 text-violet-200 hover:bg-violet-500/10 shrink-0 cursor-pointer"
          >
            ∑ Formulas
          </button>
          <button
            type="button"
            onClick={() => vaultActions.setModal('calculator')}
            title="Scientific Calculator, Base Converter & Logic Gates (Alt+C)"
            className="px-2 py-1.5 rounded-lg text-[11px] font-mono border border-emerald-500/25 text-emerald-200 hover:bg-emerald-500/10 shrink-0 cursor-pointer"
          >
            🧮 Calc
          </button>
        </div>
        <div className="h-4 w-px bg-slate-800 shrink-0" />
        <div className="flex items-center gap-1 shrink-0">
          {OPS_TABS.map((t) => renderTabBtn(
            t,
            t.id === 'vault' ? curios.length : t.id === 'repair' ? dueCount : null,
          ))}
        </div>
      </nav>

      <div className="flex-1 min-h-0 overflow-hidden relative">
        {effectiveTab === 'graph' && <KnowledgeGraphView onOpenModel={labActions.openModelForCurio} />}
        {effectiveTab === 'lab' && <HologramLabView />}
        {effectiveTab === 'telemetry' && <TelemetryView />}
        {effectiveTab === 'vault' && <VaultView />}
        {effectiveTab === 'repair' && <RepairView />}
        {effectiveTab === 'forge' && <ForgeView savedModels={savedModels} />}
        {effectiveTab === 'analytics' && <AnalyticsView />}
        {effectiveTab === 'kanban' && <KanbanView />}
        {effectiveTab === 'hub' && <HubView />}
      </div>

      {/* Commute Mode 1-Thumb Bottom Nav */}
      {workspacePreset === 'commute' && (
        <nav
          aria-label="Commute quick navigation"
          className="shrink-0 border-t border-violet-500/25 bg-abyss/95 backdrop-blur-md grid grid-cols-4 gap-1 p-1.5"
        >
          <button
            type="button"
            onClick={() => vaultActions.setCenterTab('repair')}
            className={`min-h-[48px] rounded-xl text-xs font-mono flex flex-col items-center justify-center gap-0.5 cursor-pointer ${effectiveTab === 'repair' ? 'chip-active border' : 'text-slate-300'}`}
          >
            <span>⚡</span>
            <span className="text-[10px]">Repair{dueCount > 0 ? ` (${dueCount})` : ''}</span>
          </button>
          <button
            type="button"
            onClick={() => vaultActions.setModal('scratch-inbox')}
            className="min-h-[48px] rounded-xl text-xs font-mono flex flex-col items-center justify-center gap-0.5 text-amber-200 cursor-pointer"
          >
            <span>📥</span>
            <span className="text-[10px]">Inbox</span>
          </button>
          <button
            type="button"
            onClick={() => vaultActions.setCenterTab('vault')}
            className={`min-h-[48px] rounded-xl text-xs font-mono flex flex-col items-center justify-center gap-0.5 cursor-pointer ${effectiveTab === 'vault' ? 'chip-active border' : 'text-slate-300'}`}
          >
            <span>◈</span>
            <span className="text-[10px]">Vault</span>
          </button>
          <button
            type="button"
            onClick={() => updateSettings({ ui: { dockOpen: !settingsStore.getState().ui.dockOpen } })}
            className="min-h-[48px] rounded-xl text-xs font-mono flex flex-col items-center justify-center gap-0.5 text-violet-200 cursor-pointer"
          >
            <span>◈</span>
            <span className="text-[10px]">Herta</span>
          </button>
        </nav>
      )}
    </main>
  );
}
