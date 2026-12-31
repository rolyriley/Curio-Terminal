import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { getSectorStyle, TEMPLATES, UNASSIGNED_SECTOR } from '../../lib/constants.js';
import { RichText } from '../common/RichText.jsx';

export function RepairView() {
  const sectors = useStore(vaultStore, (s) => s.sectors);
  const curios = useStore(vaultStore, (s) => s.curios);
  const repairCurioId = useStore(vaultStore, (s) => s.repairCurioId);
  const repairCombo = useStore(vaultStore, (s) => s.repairCombo);

  const [mode, setMode] = useState('type');
  const [sectorFilter, setSectorFilter] = useState('All');
  const [prioritizeCorrupted, setPrioritizeCorrupted] = useState(true);
  const [revealed, setRevealed] = useState(false);
  const [hintShown, setHintShown] = useState(false);
  const [draft, setDraft] = useState('');

  const drillAll = useMemo(() => curios.filter((c) => c.drillable !== false), [curios]);
  const pool = useMemo(
    () => drillAll.filter((c) => sectorFilter === 'All' || c.sectorId === sectorFilter),
    [drillAll, sectorFilter],
  );

  const pickNext = (avoidCurrent = true) => {
    if (pool.length === 0) return vaultActions.setRepairCurioId(null);
    let candidates = pool;
    if (prioritizeCorrupted) {
      const bad = pool.filter((c) => c.status !== 'repaired');
      if (bad.length > 0) candidates = bad;
    }
    if (avoidCurrent && candidates.length > 1) candidates = candidates.filter((c) => c.id !== repairCurioId);
    const picked = candidates[Math.floor(Math.random() * candidates.length)];
    vaultActions.setRepairCurioId(picked ? picked.id : null);
    setRevealed(false);
    setHintShown(false);
    setDraft('');
  };

  useEffect(() => {
    if (!repairCurioId || !pool.some((c) => c.id === repairCurioId)) pickNext(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool.length, sectorFilter, repairCurioId]);

  const current = pool.find((c) => c.id === repairCurioId) || pool[0] || null;

  const handleGrade = (rating) => {
    if (!current) return;
    vaultActions.gradeRepair(current.id, rating);
    pickNext(true);
  };

  const sec = current ? sectors.find((s) => s.id === current.sectorId) || UNASSIGNED_SECTOR : null;
  const st = sec ? getSectorStyle(sec.color) : null;
  const tpl = current ? TEMPLATES[current.template] || TEMPLATES.study : null;
  const isCorrupted = current ? current.status !== 'repaired' : false;

  return (
    <div className="h-full overflow-y-auto p-4 max-w-4xl mx-auto space-y-4">
      <div className="glass rounded-lg p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-0.5 bg-void p-0.5 rounded-md border border-slate-400/15">
          <button type="button" onClick={() => { setMode('type'); setRevealed(false); }} className={`px-3 py-1 rounded-sm text-xs font-mono cursor-pointer ${mode === 'type' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}>
            Cold-Recall Type
          </button>
          <button type="button" onClick={() => { setMode('flash'); setRevealed(false); }} className={`px-3 py-1 rounded-sm text-xs font-mono cursor-pointer ${mode === 'flash' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}>
            Rapid Flash
          </button>
        </div>

        <div className="flex items-center gap-4 text-xs font-mono">
          <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
            <input type="checkbox" checked={prioritizeCorrupted} onChange={(e) => setPrioritizeCorrupted(e.target.checked)} />
            <span>Prioritize Corrupted</span>
          </label>
          <span className="px-2.5 py-1 rounded-sm bg-[#f5c451]/10 border border-[#f5c451]/40 text-[#f5c451] tabular-nums">
            Combo {repairCombo}x
          </span>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={() => setSectorFilter('All')} className={`px-2.5 py-1 rounded-sm text-xs font-mono tabular-nums border cursor-pointer ${sectorFilter === 'All' ? 'chip-active' : 'bg-void border-slate-400/15 text-slate-400'}`}>
          All Sectors ({drillAll.length})
        </button>
        {sectors.map((s) => {
          const count = drillAll.filter((c) => c.sectorId === s.id).length;
          return (
            <button key={s.id} type="button" onClick={() => setSectorFilter(s.id)} className={`px-2.5 py-1 rounded-sm text-xs font-mono tabular-nums border cursor-pointer ${sectorFilter === s.id ? getSectorStyle(s.color).badge : 'bg-void border-slate-400/15 text-slate-400'}`}>
              {s.icon} {s.name} ({count})
            </button>
          );
        })}
      </div>

      <div className="glass hud-corners rounded-lg p-5 space-y-5">
        {!current ? (
          <div className="py-8 text-center space-y-3">
            <h3 className="text-base font-bold text-white">No Drillable Curios in This Sector</h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto">Forge a Curio with Repair Terminal enabled to begin blank-memory cold-recall drills.</p>
            <button type="button" onClick={() => vaultActions.setCenterTab('forge')} className="btn btn-primary cursor-pointer">+ Forge a Curio</button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-400/15 pb-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`px-2 py-0.5 rounded-sm text-xs font-mono border ${st.badge}`}>{sec.icon} {sec.name}</span>
                  <span className={`px-2 py-0.5 rounded-sm text-[10px] font-mono tabular-nums border ${isCorrupted ? 'bg-rose-500/15 text-rose-300 border-rose-500/35' : 'bg-[#f5c451]/10 text-[#f5c451] border-[#f5c451]/40'}`}>
                    {isCorrupted ? 'DATA CORRUPTED' : `INTEGRITY OK • STREAK ${current.streak || 0}`}
                  </span>
                </div>
                <h2 className="text-xl font-bold text-white">{current.title}</h2>
              </div>
              <button type="button" onClick={() => pickNext(true)} className="btn cursor-pointer">Skip →</button>
            </div>

            {!revealed ? (
              <div className="space-y-4">
                <div className="p-4 rounded-md corrupted-stripe border border-rose-500/35 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-mono text-rose-300 font-semibold">[SPECIFICATION CORRUPTED]</p>
                    <p className="text-xs text-slate-400 mt-0.5">Recall the exact {tpl.specLabel.toLowerCase()} from blank memory.</p>
                  </div>
                  <button type="button" onClick={() => setHintShown((v) => !v)} className="btn shrink-0 !text-purple-200 !border-purple-400/40 cursor-pointer">
                    {hintShown ? 'Hide Hint' : '💡 Lore Hint'}
                  </button>
                </div>

                {hintShown && (
                  <div className="p-4 rounded-md bg-[#0e0b1a]/85 border border-purple-400/30 text-sm text-purple-100 animate-in">
                    <p className="hud-label mb-1 !text-purple-300">First-Principles Hint</p>
                    <RichText text={current.lore} />
                  </div>
                )}

                {mode === 'type' ? (
                  <div>
                    <label className="hud-label block mb-1.5">Your Cold-Recall Output</label>
                    <textarea
                      rows={4}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      placeholder="Type the formula, units, definition, or steps from blank memory..."
                      className="input-hud font-mono"
                    />
                  </div>
                ) : (
                  <div className="p-7 rounded-md bg-void border border-slate-400/15 text-center text-xs text-slate-400">
                    Say or picture the full spec in your head, then reveal diagnostics to self-grade.
                  </div>
                )}

                <button type="button" onClick={() => setRevealed(true)} className="btn btn-primary w-full !py-2.5 text-sm cursor-pointer">
                  Run Diagnostic &amp; Reveal Spec
                </button>
              </div>
            ) : (
              <div className="space-y-4 animate-in">
                {mode === 'type' && draft.trim() ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="p-4 rounded-md bg-void border border-slate-400/20 space-y-1">
                      <p className="hud-label">Your Cold Recall</p>
                      <div className="text-sm font-mono text-slate-200 whitespace-pre-wrap">{draft}</div>
                    </div>
                    <div className="p-4 rounded-md bg-void border border-cyan-400/40 space-y-1">
                      <p className="hud-label !text-[#00f0ff]">Target Spec</p>
                      <RichText text={current.examSpec} className="text-sm font-mono text-cyan-100" />
                    </div>
                  </div>
                ) : (
                  <div className="p-4 rounded-md bg-void border border-cyan-400/40 space-y-1">
                    <p className="hud-label !text-[#00f0ff]">Target Spec</p>
                    <RichText text={current.examSpec} className="text-sm font-mono text-cyan-100" />
                  </div>
                )}

                <div className="p-4 rounded-md bg-[#0e0b1a]/80 border border-purple-400/25 space-y-1">
                  <p className="hud-label !text-purple-300/80">First-Principles Lore</p>
                  <RichText text={current.lore} className="text-sm text-slate-200" />
                </div>

                {current.negativeTrap && (
                  <div className="p-4 rounded-md bg-rose-950/20 border border-rose-500/30 space-y-1">
                    <p className="hud-label !text-rose-300">Negative Curio Trap</p>
                    <RichText text={current.negativeTrap} className="text-sm text-rose-100" />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                  <button type="button" onClick={() => handleGrade('miss')} className="btn btn-danger !py-2.5 font-bold cursor-pointer">
                    ✕ Still Corrupted
                  </button>
                  <button type="button" onClick={() => handleGrade('shaky')} className="btn btn-gold !py-2.5 font-bold cursor-pointer">
                    ~ Shaky (+5 XP)
                  </button>
                  <button type="button" onClick={() => handleGrade('good')} className="btn !py-2.5 font-bold !text-emerald-300 !border-emerald-500/45 !bg-emerald-500/12 hover:!bg-emerald-500/22 cursor-pointer">
                    ✓ Integrity Restored
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
