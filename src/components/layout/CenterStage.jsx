import React from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { KnowledgeGraphView } from '../graph/KnowledgeGraphView.jsx';
import { VaultView } from '../vault/VaultView.jsx';
import { RepairView } from '../repair/RepairView.jsx';
import { ForgeView } from '../forge/ForgeView.jsx';
import { HubView } from '../hub/HubView.jsx';
import { HologramLabView } from '../lab/HologramLabView.jsx';
import { TelemetryView } from '../telemetry/TelemetryView.jsx';
import { labStore, labActions } from '../../store/labStore.js';

const COMMAND_TABS = [
  { id: 'graph', label: 'Knowledge Graph', icon: '🕸' },
  { id: 'lab', label: '3D Hologram Lab', icon: '🧊' },
  { id: 'telemetry', label: 'Hardware Telemetry', icon: '📡' },
];

const OPS_TABS = [
  { id: 'vault', label: 'Vault', icon: '◈' },
  { id: 'repair', label: 'Repair', icon: '⚡' },
  { id: 'forge', label: 'Forge', icon: '+' },
  { id: 'hub', label: 'Hub', icon: '⚙' },
];

export function CenterStage() {
  const centerTab = useStore(vaultStore, (s) => s.centerTab);
  const curios = useStore(vaultStore, (s) => s.curios);
  const editingCurioId = useStore(vaultStore, (s) => s.editingCurioId);
  const savedModels = useStore(labStore, (s) => s.savedModels);

  const corruptedCount = curios.filter((c) => c.drillable !== false && c.status !== 'repaired').length;

  const renderTabBtn = (t, badge = null) => {
    const active = centerTab === t.id;
    const label = t.id === 'forge' && editingCurioId ? 'Editing' : t.label;
    return (
      <button
        key={t.id}
        type="button"
        onClick={() => vaultActions.setCenterTab(t.id)}
        className={`h-full px-2.5 text-[11px] font-mono tracking-wide flex items-center gap-1.5 shrink-0 border-b-2 transition-colors cursor-pointer ${
          active
            ? 'border-[#00f0ff] text-white bg-cyan-500/[0.05]'
            : 'border-transparent text-slate-400 hover:text-slate-100 hover:bg-white/[0.03]'
        }`}
      >
        <span className={active ? 'text-[#00f0ff]' : 'opacity-65'}>{t.icon}</span>
        <span>{label}</span>
        {badge !== null && (
          <span className={`px-1 py-0.2 rounded-sm text-[9px] font-mono tabular-nums border ${
            t.id === 'repair' && badge > 0
              ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
              : active
                ? 'bg-cyan-500/12 text-cyan-200 border-cyan-400/35'
                : 'bg-void text-slate-400 border-slate-400/15'
          }`}>
            {badge}
          </span>
        )}
      </button>
    );
  };

  return (
    <main className="flex-1 min-w-0 flex flex-col h-full overflow-hidden bg-void">
      <nav className="h-10 shrink-0 flex items-center justify-between gap-2 px-3 border-b border-slate-400/15 bg-abyss/90 backdrop-blur-sm overflow-x-auto">
        <div className="flex items-center gap-0.5 h-full shrink-0">
          {COMMAND_TABS.map((t) => renderTabBtn(t))}
        </div>
        <div className="h-4 w-px bg-slate-400/15 shrink-0" />
        <div className="flex items-center gap-0.5 h-full shrink-0">
          {OPS_TABS.map((t) => renderTabBtn(
            t,
            t.id === 'vault' ? curios.length : t.id === 'repair' ? corruptedCount : null,
          ))}
        </div>
      </nav>

      <div className="flex-1 min-h-0 overflow-hidden relative hud-corners">
        {centerTab === 'graph' && <KnowledgeGraphView onOpenModel={labActions.openModelForCurio} />}
        {centerTab === 'lab' && <HologramLabView />}
        {centerTab === 'telemetry' && <TelemetryView />}
        {centerTab === 'vault' && <VaultView />}
        {centerTab === 'repair' && <RepairView />}
        {centerTab === 'forge' && <ForgeView savedModels={savedModels} />}
        {centerTab === 'hub' && <HubView />}
      </div>
    </main>
  );
}
