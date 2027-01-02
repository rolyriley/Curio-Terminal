import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { getSectorStyle, TEMPLATES, UNASSIGNED_SECTOR } from '../../lib/constants.js';
import { isCurioDue, computeSm2Review, formatIntervalLabel, formatDueBadge } from '../../lib/sm2.js';
import { RichText } from '../common/RichText.jsx';
import { RichMathText } from '../common/RichMathText.js';
import { SketchPad } from '../common/SketchPad.jsx';
import { EquationSandbox } from '../common/EquationSandbox.jsx';
import { DecayForecastChart } from '../common/DecayForecastChart.jsx';
import { lintRecallAnswer } from '../../lib/answerLinter.js';
import { checkCommandWordCalibration } from '../../lib/commandWordChecker.js';
import { parseClozeSpecWithFallback } from '../../lib/clozeParser.js';
import { BlitzDrillPanel } from './BlitzDrillPanel.jsx';
import { diffActions } from '../../store/diffStore.js';
import { hertaActions } from '../../store/hertaStore.js';
import { updateSettings } from '../../services/settings.js';

const DUE_TONE_CLASSES = {
  overdue: 'bg-rose-500/20 text-rose-200 border-rose-500/45',
  due: 'bg-amber-500/15 text-amber-200 border-amber-500/40',
  scheduled: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/35',
};

function sortByUrgency(list) {
  return [...list].sort((a, b) => {
    const aCorrupt = a.status !== 'repaired' ? 0 : 1;
    const bCorrupt = b.status !== 'repaired' ? 0 : 1;
    if (aCorrupt !== bCorrupt) return aCorrupt - bCorrupt;
    const aDue = Number(a.nextReviewAt) || 0;
    const bDue = Number(b.nextReviewAt) || 0;
    return aDue - bDue;
  });
}

