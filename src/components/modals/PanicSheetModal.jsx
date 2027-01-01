import React, { useMemo, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { filterPanicSheetCurios } from '../../lib/panicSheet.js';
import { UNASSIGNED_SECTOR } from '../../lib/constants.js';
import { RichMathText } from '../common/RichMathText.js';

export function PanicSheetModal() {
  const open = useStore(vaultStore, (s) => s.modal === 'panic-sheet');
  const curios = useStore(vaultStore, (s) => s.curios);
  const sectors = useStore(vaultStore, (s) => s.sectors);

  const [filterMode, setFilterMode] = useState('corrupted');
  const [sectorId, setSectorId] = useState('All');

  const sectorMap = useMemo(() => new Map(sectors.map((s) => [s.id, s])), [sectors]);
  const selected = useMemo(
    () => filterPanicSheetCurios(curios, { filterMode, sectorId }),
    [curios, filterMode, sectorId],
  );

  if (!open) return null;

  const filterLabel = filterMode === 'corrupted'
    ? 'All Corrupted'
    : filterMode === 'due'
      ? 'Due for Repair'
      : sectorId === 'All'
        ? 'All Subjects'
        : (sectorMap.get(sectorId)?.name || 'Subject');

  return (
    <div
      id="panic-sheet-print-root"
      className="fixed inset-0 z-[75] bg-black/80 backdrop-blur-sm flex flex-col p-3 sm:p-5 overflow-hidden"
      onClick={() => vaultActions.setModal(null)}
    >
      <div
        className="flex flex-col w-full max-w-5xl mx-auto h-full max-h-[94vh] rounded-2xl overflow-hidden border border-violet-400/40 bg-slate-950 shadow-2xl panic-sheet-shell"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Non-printing Toolbar */}
        <div className="no-print shrink-0 glass-strong px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div>
              <span className="hud-label block !text-[9px]">A4 Ink-Friendly Print / PDF</span>
              <h2 className="text-base font-extrabold text-white">Panic Sheet</h2>
            </div>
            <div className="flex items-center gap-1 bg-void p-1 rounded-xl border border-slate-800 ml-1">
              {[
                ['corrupted', 'All Corrupted'],
                ['due', 'Due for Repair'],
                ['subject', 'By Subject'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilterMode(key)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-mono cursor-pointer ${
                    filterMode === key ? 'chip-active border' : 'text-slate-400 hover:text-white border border-transparent'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {filterMode === 'subject' && (
              <select
                aria-label="Panic sheet subject"
                value={sectorId}
                onChange={(e) => setSectorId(e.target.value)}
                className="input-hud !py-1 !px-2 font-mono text-[11px] !w-auto"
              >
                <option value="All">All Subjects</option>
                {sectors.map((s) => (
                  <option key={s.id} value={s.id}>{s.icon} {s.name}</option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono text-slate-400">
              {selected.length} card{selected.length === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              disabled={selected.length === 0}
              onClick={() => window.print()}
              className="btn btn-primary !py-1.5 !px-3 !text-xs cursor-pointer"
            >
              🖨 Print / Save PDF
            </button>
            <button
              type="button"
              onClick={() => vaultActions.setModal(null)}
              className="btn !py-1.5 !px-2.5 cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Light-Mode 2-Column A4 Preview & Print Sheet */}
        <div className="flex-1 min-h-0 overflow-y-auto bg-slate-200/90 p-3 sm:p-6 panic-sheet-scroll">
          <div className="panic-sheet-document bg-white text-slate-900 max-w-[210mm] mx-auto p-5 sm:p-7 rounded-lg shadow-md border border-slate-300">
            <header className="flex items-end justify-between border-b-2 border-slate-900 pb-2 mb-3">
              <div>
                <h1 className="text-lg font-extrabold tracking-tight text-slate-900">
                  Curio Terminal — Panic Sheet
                </h1>
                <p className="text-[11px] font-mono text-slate-600">
                  Filter: {filterLabel} • {selected.length} card{selected.length === 1 ? '' : 's'}
                </p>
              </div>
              <div className="text-[10px] font-mono text-slate-500">
                {new Date().toLocaleDateString()}
              </div>
            </header>

            {selected.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-600 font-mono">
                No Curios match &ldquo;{filterLabel}&rdquo;. Switch filters above to populate the sheet.
              </div>
            ) : (
              <div className="panic-sheet-grid grid grid-cols-1 md:grid-cols-2 gap-3">
                {selected.map((c) => {
                  const sec = sectorMap.get(c.sectorId) || UNASSIGNED_SECTOR;
                  const tags = Array.isArray(c.tags) ? c.tags.slice(0, 4) : [];
                  return (
                    <article
                      key={c.id}
                      className="panic-sheet-card border border-slate-400 rounded-md p-2.5 bg-white text-slate-900 space-y-1.5"
                    >
                      <div className="border-b border-slate-300 pb-1">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-[12px] font-bold leading-snug text-slate-950">
                            {c.title}
                          </h3>
                          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded border border-slate-400 text-slate-700 shrink-0">
                            {sec.name}
                          </span>
                        </div>
                        {tags.length > 0 && (
                          <div className="text-[9px] font-mono text-slate-500 mt-0.5">
                            {tags.map((t) => `#${t}`).join(' ')}
                          </div>
                        )}
                      </div>

                      {c.examSpec && (
                        <div className="space-y-0.5">
                          <div className="text-[9px] font-mono font-bold uppercase tracking-wider text-slate-700">
                            Exam Spec
                          </div>
                          <RichMathText text={c.examSpec} className="text-[11px] leading-snug text-slate-900" />
                        </div>
                      )}

                      {c.negativeTrap && (
                        <div className="space-y-0.5 pt-1 border-t border-dashed border-slate-300">
                          <div className="text-[9px] font-mono font-bold uppercase tracking-wider text-rose-800">
                            Negative Curio / Trap
                          </div>
                          <RichMathText text={c.negativeTrap} className="text-[10.5px] leading-snug text-slate-800" />
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
