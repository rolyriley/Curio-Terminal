import React, { useMemo, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { getSectorStyle, UNASSIGNED_SECTOR } from '../../lib/constants.js';
import { CurioCard } from './CurioCard.jsx';
import { LanguageVocabView } from './LanguageVocabView.jsx';

export function VaultView() {
  const sectors = useStore(vaultStore, (s) => s.sectors);
  const curios = useStore(vaultStore, (s) => s.curios);
  const queue = useStore(vaultStore, (s) => s.queue);
  const countdowns = useStore(vaultStore, (s) => s.countdowns);
  const vaultSearch = useStore(vaultStore, (s) => s.vaultSearch);
  const vaultSector = useStore(vaultStore, (s) => s.vaultSector);
  const vaultStatus = useStore(vaultStore, (s) => s.vaultStatus);
  const vaultPinnedOnly = useStore(vaultStore, (s) => s.vaultPinnedOnly);
  const [langBankMode, setLangBankMode] = useState(false);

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
    <div className="h-full overflow-y-auto p-4 space-y-4">
      {/* Telemetry KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="col-span-2 glass hud-corners rounded-2xl p-4 space-y-2">
          <div className="flex items-end justify-between gap-2">
            <div>
              <p className="hud-label">Vault Telemetry</p>
              <h2 className="text-base font-bold text-white">Drill Integrity</h2>
            </div>
            <div className="text-right">
              <div className="text-2xl font-extrabold font-mono text-cyan-300 leading-none">
                {drillable.length > 0 ? `${pct}%` : '—'}
              </div>
              <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                {drillable.length > 0 ? `${repaired} / ${drillable.length} Repaired` : '0 Drillable'}
              </div>
            </div>
          </div>
          <div className="h-2 rounded-full bg-void border border-slate-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-violet-500 via-cyan-400 to-emerald-400 transition-all duration-300"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        <div className="glass rounded-2xl p-4 flex flex-col justify-between">
          <span className="hud-label">Curios</span>
          <div className="text-2xl font-extrabold font-mono text-white">{curios.length}</div>
          <span className="text-[10px] font-mono text-slate-400">{sectors.length} Sector{sectors.length === 1 ? '' : 's'}</span>
        </div>

        <div className="glass rounded-2xl p-4 flex flex-col justify-between">
          <span className="hud-label">Queue</span>
          <div className="text-2xl font-extrabold font-mono text-violet-300">{queue.length}</div>
          <button type="button" onClick={() => vaultActions.setCenterTab('hub')} className="text-left text-[10px] font-mono text-slate-400 hover:text-cyan-300 cursor-pointer">
            Open Hub →
          </button>
        </div>

        <div className="glass rounded-2xl p-4 flex flex-col justify-between">
          <span className="hud-label">Countdown</span>
          <div className="text-2xl font-extrabold font-mono text-amber-300">
            {nextCountdown
              ? nextCountdown.diff === 0 ? 'TODAY' : nextCountdown.diff > 0 ? `${nextCountdown.diff}d` : `${Math.abs(nextCountdown.diff)}d ago`
              : '—'}
          </div>
          <button type="button" onClick={() => vaultActions.setCenterTab('hub')} className="text-left text-[10px] font-mono text-slate-400 hover:text-amber-300 truncate cursor-pointer">
            {nextCountdown ? nextCountdown.title : 'Set Countdown'}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="glass rounded-2xl p-3 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <input
            id="vault-search"
            value={vaultSearch}
            onChange={(e) => vaultActions.setVaultFilter({ vaultSearch: e.target.value })}
            placeholder="Search Curios, tags, specs... (press /)"
            className="input-hud flex-1 min-w-48 !py-1.5"
          />
          <div className="flex items-center gap-1 bg-void/80 border border-slate-800 rounded-xl p-1">
            {[['All', 'All'], ['corrupted', 'Corrupted'], ['repaired', 'Repaired'], ['archive', 'Archive']].map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => vaultActions.setVaultFilter({ vaultStatus: k })}
                className={`px-2 py-1 rounded-lg text-[11px] font-mono transition-colors cursor-pointer ${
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
          <button
            type="button"
            onClick={() => vaultActions.setModal('concept-diff')}
            title="Compare any two Curios side-by-side"
            className="btn !py-1.5 cursor-pointer !text-violet-200 !border-violet-500/35"
          >
            ⇄ Diff Matrix
          </button>
          <button
            type="button"
            onClick={() => vaultActions.setModal('pack-export')}
            title="Export sanitized .curio-pack.json or Obsidian .zip"
            className="btn !py-1.5 cursor-pointer"
          >
            📦 Export Pack
          </button>
          <button
            type="button"
            onClick={() => setLangBankMode((v) => !v)}
            title="Malay, Mandarin & English vocab/connector bank with Pinyin toggle and Scratchpad practice"
            className={`btn !py-1.5 cursor-pointer ${langBankMode ? 'chip-active' : '!text-amber-200 !border-amber-500/35'}`}
          >
            🌐 Lang / Vocab
          </button>
          <button
            type="button"
            onClick={() => vaultActions.setModal('panic-sheet')}
            title="Open printable A4 Panic Sheet"
            className="btn !py-1.5 cursor-pointer !text-cyan-200 !border-cyan-500/35"
          >
            🖨 Panic Sheet
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => vaultActions.setVaultFilter({ vaultSector: 'All' })}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border cursor-pointer ${
              vaultSector === 'All' ? 'chip-active' : 'bg-void border-slate-800 text-slate-400 hover:text-white'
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
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border cursor-pointer ${
                  vaultSector === sec.id ? st.badge : 'bg-void border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {sec.icon} {sec.name} ({cnt})
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => vaultActions.setCenterTab('hub')}
            className="px-2.5 py-1 rounded-lg text-[11px] font-mono bg-void border border-dashed border-slate-700 text-slate-400 hover:text-cyan-300 cursor-pointer"
          >
            + Manage Sectors
          </button>
        </div>
      </div>

      {/* Grid / Language Bank / Empty States */}
      {langBankMode ? (
        <LanguageVocabView curios={curios} sectors={sectors} />
      ) : curios.length === 0 ? (
        <div className="glass hud-corners rounded-2xl p-10 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-violet-500/25 to-cyan-500/20 border border-violet-400/50 flex items-center justify-center text-2xl text-cyan-300 glow-violet">
            ◈
          </div>
          <div className="max-w-md mx-auto space-y-1.5">
            <h3 className="text-lg font-extrabold text-white">Your Personal Vault Is Blank &amp; Ready</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Add your subjects or engineering projects as <strong className="text-cyan-300">Sectors</strong>, forge active-recall Curios, connect them with <code className="text-violet-300">[[Wiki-Links]]</code>, or import a legacy JSON backup.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" onClick={() => vaultActions.setCenterTab('forge')} className="btn btn-primary cursor-pointer">+ Forge First Curio</button>
            <button type="button" onClick={() => vaultActions.setCenterTab('hub')} className="btn cursor-pointer">⚙ Add Sectors / Import</button>
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="glass rounded-2xl p-8 text-center space-y-3">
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