export function RepairView() {
  const sectors = useStore(vaultStore, (s) => s.sectors);
  const curios = useStore(vaultStore, (s) => s.curios);
  const repairCurioId = useStore(vaultStore, (s) => s.repairCurioId);
  const repairCombo = useStore(vaultStore, (s) => s.repairCombo);

  const [mode, setMode] = useState(() => (
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'flash' : 'type'
  ));
  const [sectorFilter, setSectorFilter] = useState('All');
  const [prioritizeDue, setPrioritizeDue] = useState(true);
  const [commuteFullscreen, setCommuteFullscreen] = useState(false);
  const [sketchOpen, setSketchOpen] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [revealedCloze, setRevealedCloze] = useState({});
  const [hintShown, setHintShown] = useState(false);
  const [draft, setDraft] = useState('');
  const [errorTag, setErrorTag] = useState(null);

  const drillAll = useMemo(() => curios.filter((c) => c.drillable !== false), [curios]);
  const pool = useMemo(
    () => drillAll.filter((c) => sectorFilter === 'All' || c.sectorId === sectorFilter),
    [drillAll, sectorFilter],
  );
  const duePool = useMemo(() => sortByUrgency(pool.filter((c) => isCurioDue(c))), [pool]);

  const pickNext = (avoidCurrent = true) => {
    if (pool.length === 0) return vaultActions.setRepairCurioId(null);
    let candidates = pool;
    if (prioritizeDue && duePool.length > 0) {
      candidates = duePool;
    }
    if (avoidCurrent && candidates.length > 1) {
      candidates = candidates.filter((c) => c.id !== repairCurioId);
    }
    const picked = prioritizeDue && duePool.length > 0
      ? candidates[0]
      : candidates[Math.floor(Math.random() * candidates.length)];
    vaultActions.setRepairCurioId(picked ? picked.id : null);
    setRevealed(false);
    setRevealedCloze({});
    setHintShown(false);
    setDraft('');
    setErrorTag(null);
  };

  useEffect(() => {
    if (!repairCurioId || !pool.some((c) => c.id === repairCurioId)) pickNext(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool.length, sectorFilter, repairCurioId]);

  const current = pool.find((c) => c.id === repairCurioId) || duePool[0] || pool[0] || null;
  const clozeData = useMemo(
    () => parseClozeSpecWithFallback(current?.examSpec || ''),
    [current?.examSpec],
  );
  const lintResult = useMemo(
    () => (mode === 'type' && draft.trim() ? lintRecallAnswer(draft, current?.examSpec || '') : { warnings: [] }),
    [mode, draft, current?.examSpec],
  );
  const cmdCheck = useMemo(
    () => checkCommandWordCalibration(`${current?.title || ''} ${current?.lore || ''}`, draft),
    [current?.title, current?.lore, draft],
  );

  const handleGrade = (rating) => {
    if (!current) return;
    vaultActions.gradeRepair(current.id, rating, { errorTag });
    pickNext(true);
  };

  const askHertaWhy = () => {
    if (!current) return;
    updateSettings({ ui: { dockOpen: true } });
    const prompt = draft.trim()
      ? `Diagnose my recall attempt for "${current.title}". Compare against the target Exam Spec and explain exactly why I would drop marks (Careless / Forgotten / Unlearned):\n\nMy attempt:\n${draft.trim()}\n\nTarget spec:\n${current.examSpec}`
      : `Quiz me concisely on "${current.title}" and tell me the #1 mark-scheme trap examiners penalize.`;
    hertaActions.sendMessage(prompt);
  };

  const revealNextCloze = () => {
    const clozeItems = clozeData.segments.filter((s) => s.type === 'cloze');
    const nextHidden = clozeItems.find((s) => !revealedCloze[s.index]);
    if (nextHidden) {
      setRevealedCloze((prev) => ({ ...prev, [nextHidden.index]: true }));
      return true;
    }
    return false;
  };

  // Full Keyboard-Only Repair Speedrun: Space flip/cloze, 1–4 SM-2 grade, D scratchpad, H Herta critique
  useEffect(() => {
    if (!current || mode === 'blitz') return undefined;
    const onKeyDown = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const vs = vaultStore.getState();
      if (vs.modal || vs.inspectCurioId || vs.scratchpadOpen) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) return;
      const k = String(e.key || '').toLowerCase();
      if (e.key === ' ') {
        e.preventDefault();
        if (!revealed && mode === 'cloze' && revealNextCloze()) return;
        setRevealed((v) => !v);
      } else if (k === 'd') {
        e.preventDefault();
        setSketchOpen((v) => !v);
      } else if (k === 'h') {
        e.preventDefault();
        askHertaWhy();
      } else if (revealed) {
        if (e.key === '1') { e.preventDefault(); handleGrade('again'); }
        else if (e.key === '2') { e.preventDefault(); handleGrade('hard'); }
        else if (e.key === '3') { e.preventDefault(); handleGrade('good'); }
        else if (e.key === '4') { e.preventDefault(); handleGrade('easy'); }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed, current?.id, mode, clozeData, revealedCloze, draft]);

  const sec = current ? sectors.find((s) => s.id === current.sectorId) || UNASSIGNED_SECTOR : null;
  const st = sec ? getSectorStyle(sec.color) : null;
  const tpl = current ? TEMPLATES[current.template] || TEMPLATES.study : null;
  const isCorrupted = current ? current.status !== 'repaired' : false;
  const dueBadge = current ? formatDueBadge(current) : null;

  const ratingButtons = useMemo(() => {
    if (!current) return [];
    return [
      { key: 'again', hotkey: '1', label: 'Again', sub: formatIntervalLabel(computeSm2Review(current, 'again').intervalDays), cls: 'btn-danger' },
      { key: 'hard', hotkey: '2', label: 'Hard', sub: formatIntervalLabel(computeSm2Review(current, 'hard').intervalDays), cls: 'btn-gold' },
      { key: 'good', hotkey: '3', label: 'Good', sub: formatIntervalLabel(computeSm2Review(current, 'good').intervalDays), cls: '!text-emerald-300 !border-emerald-500/45 !bg-emerald-500/15 hover:!bg-emerald-500/25' },
      { key: 'easy', hotkey: '4', label: 'Easy', sub: formatIntervalLabel(computeSm2Review(current, 'easy').intervalDays), cls: '!text-cyan-200 !border-cyan-400/45 !bg-cyan-500/15 hover:!bg-cyan-500/25' },
    ];
  }, [current]);

  const containerClass = commuteFullscreen
    ? 'fixed inset-0 z-40 bg-void flex flex-col overflow-hidden p-3 sm:p-5 gap-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))]'
    : 'h-full overflow-y-auto p-3 sm:p-4 max-w-4xl mx-auto space-y-4 pb-[max(1rem,env(safe-area-inset-bottom))]';

  return (
    <div className={containerClass}>
      {commuteFullscreen ? (
        <div className="shrink-0 glass rounded-2xl px-3 py-2 flex items-center justify-between gap-2 text-xs font-mono">
          <button type="button" onClick={() => setCommuteFullscreen(false)} className="btn !py-1 !px-2.5 cursor-pointer">
            ← Exit
          </button>
          <div className="flex items-center gap-2">
            <span className={`px-2 py-0.5 rounded-lg border ${duePool.length > 0 ? 'bg-rose-500/15 border-rose-500/40 text-rose-200' : 'bg-void border-slate-800 text-slate-400'}`}>
              Due {duePool.length}
            </span>
            <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-300">
              {repairCombo}x
            </span>
          </div>
          <button type="button" onClick={() => pickNext(true)} className="btn !py-1 !px-2.5 cursor-pointer">
            Skip →
          </button>
        </div>
      ) : (
        <>
          <div className="glass rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1 bg-void/80 p-1 rounded-xl border border-slate-800">
              <button type="button" onClick={() => { setMode('type'); setRevealed(false); }} className={`px-2.5 py-1 rounded-lg text-[11px] font-mono cursor-pointer ${mode === 'type' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}>
                Type Recall
              </button>
              <button type="button" onClick={() => { setMode('flash'); setRevealed(false); }} className={`px-2.5 py-1 rounded-lg text-[11px] font-mono cursor-pointer ${mode === 'flash' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}>
                Rapid Flash
              </button>
              <button type="button" onClick={() => { setMode('cloze'); setRevealed(false); setRevealedCloze({}); }} className={`px-2.5 py-1 rounded-lg text-[11px] font-mono cursor-pointer ${mode === 'cloze' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}>
                Cloze
              </button>
              <button type="button" onClick={() => { setMode('blitz'); setRevealed(false); }} className={`px-2.5 py-1 rounded-lg text-[11px] font-mono cursor-pointer ${mode === 'blitz' ? '!bg-amber-500/20 !text-amber-200 border !border-amber-400/50' : 'text-amber-300/80 border border-transparent hover:text-amber-200'}`}>
                ⚡ 60s Blitz
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs font-mono">
              <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                <input type="checkbox" checked={prioritizeDue} onChange={(e) => setPrioritizeDue(e.target.checked)} />
                <span>Prioritize Due</span>
              </label>
              <span className={`px-2 py-1 rounded-lg border ${duePool.length > 0 ? 'bg-rose-500/15 border-rose-500/40 text-rose-200' : 'bg-void border-slate-800 text-slate-400'}`}>
                Due: {duePool.length}
              </span>
              <span className="px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-300">
                Combo {repairCombo}x
              </span>
              <button
                type="button"
                onClick={() => setSketchOpen((v) => !v)}
                title="Draw diagram or working and send to Herta"
                className={`btn !py-1 !px-2.5 !text-[11px] cursor-pointer ${sketchOpen ? 'chip-active' : '!text-violet-200 !border-violet-500/35'}`}
              >
                ✎ Sketch
              </button>
              <button
                type="button"
                onClick={() => { setMode('flash'); setCommuteFullscreen(true); }}
                title="Open full-screen tap-to-reveal commute deck"
                className="btn !py-1 !px-2.5 !text-[11px] !text-cyan-200 !border-cyan-500/35 cursor-pointer"
              >
                ⛶ Deck
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!current) return;
                  hertaActions.setBreakMyModel(true);
                  updateSettings({ ui: { dockOpen: true } });
                  const prompt = draft.trim()
                    ? `Break my model for "${current.title}":\n\n${draft.trim()}\n\nHunt hidden assumptions, edge cases, counterexamples, and broken causal steps.`
                    : `I want to run Break My Model (Reverse Feynman) on "${current.title}". Ask me to explain the mechanism from scratch, then tear apart any weak assumptions or edge cases.`;
                  hertaActions.sendMessage(prompt, { breakMyModelOverride: true });
                }}
                title="Reverse Feynman adversarial peer-review with Herta"
                className="btn !py-1 !px-2.5 !text-[11px] !text-rose-200 !border-rose-500/40 cursor-pointer"
              >
                🧪 Break Model
              </button>
              <button
                type="button"
                onClick={() => vaultActions.setModal('panic-sheet')}
                title="Open printable A4 Panic Sheet"
                className="btn !py-1 !px-2.5 !text-[11px] cursor-pointer"
              >
                🖨 Panic Sheet
              </button>
            </div>
          </div>

          {sketchOpen && (
            <SketchPad
              title="Repair Scratchpad → Herta"
              onClose={() => setSketchOpen(false)}
              onSendToHerta={(att) => {
                const { added, capped } = hertaActions.stageAttachments([att]);
                if (added > 0) {
                  updateSettings({ ui: { dockOpen: true } });
                  vaultActions.toast('Sketch attached to Herta.', 'success');
                  setTimeout(() => document.getElementById('herta-chat-input')?.focus(), 50);
                } else if (capped) {
                  vaultActions.toast('Herta already has 4 images attached.', 'warn');
                }
              }}
              onSketchToLatex={(att, prompt) => {
                updateSettings({ ui: { dockOpen: true } });
                hertaActions.sendMessage(prompt, { images: [att] });
                setSketchOpen(false);
              }}
            />
          )}

          {/* Sector selector: compact dropdown on mobile, pill wrap on md+ */}
          <div className="md:hidden">
            <select
              aria-label="Filter sector"
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value)}
              className="input-hud font-mono text-xs !py-2"
            >
              <option value="All">All Sectors ({drillAll.length})</option>
              {sectors.map((s) => {
                const count = drillAll.filter((c) => c.sectorId === s.id).length;
                return <option key={s.id} value={s.id}>{s.icon} {s.name} ({count})</option>;
              })}
            </select>
          </div>
          <div className="hidden md:flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setSectorFilter('All')} className={`px-2.5 py-1 rounded-lg text-xs font-mono border cursor-pointer ${sectorFilter === 'All' ? 'chip-active' : 'bg-void border-slate-800 text-slate-400'}`}>
              All Sectors ({drillAll.length})
            </button>
            {sectors.map((s) => {
              const count = drillAll.filter((c) => c.sectorId === s.id).length;
              return (
                <button key={s.id} type="button" onClick={() => setSectorFilter(s.id)} className={`px-2.5 py-1 rounded-lg text-xs font-mono border cursor-pointer ${sectorFilter === s.id ? getSectorStyle(s.color).badge : 'bg-void border-slate-800 text-slate-400'}`}>
                  {s.icon} {s.name} ({count})
                </button>
              );
            })}
          </div>
        </>
      )}

      {mode === 'blitz' ? (
        <BlitzDrillPanel pool={pool} onExit={() => setMode('type')} />
      ) : (
      <div className={`glass hud-corners rounded-2xl p-4 sm:p-6 flex flex-col gap-4 ${commuteFullscreen ? 'flex-1 min-h-0 overflow-y-auto' : ''}`}>
        {!current ? (
          <div className="py-10 text-center space-y-3 my-auto">
            <h3 className="text-lg font-bold text-white">No Drillable Curios in This Sector</h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto">Forge a Curio with Repair Terminal enabled to begin blank-memory cold-recall drills.</p>
            <button type="button" onClick={() => { setCommuteFullscreen(false); vaultActions.setCenterTab('forge'); }} className="btn btn-primary cursor-pointer">+ Forge a Curio</button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-3.5 shrink-0">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`px-2 py-0.5 rounded-lg text-xs font-mono border ${st.badge}`}>{sec.icon} {sec.name}</span>
                  <span className={`px-2 py-0.5 rounded-lg text-[10px] font-mono border ${isCorrupted ? 'bg-rose-500/15 text-rose-300 border-rose-500/35' : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'}`}>
                    {isCorrupted ? 'DATA CORRUPTED' : `INTEGRITY OK • STREAK ${current.streak || 0}`}
                  </span>
                  {dueBadge && (
                    <span className={`px-2 py-0.5 rounded-lg text-[10px] font-mono border ${DUE_TONE_CLASSES[dueBadge.tone]}`}>
                      {dueBadge.label}
                    </span>
                  )}
                  {cmdCheck.commandWord && (
                    <span className="px-2 py-0.5 rounded-lg text-[10px] font-mono border bg-amber-500/15 border-amber-400/45 text-amber-200">
                      CMD: {cmdCheck.commandWord}
                    </span>
                  )}
                </div>
                <h2 className="text-xl sm:text-2xl font-extrabold text-white break-words">{current.title}</h2>
              </div>
              {!commuteFullscreen && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={askHertaWhy}
                    title="Ask Herta why you dropped marks (H)"
                    className="btn !text-cyan-200 !border-cyan-500/35 cursor-pointer"
                  >
                    ? Why (H)
                  </button>
                  <button
                    type="button"
                    onClick={() => diffActions.pinForDiff(current.id)}
                    title="Pin current Curio to Concept Diff Matrix"
                    className="btn !text-violet-200 !border-violet-500/35 cursor-pointer"
                  >
                    ⇄ Diff
                  </button>
                  <button type="button" onClick={() => pickNext(true)} className="btn cursor-pointer">Skip →</button>
                </div>
              )}
            </div>

            {!revealed ? (
              <div className={`space-y-4 ${commuteFullscreen ? 'flex-1 flex flex-col' : ''}`}>
                {mode === 'cloze' ? (
                  <div className="p-5 rounded-xl bg-void border border-violet-500/40 space-y-3">
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                      <span className="text-cyan-300 font-bold">
                        {clozeData.hasExplicitCloze ? 'Cloze Keyword Drill ({{...}})' : 'Auto-Masked Keyword Drill'}
                      </span>
                      <span className="text-slate-400">Tap blank or press Space</span>
                    </div>
                    <div className="text-sm sm:text-base font-mono leading-loose text-slate-100 flex flex-wrap items-center gap-1">
                      {clozeData.segments.length === 0 ? (
                        <span className="text-slate-400">{current.examSpec || 'No Exam Spec text.'}</span>
                      ) : clozeData.segments.map((seg, i) => (
                        seg.type === 'cloze' ? (
                          <button
                            key={`cz-${seg.index}-${i}`}
                            type="button"
                            onClick={() => setRevealedCloze((prev) => ({ ...prev, [seg.index]: !prev[seg.index] }))}
                            className={`px-2 py-0.5 rounded-md border text-xs sm:text-sm font-bold cursor-pointer transition-colors ${
                              revealedCloze[seg.index]
                                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                                : 'bg-violet-950/80 border-violet-400/60 text-violet-300 hover:border-cyan-300'
                            }`}
                          >
                            {revealedCloze[seg.index] ? seg.value : `[ ${'?'.repeat(Math.min(8, Math.max(3, seg.value.length)))} ]`}
                          </button>
                        ) : (
                          <span key={`tx-${i}`}>{seg.value}</span>
                        )
                      ))}
                    </div>
                  </div>
                ) : mode === 'flash' ? (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setRevealed(true)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setRevealed(true);
                      }
                    }}
                    className="flex-1 min-h-[45vh] sm:min-h-[240px] p-5 rounded-xl corrupted-stripe border border-rose-500/35 hover:border-cyan-400/60 transition-colors flex flex-col items-center justify-center text-center gap-4 cursor-pointer select-none"
                  >
                    <div className="space-y-1.5 max-w-md">
                      <p className="text-xs font-mono text-rose-300 font-semibold">[SPECIFICATION CORRUPTED]</p>
                      <p className="text-xs sm:text-sm text-slate-300">
                        Recall the exact {tpl.specLabel.toLowerCase()} from blank memory.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); setHintShown((v) => !v); }}
                      className="btn !text-violet-300 !border-violet-500/40 cursor-pointer"
                    >
                      {hintShown ? 'Hide Hint' : '💡 Lore Hint'}
                    </button>

                    {hintShown && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-lg text-left p-4 rounded-xl bg-violet-950/40 border border-violet-500/35 text-sm text-violet-100 animate-in cursor-auto"
                      >
                        <p className="hud-label mb-1">First-Principles Hint</p>
                        <RichText text={current.lore} />
                      </div>
                    )}

                    <div className="text-[11px] font-mono text-cyan-300/90 mt-2">
                      Tap anywhere on card or press Space to reveal ↓
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="p-4 rounded-xl corrupted-stripe border border-rose-500/35 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-mono text-rose-300 font-semibold">[SPECIFICATION CORRUPTED]</p>
                        <p className="text-xs text-slate-400 mt-0.5">Recall the exact {tpl.specLabel.toLowerCase()} from blank memory.</p>
                      </div>
                      <button type="button" onClick={() => setHintShown((v) => !v)} className="btn shrink-0 !text-violet-300 !border-violet-500/40 cursor-pointer">
                        {hintShown ? 'Hide Hint' : '💡 Lore Hint'}
                      </button>
                    </div>

                    {hintShown && (
                      <div className="p-4 rounded-xl bg-violet-950/25 border border-violet-500/35 text-sm text-violet-100 animate-in">
                        <p className="hud-label mb-1">First-Principles Hint</p>
                        <RichText text={current.lore} />
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <label className="hud-label block">Your Cold-Recall Output</label>
                      <textarea
                        rows={4}
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        placeholder="Type the formula, units, definition, or steps from blank memory... ($LaTeX$ supported)"
                        className="input-hud font-mono"
                      />
                      {(lintResult.warnings.length > 0 || cmdCheck.warnings.length > 0) && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5" aria-live="polite">
                          {[...cmdCheck.warnings, ...lintResult.warnings].map((w, i) => (
                            <span
                              key={`${w.code}-${i}`}
                              title={w.detail}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-950/55 border border-amber-500/45 text-[10px] font-mono text-amber-200"
                            >
                              <span>⚠</span>
                              <span>{w.label}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}

                <button type="button" onClick={() => setRevealed(true)} className="btn btn-primary w-full !py-3 text-sm glow-violet cursor-pointer shrink-0">
                  Run Diagnostic &amp; Reveal Spec
                </button>
              </div>
            ) : (
              <div className="space-y-4 animate-in flex-1 flex flex-col">
                <div className="space-y-3 flex-1">
                  {mode === 'type' && draft.trim() ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="p-4 rounded-xl bg-void border border-slate-700 space-y-1">
                        <p className="hud-label !text-slate-400">Your Cold Recall</p>
                        <div className="text-sm font-mono text-slate-200 whitespace-pre-wrap">
                          <RichMathText text={draft} />
                        </div>
                      </div>
                      <div className="p-4 rounded-xl bg-void border border-cyan-500/40 space-y-1">
                        <p className="hud-label !text-cyan-300">Target Spec</p>
                        <RichText text={current.examSpec} className="text-sm font-mono text-cyan-100" />
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 rounded-xl bg-void border border-cyan-500/40 space-y-1">
                      <p className="hud-label !text-cyan-300">Target Spec</p>
                      <RichText text={current.examSpec} className="text-sm font-mono text-cyan-100" />
                    </div>
                  )}

                  {current.equationConfig && <EquationSandbox config={current.equationConfig} compact />}

                  <div className="p-4 rounded-xl bg-violet-950/20 border border-violet-500/25 space-y-1">
                    <p className="hud-label">First-Principles Lore</p>
                    <RichText text={current.lore} className="text-sm text-slate-200" />
                  </div>

                  {current.negativeTrap && (
                    <div className="p-4 rounded-xl bg-rose-950/20 border border-rose-500/30 space-y-1">
                      <p className="hud-label !text-rose-300">Negative Curio Trap</p>
                      <RichText text={current.negativeTrap} className="text-sm text-rose-100" />
                    </div>
                  )}
                </div>

                <div className="space-y-2 pt-1 shrink-0 pb-[env(safe-area-inset-bottom)]">
                  <div className="flex flex-wrap items-center justify-center gap-1.5 text-[10px] font-mono">
                    <span className="text-slate-500">Optional miss tag:</span>
                    {['Careless', 'Forgotten', 'Unlearned'].map((tag) => {
                      const active = errorTag === tag;
                      const tone = tag === 'Careless'
                        ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                        : tag === 'Forgotten'
                          ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200'
                          : 'bg-rose-500/20 border-rose-400/60 text-rose-200';
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => setErrorTag((prev) => (prev === tag ? null : tag))}
                          className={`px-2 py-0.5 rounded-lg border cursor-pointer transition-colors ${active ? tone : 'bg-void border-slate-800 text-slate-400 hover:text-slate-200'}`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {ratingButtons.map((btn) => (
                      <button
                        key={btn.key}
                        type="button"
                        onClick={() => handleGrade(btn.key)}
                        className={`btn min-h-12 !py-2.5 flex-col !gap-0.5 font-bold cursor-pointer ${btn.cls}`}
                      >
                        <span>{btn.label}</span>
                        <span className="text-[10px] opacity-80 font-normal">
                          {btn.sub} <span className="hidden sm:inline opacity-60">[{btn.hotkey}]</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <div className="hidden sm:flex items-center justify-center gap-3 text-[9px] font-mono text-slate-500 pt-1 border-t border-slate-800/70">
              <span><kbd className="px-1 rounded bg-abyss border border-slate-700">Space</kbd> Flip / Cloze</span>
              <span><kbd className="px-1 rounded bg-abyss border border-slate-700">1–4</kbd> SM-2 Grade</span>
              <span><kbd className="px-1 rounded bg-abyss border border-slate-700">D</kbd> Scratchpad</span>
              <span><kbd className="px-1 rounded bg-abyss border border-slate-700">H</kbd> Ask Herta Why</span>
            </div>
          </>
        )}
      </div>
      )}

      {!commuteFullscreen && <DecayForecastChart compact />}
    </div>
  );
}
