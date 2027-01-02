import React, { useMemo, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { formulaStore, formulaActions } from '../../store/formulaStore.js';
import { hertaActions } from '../../store/hertaStore.js';
import { updateSettings } from '../../services/settings.js';
import { RichMathText } from '../common/RichMathText.js';
import { STARTER_FORMULAS, FORMULA_SUBJECTS } from '../../lib/starterFormulas.js';
import { PERIODIC_ELEMENTS, CATEGORY_LABELS } from '../../lib/periodicTableData.js';
import { calculateMolarMass } from '../../lib/molarMass.js';

const CATEGORY_COLORS = {
  alkali: 'bg-rose-500/20 border-rose-400/45 text-rose-100',
  alkaline: 'bg-amber-500/20 border-amber-400/45 text-amber-100',
  transition: 'bg-cyan-500/15 border-cyan-400/35 text-cyan-100',
  post: 'bg-sky-500/15 border-sky-400/35 text-sky-100',
  metalloid: 'bg-emerald-500/20 border-emerald-400/40 text-emerald-100',
  nonmetal: 'bg-violet-500/20 border-violet-400/45 text-violet-100',
  halogen: 'bg-fuchsia-500/20 border-fuchsia-400/45 text-fuchsia-100',
  noble: 'bg-indigo-500/25 border-indigo-400/50 text-indigo-100',
  lanthanide: 'bg-teal-500/20 border-teal-400/40 text-teal-100',
  actinide: 'bg-orange-500/20 border-orange-400/40 text-orange-100',
};

export function FormulaDrawerModal() {
  const open = useStore(vaultStore, (s) => s.modal === 'formulas');
  const customFormulas = useStore(formulaStore, (s) => s.items);

  const [tab, setTab] = useState('formulas'); // 'formulas' | 'periodic'
  const [subject, setSubject] = useState('All');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ title: '', subject: 'Physics', category: 'Pinned', latex: '', note: '' });

  // Periodic table & molar mass state
  const [selectedEl, setSelectedEl] = useState(PERIODIC_ELEMENTS[28]); // Copper (Cu)
  const [chemInput, setChemInput] = useState('CuSO4.5H2O');

  const allFormulas = useMemo(
    () => [...customFormulas, ...STARTER_FORMULAS],
    [customFormulas],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allFormulas.filter((f) => {
      if (subject === 'Custom' && !f.custom) return false;
      if (subject !== 'All' && subject !== 'Custom' && f.subject !== subject) return false;
      if (!q) return true;
      return `${f.title} ${f.category} ${f.subject} ${f.latex} ${f.note || ''}`.toLowerCase().includes(q);
    });
  }, [allFormulas, subject, query]);

  const molar = useMemo(() => calculateMolarMass(chemInput), [chemInput]);

  if (!open) return null;

  const copyLatex = async (latex) => {
    try {
      await navigator.clipboard.writeText(latex);
      vaultActions.toast('Copied LaTeX.', 'success');
    } catch {
      vaultActions.toast('Clipboard unavailable.', 'warn');
    }
  };

  const sendToHerta = (formula) => {
    updateSettings({ ui: { dockOpen: true } });
    hertaActions.sendMessage(`Apply this formula to an IGCSE worked example and highlight common unit traps:\n\n**${formula.title}**\n$$${formula.latex}$$`);
    vaultActions.setModal(null);
  };

  const saveCustom = (e) => {
    e.preventDefault();
    if (!draft.title.trim() || !draft.latex.trim()) return;
    formulaActions.addFormula(draft);
    setDraft({ title: '', subject: 'Physics', category: 'Pinned', latex: '', note: '' });
    setAdding(false);
    vaultActions.toast('Pinned custom formula.', 'success');
  };

  // Build 18-col rows for periods 1..7 + gap + 8..9 (f-block)
  const mainElements = PERIODIC_ELEMENTS.filter((e) => e.period <= 7);
  const fBlock = PERIODIC_ELEMENTS.filter((e) => e.period >= 8);

  return (
    <div
      className="fixed inset-0 z-[65] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      onClick={() => vaultActions.setModal(null)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Formula Drawer and Periodic Table"
        className="glass-strong hud-corners rounded-2xl w-full max-w-5xl max-h-[90dvh] flex flex-col overflow-hidden border border-cyan-500/40 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-void/70">
          <div className="flex items-center gap-2">
            <span className="text-cyan-300 text-sm font-mono font-bold">∑ Formula Drawer & Periodic Table</span>
            <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-void border border-slate-700 text-slate-400">Alt+F</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTab('formulas')}
              className={`px-2.5 py-1 rounded-lg text-xs font-mono border cursor-pointer ${tab === 'formulas' ? 'chip-active' : 'border-slate-800 text-slate-400'}`}
            >
              📐 Formulas ({allFormulas.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('periodic')}
              className={`px-2.5 py-1 rounded-lg text-xs font-mono border cursor-pointer ${tab === 'periodic' ? 'chip-active' : 'border-slate-800 text-slate-400'}`}
            >
              ⚗ Periodic Table & Mr
            </button>
            <button
              type="button"
              onClick={() => vaultActions.setModal(null)}
              className="btn !py-1 !px-2 text-xs cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-3">
          {tab === 'formulas' ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search equations, gas tests, ions, identities..."
                  className="input-hud flex-1 min-w-[200px] text-xs font-mono"
                />
                <div className="flex flex-wrap gap-1">
                  {FORMULA_SUBJECTS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSubject(s)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-mono border cursor-pointer ${subject === s ? 'chip-active' : 'bg-void border-slate-800 text-slate-400'}`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setAdding((v) => !v)}
                  className="btn btn-primary !py-1.5 !text-[11px] cursor-pointer"
                >
                  {adding ? 'Cancel' : '+ Pin Formula'}
                </button>
              </div>

              {adding && (
                <form onSubmit={saveCustom} className="p-3 rounded-xl bg-void/90 border border-violet-500/35 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    required
                    value={draft.title}
                    onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                    placeholder="Title (e.g. Cycloidal Reduction Ratio)"
                    className="input-hud text-xs"
                  />
                  <div className="flex gap-2">
                    <select
                      value={draft.subject}
                      onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
                      className="input-hud text-xs"
                    >
                      <option>Physics</option>
                      <option>Maths</option>
                      <option>Chemistry</option>
                      <option>Robotics</option>
                      <option>Custom</option>
                    </select>
                    <input
                      value={draft.category}
                      onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                      placeholder="Category"
                      className="input-hud text-xs flex-1"
                    />
                  </div>
                  <input
                    required
                    value={draft.latex}
                    onChange={(e) => setDraft({ ...draft, latex: e.target.value })}
                    placeholder="LaTeX expression (e.g. i = \\frac{N_r}{N_r - N_p})"
                    className="input-hud text-xs font-mono sm:col-span-2"
                  />
                  <input
                    value={draft.note}
                    onChange={(e) => setDraft({ ...draft, note: e.target.value })}
                    placeholder="Short reminder or unit trap (optional)"
                    className="input-hud text-xs sm:col-span-2"
                  />
                  <div className="sm:col-span-2 flex justify-end">
                    <button type="submit" className="btn btn-primary !text-xs cursor-pointer">Save Formula</button>
                  </div>
                </form>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {filtered.map((f) => (
                  <div key={f.id} className="p-3 rounded-xl bg-void/80 border border-slate-800 hover:border-cyan-500/40 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[10px] font-mono text-cyan-300">{f.subject} • {f.category}{f.custom ? ' • PINNED' : ''}</div>
                        <div className="text-sm font-bold text-white">{f.title}</div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button type="button" onClick={() => copyLatex(f.latex)} className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] font-mono text-slate-300 hover:text-white cursor-pointer">Copy</button>
                        <button type="button" onClick={() => sendToHerta(f)} className="px-1.5 py-0.5 rounded bg-violet-600/20 border border-violet-500/40 text-[10px] font-mono text-violet-200 hover:bg-violet-600/35 cursor-pointer">Herta</button>
                        {f.custom && (
                          <button type="button" onClick={() => formulaActions.deleteFormula(f.id)} className="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/35 text-[10px] font-mono text-rose-300 cursor-pointer">✕</button>
                        )}
                      </div>
                    </div>
                    <div className="overflow-x-auto max-w-full py-1 px-2 rounded bg-abyss/80 border border-slate-800/80 text-sm text-cyan-100">
                      <RichMathText text={`$$${f.latex}$$`} />
                    </div>
                    {f.note && <div className="text-[11px] text-slate-400">{f.note}</div>}
                  </div>
                ))}
                {filtered.length === 0 && (
                  <div className="col-span-full py-10 text-center text-xs font-mono text-slate-500">
                    No formulas matched &ldquo;{query}&rdquo;.
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-4">
              {/* Molar Mass Calculator */}
              <div className="p-3 rounded-xl bg-void/90 border border-cyan-500/35 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-mono font-bold text-cyan-300">Molar Mass & % Composition Calculator (Zero-eval parser)</div>
                  <div className="flex flex-wrap gap-1">
                    {['CuSO4.5H2O', 'Ca(NO3)2', 'Na2CO3.10H2O', 'H2SO4', 'C6H12O6'].map((ex) => (
                      <button
                        key={ex}
                        type="button"
                        onClick={() => setChemInput(ex)}
                        className="px-1.5 py-0.5 rounded text-[10px] font-mono border border-slate-700 text-slate-300 hover:border-cyan-400 cursor-pointer"
                      >
                        {ex}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="text"
                  aria-label="Chemical formula"
                  value={chemInput}
                  onChange={(e) => setChemInput(e.target.value)}
                  placeholder="e.g. CuSO4.5H2O or Ca(NO3)2"
                  className="input-hud font-mono text-sm"
                />
                {molar.ok ? (
                  <div className="space-y-2">
                    <div className="text-sm font-mono text-white">
                      M<sub>r</sub>({molar.formula}) = <span className="text-emerald-300 font-bold">{molar.molarMass} g/mol</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {molar.elements.map((el) => (
                        <div key={el.symbol} className="px-2 py-1 rounded-lg bg-abyss border border-slate-800 text-[11px] font-mono">
                          <span className="text-cyan-300 font-bold">{el.symbol}</span>×{el.count}:{' '}
                          <span className="text-slate-200">{el.contribution}</span>{' '}
                          <span className="text-amber-300">({el.percent}%)</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="text-xs font-mono text-rose-300">{molar.error}</div>
                )}
              </div>

              {/* Selected Element Card */}
              {selectedEl && (
                <div className="p-3 rounded-xl bg-void/80 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className={`w-12 h-12 rounded-xl border flex flex-col items-center justify-center font-mono ${CATEGORY_COLORS[selectedEl.category] || 'border-slate-700'}`}>
                      <span className="text-[9px] leading-none">{selectedEl.number}</span>
                      <span className="text-lg font-extrabold leading-tight">{selectedEl.symbol}</span>
                    </div>
                    <div>
                      <div className="text-sm font-bold text-white">{selectedEl.name} <span className="text-xs font-mono text-slate-400">({CATEGORY_LABELS[selectedEl.category] || selectedEl.category})</span></div>
                      <div className="text-xs font-mono text-slate-300">A<sub>r</sub>: <span className="text-emerald-300">{selectedEl.mass}</span> • Config: <span className="text-cyan-200">{selectedEl.config}</span> • Common Ions: <span className="text-amber-300">{selectedEl.ions}</span></div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setChemInput((prev) => `${prev}${selectedEl.symbol}`)}
                    className="btn !py-1 !text-[11px] cursor-pointer"
                  >
                    + Append {selectedEl.symbol}
                  </button>
                </div>
              )}

              {/* 18-Column Interactive Periodic Table */}
              <div className="overflow-x-auto max-w-full pb-2">
                <div className="min-w-[780px] space-y-1">
                  <div
                    className="grid gap-1"
                    style={{ gridTemplateColumns: 'repeat(18, minmax(38px, 1fr))', gridTemplateRows: 'repeat(7, minmax(42px, auto))' }}
                  >
                    {mainElements.map((el) => {
                      const active = selectedEl?.number === el.number;
                      return (
                        <button
                          key={el.number}
                          type="button"
                          onClick={() => setSelectedEl(el)}
                          title={`${el.name} (${el.mass})`}
                          style={{ gridColumn: el.group, gridRow: el.period }}
                          className={`rounded border p-0.5 flex flex-col items-center justify-center font-mono transition-transform cursor-pointer ${CATEGORY_COLORS[el.category] || 'border-slate-700'} ${active ? 'ring-2 ring-white scale-105 z-10' : 'hover:scale-105'}`}
                        >
                          <span className="text-[8px] opacity-75 leading-none">{el.number}</span>
                          <span className="text-[11px] font-bold leading-tight">{el.symbol}</span>
                          <span className="text-[7px] opacity-70 leading-none">{el.mass}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div
                    className="grid gap-1 pt-2"
                    style={{ gridTemplateColumns: 'repeat(18, minmax(38px, 1fr))', gridTemplateRows: 'repeat(2, minmax(40px, auto))' }}
                  >
                    {fBlock.map((el) => {
                      const active = selectedEl?.number === el.number;
                      return (
                        <button
                          key={el.number}
                          type="button"
                          onClick={() => setSelectedEl(el)}
                          title={`${el.name} (${el.mass})`}
                          style={{ gridColumn: el.group, gridRow: el.period - 7 }}
                          className={`rounded border p-0.5 flex flex-col items-center justify-center font-mono cursor-pointer ${CATEGORY_COLORS[el.category] || 'border-slate-700'} ${active ? 'ring-2 ring-white scale-105 z-10' : 'hover:scale-105'}`}
                        >
                          <span className="text-[8px] opacity-75 leading-none">{el.number}</span>
                          <span className="text-[11px] font-bold leading-tight">{el.symbol}</span>
                          <span className="text-[7px] opacity-70 leading-none">{el.mass}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
