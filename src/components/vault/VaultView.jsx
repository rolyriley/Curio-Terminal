import React, { useMemo } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { getSectorStyle, UNASSIGNED_SECTOR } from '../../lib/constants.js';
import { CurioCard } from './CurioCard.jsx';

export function VaultView() {
  const sectors = useStore(vaultStore, (s) => s.sectors);
  const curios = useStore(vaultStore, (s) => s.curios);
  const queue = useStore(vaultStore, (s) => s.queue);
  const countdowns = useStore(vaultStore, (s) => s.countdowns);
  const vaultSearch = useStore(vaultStore, (s) => s.vaultSearch);
  const vaultSector = useStore(vaultStore, (s) => s.vaultSector);
  const vaultStatus = useStore(vaultStore, (s) => s.vaultStatus);
  const vaultPinnedOnly = useStore(vaultStore, (s) => s.vaultPinnedOnly);

  const sectorMap = useMemo(() => new Map(sectors.map((s) => [s.id, s])), [sectors]);

  const drillable = curios.filter((c) => c.drillable !== false);
  const repaired = drillable.filter((c) => c.status === 'repaired').length;
  const pct = drillable.length > 0 ? Math.round((repaired / drillable.length) * 100) : 0;

  const nextCountdown = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const list = countdowns
      .map((cd) => ({ ...cd, diff: Math.ceil((new Date(`${cd.date}T00:00:00`) - today) / 86400000) }))
      .filter((cd) => !Number.isNaN(cd.diff))
      .sort((a, b) => a.diff - b.diff);
    return list.find((cd) => cd.diff >= 0) || list[0] || null;
  }, [countdowns]);

  const filtered = useMemo(() => {
    const q = vaultSearch.trim().toLowerCase();
    return curios
      .filter((c) => {
        if (vaultSector !== 'All' && c.sectorId !== vaultSector) return false;
        if (vaultPinnedOnly && !c.pinned) return false;
        if (vaultStatus === 'corrupted' && !(c.drillable !== false && c.status !== 'repaired')) return false;
        if (vaultStatus === 'repaired' && !(c.drillable !== false && c.status === 'repaired')) return false;
        if (vaultStatus === 'archive' && c.drillable !== false) return false;
        if (q) {
          const secName = (sectorMap.get(c.sectorId) || UNASSIGNED_SECTOR).name;
          const hay = [c.title, c.lore, c.examSpec, c.negativeTrap, ...(c.tags || []), secName].join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.createdAt || 0) - (a.createdAt || 0));
  }, [curios, vaultSector, vaultPinnedOnly, vaultStatus, vaultSearch, sectorMap]);

  const openRandom = () => {
    if (curios.length === 0) return vaultActions.toast('Forge at least one Curio first!', 'info');
    const pick = curios[Math.floor(Math.random() * curios.length)];
    vaultActions.setInspectCurioId(pick.id);
  };

  return (
    <div className="h-full overflow-y-auto p-4 space-y-4 hud-tech-grid">
      {/* Telemetry KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="col-span-2 glass hud-corners rounded-lg p-3.5 space-y-2">
          <div className="flex items-end justify-between gap-2">
            <div>
              <p className="hud-label">Vault Telemetry</p>
              <h2 className="text-sm font-bold text-slate-100">Drill Integrity</h2>
            </div>
            <div className="text-right">
              <div className="text-2xl font-bold font-mono tabular-nums text-[#00f0ff] leading-none">
                {drillable.length > 0 ? `${pct}%` : '—'}
              </div>
              <div className="text-[10px] font-mono tabular-nums text-slate-500 mt-0.5">
                {drillable.length > 0 ? `${repaired} / ${drillable.length} Repaired` : '0 Drillable'}
              </div>
            </div>
          </div>
          <div className="h-1.5 rounded-xs bg-void border border-slate-400/15 overflow-hidden">
            <div
              className="h-full cyber-prism-bar transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        <div className="glass rounded-lg p-3.5 flex flex-col justify-between">
          <span className="hud-label">Curios</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-100">{curios.length}</div>
          <span className="text-[10px] font-mono tabular-nums text-slate-500">{sectors.length} Sector{sectors.length === 1 ? '' : 's'}</span>
        </div>

        <div className="glass rounded-lg p-3.5 flex flex-col justify-between">
          <span className="hud-label">Queue</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-cyan-300">{queue.length}</div>
          <button type="button" onClick={() => vaultActions.setCenterTab('hub')} className="text-left text-[10px] font-mono text-slate-500 hover:text-[#00f0ff] cursor-pointer">
            Open Hub →
          </button>
        </div>

        <div className="glass rounded-lg p-3.5 flex flex-col justify-between">
          <span className="hud-label">Countdown</span>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#f5c451]">
            {nextCountdown
              ? nextCountdown.diff === 0 ? 'TODAY' : nextCountdown.diff > 0 ? `${nextCountdown.diff}d` : `${Math.abs(nextCountdown.diff)}d ago`
              : '—'}
          </div>
          <button type="button" onClick={() => vaultActions.setCenterTab('hub')} className="text-left text-[10px] font-mono text-slate-500 hover:text-[#f5c451] truncate cursor-pointer">
            {nextCountdown ? nextCountdown.title : 'Set Countdown'}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="glass rounded-lg p-3 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <input
            id="vault-search"
            value={vaultSearch}
            onChange={(e) => vaultActions.setVaultFilter({ vaultSearch: e.target.value })}
            placeholder="Search Curios, tags, specs... (press /)"
            className="input-hud flex-1 min-w-48 !py-1.5"
          />
          <div className="flex items-center gap-0.5 bg-void border border-slate-400/15 rounded-md p-0.5">
            {[['All', 'All'], ['corrupted', 'Corrupted'], ['repaired', 'Repaired'], ['archive', 'Archive']].map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => vaultActions.setVaultFilter({ vaultStatus: k })}
                className={`px-2 py-1 rounded-sm text-[11px] font-mono transition-colors cursor-pointer ${
                  vaultStatus === k ? 'chip-active border' : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => vaultActions.setVaultFilter({ vaultPinnedOnly: !vaultPinnedOnly })}
            className={`btn !py-1.5 cursor-pointer ${vaultPinnedOnly ? 'btn-gold' : ''}`}
          >
            ★ Starred
          </button>
          <button type="button" onClick={openRandom} className="btn !py-1.5 cursor-pointer">
            🎲 Random
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => vaultActions.setVaultFilter({ vaultSector: 'All' })}
            className={`px-2.5 py-1 rounded-sm text-[11px] font-mono tabular-nums border cursor-pointer ${
              vaultSector === 'All' ? 'chip-active' : 'bg-void border-slate-400/15 text-slate-400 hover:text-white'
            }`}
          >
            All ({curios.length})
          </button>
          {sectors.map((sec) => {
            const st = getSectorStyle(sec.color);
            const cnt = curios.filter((c) => c.sectorId === sec.id).length;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => vaultActions.setVaultFilter({ vaultSector: sec.id })}
                className={`px-2.5 py-1 rounded-sm text-[11px] font-mono tabular-nums border cursor-pointer ${
                  vaultSector === sec.id ? st.badge : 'bg-void border-slate-400/15 text-slate-400 hover:text-white'
                }`}
              >
                {sec.icon} {sec.name} ({cnt})
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => vaultActions.setCenterTab('hub')}
            className="px-2.5 py-1 rounded-sm text-[11px] font-mono bg-void border border-dashed border-slate-400/25 text-slate-400 hover:text-[#00f0ff] cursor-pointer"
          >
            + Manage Sectors
          </button>
        </div>
      </div>

      {/* Grid / Empty States */}
      {curios.length === 0 ? (
        <div className="glass hud-corners rounded-lg p-10 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-md bg-panel border border-cyan-400/40 flex items-center justify-center text-2xl text-[#00f0ff]">
            ◈
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h3 className="text-base font-bold text-white">Your Personal Vault Is Blank &amp; Ready</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Add your subjects or engineering projects as <strong className="text-cyan-300">Sectors</strong>, forge active-recall Curios, connect them with <code className="text-[#f5c451]">[[Wiki-Links]]</code>, or import a legacy JSON backup.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" onClick={() => vaultActions.setCenterTab('forge')} className="btn btn-primary cursor-pointer">+ Forge First Curio</button>
            <button type="button" onClick={() => vaultActions.setCenterTab('hub')} className="btn cursor-pointer">⚙ Add Sectors / Import</button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="glass rounded-lg p-8 text-center space-y-3">
          <p className="text-xs font-mono text-slate-400">No Curios match your current filters.</p>
          <button
            type="button"
            onClick={() => vaultActions.setVaultFilter({ vaultSearch: '', vaultSector: 'All', vaultStatus: 'All', vaultPinnedOnly: false })}
            className="btn cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-3 pb-4">
          {filtered.map((c) => (
            <CurioCard
              key={c.id}
              curio={c}
              sector={sectorMap.get(c.sectorId)}
              onInspect={(id) => vaultActions.setInspectCurioId(id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
