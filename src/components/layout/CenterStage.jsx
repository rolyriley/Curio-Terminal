import React, { useRef, useState } from 'react';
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
import { DesmosPanel } from '../DesmosPanel.jsx';
import { HertaDock } from '../herta/HertaDock.jsx';
import { SketchPad } from '../common/SketchPad.jsx';
import { hertaActions } from '../../store/hertaStore.js';
import { labStore, labActions } from '../../store/labStore.js';
import { isCurioDue } from '../../lib/sm2.js';

const COMMAND_TABS = [
  { id: 'graph', label: 'Knowledge Graph', icon: '🕸' },
  { id: 'desmos', label: 'Desmos Lab', icon: '📈' },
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

const SPLIT_OPTIONS = [
  ['scratchpad', 'Scratchpad'],
  ['desmos', 'Desmos Lab'],
  ['herta', 'Herta AI'],
  ['telemetry', 'Telemetry'],
  ['lab', '3D Lab'],
  ['graph', 'Graph'],
  ['vault', 'Vault'],
  ['repair', 'Repair'],
  ['analytics', 'Analytics'],
  ['kanban', 'Kanban'],
];

export function CenterStage() {
  const centerTab = useStore(vaultStore, (s) => s.centerTab);
  const curios = useStore(vaultStore, (s) => s.curios);
  const editingCurioId = useStore(vaultStore, (s) => s.editingCurioId);
  const savedModels = useStore(labStore, (s) => s.savedModels);
  const workspacePreset = useStore(settingsStore, (s) => s.workspacePreset || 'workbench');
  const splitPane = useStore(vaultStore, (s) => s.splitPane || { open: false, module: 'scratchpad' });
  const splitOpen = Boolean(splitPane.open);
  const splitModule = splitPane.module || 'scratchpad';

  const [splitPct, setSplitPct] = useState(55);
  const splitContainerRef = useRef(null);

  const dueCount = curios.filter((c) => isCurioDue(c)).length;
  const visibleCommandTabs = workspacePreset === 'exam'
    ? COMMAND_TABS.filter((t) => t.id === 'graph' || t.id === 'desmos')
    : COMMAND_TABS;
  const effectiveTab = (workspacePreset === 'exam' && (centerTab === 'lab' || centerTab === 'telemetry'))
    ? 'repair'
    : centerTab;

  const startSplitResize = (e) => {
    e.preventDefault();
    const container = splitContainerRef.current;
    if (!container) return;
    const onMove = (ev) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = ((ev.clientX - rect.left) / rect.width) * 100;
      setSplitPct(Math.max(25, Math.min(75, pct)));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const renderModule = (modId) => {
    if (modId === 'graph') return <KnowledgeGraphView onOpenModel={labActions.openModelForCurio} />;
    if (modId === 'desmos') return <DesmosPanel />;
    if (modId === 'lab') return <HologramLabView />;
    if (modId === 'telemetry') return <TelemetryView />;
    if (modId === 'vault') return <VaultView />;
    if (modId === 'repair') return <RepairView />;
    if (modId === 'forge') return <ForgeView savedModels={savedModels} />;
    if (modId === 'analytics') return <AnalyticsView />;
    if (modId === 'kanban') return <KanbanView />;
    if (modId === 'herta') return <HertaDock />;
    if (modId === 'scratchpad') {
      return (
        <div className="h-full overflow-y-auto p-2 bg-void">
          <SketchPad
            title="Split-Pane Scratchpad"
            onSendToHerta={(att) => {
              hertaActions.stageAttachments([att]);
              updateSettings({ ui: { dockOpen: true } });
              vaultActions.toast('Sketch attached to Herta.', 'success');
            }}
            onSketchToLatex={(att, prompt) => {
              updateSettings({ ui: { dockOpen: true } });
              hertaActions.sendMessage(prompt, { images: [att] });
            }}
          />
        </div>
      );
    }
    return <HubView />;
  };

  const renderTabBtn = (t, badge = null) => {
    const active = effectiveTab === t.id;
    const label = t.id === 'forge' && editingCurioId ? 'Editing' : t.label;
    const isDueBadge = t.id === 'repair' && typeof badge === 'number' && badge > 0;
    return (
      <button
        key={t.id}
        type="button"
        data-active-tab={active ? 'true' : undefined}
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
          <span
            data-status-badge={isDueBadge ? 'corrupted' : undefined}
            data-tab-count={!isDueBadge ? 'true' : undefined}
            className={`px-1.5 py-0.2 rounded text-[10px] ${
              isDueBadge
                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/35'
                : 'bg-void/80 text-slate-400 border border-slate-800'
            }`}
          >
            {isDueBadge ? `Due ${badge}` : badge}
          </span>
        )}
      </button>
    );
  };

  return (
    <main className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
      <nav data-surface="header" className="hidden md:flex shrink-0 items-center justify-between gap-2 px-3 py-2 border-b border-violet-500/15 bg-void/60 backdrop-blur-sm overflow-x-auto">
        <div className="flex items-center gap-1 shrink-0">
          {visibleCommandTabs.map((t) => renderTabBtn(t))}
          {workspacePreset === 'workbench' && (
            <button
              type="button"
              data-subnav-tool="true"
              onClick={() => vaultActions.setModal('parts-bin')}
              className="px-2 py-1.5 rounded-lg text-[11px] font-mono border border-cyan-500/25 text-cyan-200 hover:bg-cyan-500/10 shrink-0 cursor-pointer"
            >
              🔩 Parts Bin
            </button>
          )}
          <button
            type="button"
            data-subnav-tool="true"
            onClick={() => vaultActions.setModal('formulas')}
            title="Formula Drawer & Periodic Table (Alt+F)"
            className="px-2 py-1.5 rounded-lg text-[11px] font-mono border border-violet-500/25 text-violet-200 hover:bg-violet-500/10 shrink-0 cursor-pointer"
          >
            ∑ Formulas
          </button>
          <button
            type="button"
            data-subnav-tool="true"
            onClick={() => vaultActions.setModal('calculator')}
            title="Scientific Calculator, Base Converter & Logic Gates (Alt+C)"
            className="px-2 py-1.5 rounded-lg text-[11px] font-mono border border-emerald-500/25 text-emerald-200 hover:bg-emerald-500/10 shrink-0 cursor-pointer"
          >
            🧮 Calc
          </button>
          <button
            type="button"
            data-subnav-tool="true"
            onClick={() => vaultActions.setSplitPane({ open: !splitOpen })}
            title="Toggle Desktop Split-Screen Pane (>= 1024px)"
            className={`hidden lg:inline-flex px-2 py-1.5 rounded-lg text-[11px] font-mono border shrink-0 cursor-pointer ${splitOpen ? 'chip-active' : 'border-slate-700 text-slate-300 hover:text-white'}`}
          >
            ◫ Split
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

      <div ref={splitContainerRef} className="flex-1 min-h-0 flex overflow-hidden relative">
        <div
          className="h-full min-w-0 overflow-hidden relative"
          style={splitOpen ? { width: `${splitPct}%` } : { width: '100%' }}
        >
          {renderModule(effectiveTab)}
        </div>
        {splitOpen && (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              onPointerDown={startSplitResize}
              title="Drag to resize split panes"
              className="hidden lg:block w-1.5 shrink-0 bg-violet-500/25 hover:bg-cyan-400/70 cursor-col-resize transition-colors"
            />
            <div className="hidden lg:flex flex-1 min-w-0 flex-col h-full overflow-hidden border-l border-slate-800">
              <div className="shrink-0 px-2 py-1.5 bg-abyss border-b border-slate-800 flex items-center justify-between gap-2 text-[11px] font-mono">
                <select
                  aria-label="Split pane module"
                  value={splitModule}
                  onChange={(e) => vaultActions.setSplitPane({ module: e.target.value })}
                  className="input-hud !py-1 !text-[11px] !w-auto"
                >
                  {SPLIT_OPTIONS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
                <button type="button" onClick={() => vaultActions.setSplitPane({ open: false })} className="text-slate-400 hover:text-white cursor-pointer">✕ Close Split</button>
              </div>
              <div className="flex-1 min-h-0 overflow-hidden relative">
                {renderModule(splitModule)}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Commute Mode 1-Thumb Bottom Nav (md+; <768px uses MobileBottomNav) */}
      {workspacePreset === 'commute' && (
        <nav
          aria-label="Commute quick navigation"
          className="hidden md:grid shrink-0 border-t border-violet-500/25 bg-abyss/95 backdrop-blur-md grid-cols-4 gap-1 p-1.5"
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
