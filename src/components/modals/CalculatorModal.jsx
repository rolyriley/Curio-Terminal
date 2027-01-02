import React, { useMemo, useRef, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { evaluateScientific, convertBases } from '../../lib/scientificCalc.js';
import { generateTruthTable } from '../../lib/logicGateParser.js';

const CALC_KEYS = [
  'sin(', 'cos(', 'tan(', 'sqrt(', 'ln(',
  'log(', '(', ')', '^', '!',
  '7', '8', '9', '/', 'pi',
  '4', '5', '6', '*', 'e',
  '1', '2', '3', '-', 'ans',
  '0', '.', '%', '+', '=',
];

export function CalculatorModal() {
  const open = useStore(vaultStore, (s) => s.modal === 'calculator');
  const [tab, setTab] = useState('sci'); // 'sci' | 'base' | 'logic'
  const [expr, setExpr] = useState('sin(30) + 2k * 0.5m');
  const [angleMode, setAngleMode] = useState('DEG');
  const [ans, setAns] = useState(0);
  const [history, setHistory] = useState([]);

  // Base converter
  const [baseInput, setBaseInput] = useState('255');
  const [fromBase, setFromBase] = useState(10);

  // Logic gates
  const [boolExpr, setBoolExpr] = useState('(A AND B) OR NOT C');

  // Desktop draggable position
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const dragRef = useRef(null);

  const baseRes = useMemo(() => convertBases(baseInput, fromBase), [baseInput, fromBase]);
  const truth = useMemo(() => generateTruthTable(boolExpr), [boolExpr]);

  if (!open) return null;

  const evalCurrent = () => {
    const res = evaluateScientific(expr, { angleMode, ans });
    if (res.ok) {
      setAns(res.value);
      setHistory((prev) => [{ expr, result: res.formatted, mode: angleMode }, ...prev.slice(0, 11)]);
    } else {
      setHistory((prev) => [{ expr, result: res.error, error: true, mode: angleMode }, ...prev.slice(0, 11)]);
    }
  };

  const onKeyBtn = (k) => {
    if (k === '=') {
      evalCurrent();
    } else {
      setExpr((prev) => `${prev}${k}`);
    }
  };

  const onDragStart = (e) => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) return;
    if (e.target.closest('button')) return;
    dragRef.current = { startX: e.clientX - pos.x, startY: e.clientY - pos.y };
    const onMove = (ev) => {
      if (!dragRef.current) return;
      setPos({ x: ev.clientX - dragRef.current.startX, y: ev.clientY - dragRef.current.startY });
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div className="fixed inset-0 z-[66] pointer-events-none flex items-end md:items-center justify-center p-2 sm:p-4">
      <div
        role="dialog"
        aria-modal="false"
        aria-label="Scientific Calculator, Base Converter and Logic Gates"
        style={{ transform: `translate(${pos.x}px, ${pos.y}px)` }}
        className="pointer-events-auto glass-strong hud-corners rounded-2xl w-full max-w-lg max-h-[88dvh] flex flex-col overflow-hidden border border-violet-400/50 shadow-2xl"
      >
        <div
          onPointerDown={onDragStart}
          className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between gap-2 bg-void/90 md:cursor-move select-none"
        >
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono font-bold text-violet-200">🧮 Calc & CS Sandbox</span>
            <span className="px-1.5 py-0.5 rounded text-[9px] font-mono border border-slate-700 text-slate-400">Alt+C</span>
          </div>
          <button
            type="button"
            onClick={() => vaultActions.setModal(null)}
            className="btn !py-0.5 !px-2 text-xs cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="flex gap-1 px-3 py-2 border-b border-slate-800 bg-abyss/70">
          {[
            ['sci', 'Scientific'],
            ['base', 'BIN / DEC / HEX'],
            ['logic', 'Logic Gates'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border cursor-pointer ${tab === id ? 'chip-active' : 'border-slate-800 text-slate-400'}`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
          {tab === 'sci' && (
            <>
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                <div className="flex gap-1">
                  {['DEG', 'RAD'].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setAngleMode(m)}
                      className={`px-2 py-0.5 rounded border cursor-pointer ${angleMode === m ? 'chip-active' : 'border-slate-700 text-slate-400'}`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <span className="text-slate-400 truncate">Ans = <span className="text-cyan-300">{ans}</span></span>
                <button type="button" onClick={() => setExpr('')} className="text-rose-300 hover:underline cursor-pointer">CLR</button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  evalCurrent();
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  aria-label="Calculator expression"
                  value={expr}
                  onChange={(e) => setExpr(e.target.value)}
                  placeholder="e.g. 2k * 4.7u + sin(30)"
                  className="input-hud font-mono text-sm flex-1"
                />
                <button type="submit" className="btn btn-primary !px-3 cursor-pointer">=</button>
              </form>
              <div className="text-[10px] font-mono text-slate-500">
                SI suffixes: n, u, µ, m, k, M, G • Zero-eval parser • Functions: sin/cos/tan/asin/ln/log/log2/sqrt/cbrt/abs/exp
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {CALC_KEYS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => onKeyBtn(k)}
                    className={`py-2 rounded-lg text-xs font-mono border cursor-pointer ${
                      k === '='
                        ? 'bg-violet-600/40 border-violet-400 text-white font-bold'
                        : 'bg-void border-slate-800 text-slate-200 hover:border-cyan-400/50'
                    }`}
                  >
                    {k}
                  </button>
                ))}
              </div>
              {history.length > 0 && (
                <div className="space-y-1 max-h-36 overflow-y-auto pt-1 border-t border-slate-800">
                  {history.map((h, i) => (
                    <div key={`${h.expr}-${i}`} className="flex items-center justify-between gap-2 text-[11px] font-mono px-2 py-1 rounded bg-void/70">
                      <button type="button" onClick={() => setExpr(h.expr)} className="text-slate-400 hover:text-white truncate cursor-pointer">
                        {h.expr} <span className="text-[9px]">[{h.mode}]</span>
                      </button>
                      <span className={h.error ? 'text-rose-300 shrink-0' : 'text-emerald-300 font-bold shrink-0'}>
                        {h.result}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'base' && (
            <div className="space-y-3">
              <div className="flex gap-1.5">
                {[
                  [10, 'Denary (10)'],
                  [2, 'Binary (2)'],
                  [16, 'Hex (16)'],
                ].map(([b, label]) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setFromBase(b)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border cursor-pointer ${fromBase === b ? 'chip-active' : 'border-slate-800 text-slate-400'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={baseInput}
                onChange={(e) => setBaseInput(e.target.value)}
                placeholder={fromBase === 2 ? '11111111' : fromBase === 16 ? 'FF' : '255'}
                className="input-hud font-mono text-sm"
              />
              {baseRes.ok && !baseRes.empty ? (
                <div className="space-y-2 text-xs font-mono">
                  <div className="p-2.5 rounded-xl bg-void border border-slate-800 flex justify-between"><span className="text-slate-400">DEC</span><span className="text-white font-bold select-all">{baseRes.dec}</span></div>
                  <div className="p-2.5 rounded-xl bg-void border border-slate-800 flex justify-between gap-2"><span className="text-slate-400">BIN</span><span className="text-cyan-300 font-bold break-all text-right select-all">{baseRes.bin}</span></div>
                  <div className="p-2.5 rounded-xl bg-void border border-slate-800 flex justify-between"><span className="text-slate-400">HEX</span><span className="text-violet-300 font-bold select-all">{baseRes.hex}</span></div>
                </div>
              ) : baseRes.error ? (
                <div className="text-xs font-mono text-rose-300">{baseRes.error}</div>
              ) : null}
            </div>
          )}

          {tab === 'logic' && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1">
                {['(A AND B) OR NOT C', 'A XOR B', '(A NAND B) NOR C', 'A XNOR B'].map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => setBoolExpr(ex)}
                    className="px-2 py-0.5 rounded text-[10px] font-mono border border-slate-700 text-slate-300 hover:border-cyan-400 cursor-pointer"
                  >
                    {ex}
                  </button>
                ))}
              </div>
              <input
                type="text"
                aria-label="Boolean expression"
                value={boolExpr}
                onChange={(e) => setBoolExpr(e.target.value)}
                placeholder="e.g. (A AND B) OR NOT C"
                className="input-hud font-mono text-sm"
              />
              {truth.ok ? (
                <>
                  <div className="text-[11px] font-mono text-slate-300">
                    Minterms (Σm): <span className="text-emerald-300 font-bold">[{truth.minterms.join(', ')}]</span>
                    {' • '}{truth.rows.length} rows
                  </div>
                  <div className="overflow-x-auto max-h-60 border border-slate-800 rounded-xl">
                    <table className="w-full text-xs font-mono">
                      <thead className="bg-void sticky top-0">
                        <tr>
                          <th className="px-2 py-1 text-left text-slate-500">#</th>
                          {truth.variables.map((v) => (
                            <th key={v} className="px-2 py-1 text-center text-cyan-300">{v}</th>
                          ))}
                          <th className="px-2 py-1 text-center text-emerald-300">OUT</th>
                        </tr>
                      </thead>
                      <tbody>
                        {truth.rows.map((r) => (
                          <tr key={r.index} className={r.output === 1 ? 'bg-emerald-500/12 text-emerald-100' : 'text-slate-400'}>
                            <td className="px-2 py-1 border-t border-slate-800/70 text-slate-500">{r.index}</td>
                            {truth.variables.map((v) => (
                              <td key={v} className="px-2 py-1 border-t border-slate-800/70 text-center">{r.inputs[v]}</td>
                            ))}
                            <td className={`px-2 py-1 border-t border-slate-800/70 text-center font-bold ${r.output === 1 ? 'text-emerald-300' : ''}`}>
                              {r.output}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="p-2 rounded-lg bg-void/80 border border-slate-800 text-[10px] font-mono text-slate-300 overflow-x-auto">
                    SOP: {truth.canonicalSop}
                  </div>
                </>
              ) : (
                <div className="text-xs font-mono text-rose-300">{truth.error}</div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
