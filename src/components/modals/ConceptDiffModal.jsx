import React, { useMemo, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { diffStore, diffActions } from '../../store/diffStore.js';
import { hertaActions } from '../../store/hertaStore.js';
import { updateSettings } from '../../services/settings.js';
import { buildDiffComparison, buildHertaDiffPrompt } from '../../services/diff/diffModel.js';
import { RichMathText } from '../common/RichMathText.js';

const TONE_CLASSES = {
  violet: 'border-violet-500/30 bg-violet-950/20 text-violet-300',
  cyan: 'border-cyan-500/35 bg-void/90 text-cyan-300',
  amber: 'border-amber-500/35 bg-amber-950/15 text-amber-300',
  rose: 'border-rose-500/30 bg-rose-950/20 text-rose-300',
};

export function ConceptDiffModal() {
  const open = useStore(vaultStore, (s) => s.modal === 'concept-diff');
  const curios = useStore(vaultStore, (s) => s.curios);
  const slotAId = useStore(diffStore, (s) => s.slotAId);
  const slotBId = useStore(diffStore, (s) => s.slotBId);
  const savedDiffs = useStore(diffStore, (s) => s.savedDiffs);
  const syncMode = useStore(diffStore, (s) => s.syncMode);

  const [notes, setNotes] = useState('');

  const curioA = useMemo(() => curios.find((c) => c.id === slotAId) || null, [curios, slotAId]);
  const curioB = useMemo(() => curios.find((c) => c.id === slotBId) || null, [curios, slotBId]);
  const rows = useMemo(() => buildDiffComparison(curioA, curioB), [curioA, curioB]);

  if (!open) return null;

  const handleAskHerta = () => {
    if (!curioA || !curioB) {
      vaultActions.toast('Select both Concept A and Concept B first.', 'warn');
      return;
    }
    const prompt = buildHertaDiffPrompt(curioA, curioB);
    vaultActions.setModal(null);
    updateSettings({ ui: { dockOpen: true } });
    hertaActions.sendMessage(prompt);
  };

  const handleSave = () => {
    const saved = diffActions.saveCurrentDiff(notes);
    if (saved) setNotes('');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={() => vaultActions.setModal(null)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Concept Diff Matrix"
        className="glass-strong hud-corners rounded-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden border border-violet-400/40 animate-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="hud-label">Contrast Engine • {syncMode === 'cloud' ? 'Cloud Synced' : 'Local'}</span>
            <h2 className="text-lg font-extrabold text-white">Concept Diff Matrix</h2>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={!curioA || !curioB || curioA.id === curioB.id}
              onClick={handleAskHerta}
              className="btn !py-1.5 !text-[11px] !border-cyan-400/50 !text-cyan-200 bg-cyan-500/10 hover:bg-cyan-500/20 cursor-pointer"
            >
              ◈ Ask Herta: Mark-Scheme Distinctions
            </button>
            <button type="button" onClick={() => vaultActions.setModal(null)} className="btn !px-2.5 !py-1 cursor-pointer">✕</button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          {/* Pickers */}
          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-2 items-end">
            <div>
              <label className="hud-label !text-cyan-300 block mb-1">Concept A</label>
              <select
                value={slotAId || ''}
                onChange={(e) => diffActions.setSlots(e.target.value, slotBId)}
                className="input-hud font-mono text-xs"
              >
                <option value="">Select Curio A...</option>
                {curios.map((c) => (
                  <option key={c.id} value={c.id}>{c.title}</option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => diffActions.swapSlots()}
              title="Swap A and B"
              className="btn !px-3 !py-2 cursor-pointer"
            >
              ⇄
            </button>

            <div>
              <label className="hud-label !text-violet-300 block mb-1">Concept B</label>
              <select
                value={slotBId || ''}
                onChange={(e) => diffActions.setSlots(slotAId, e.target.value)}
                className="input-hud font-mono text-xs"
              >
                <option value="">Select Curio B...</option>
                {curios.map((c) => (
                  <option key={c.id} value={c.id}>{c.title}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Structured Side-by-Side Comparison */}
          {(!curioA && !curioB) ? (
            <div className="p-8 rounded-xl bg-void/70 border border-slate-800 text-center text-xs font-mono text-slate-400">
              Pin any two Curios from Vault, Repair, or Knowledge Graph (or pick them above) to compare Lore, Exam Spec, Boundary Conditions, and Careless Traps side-by-side.
            </div>
          ) : (
            <div className="space-y-3">
              {rows.map((row) => (
                <div key={row.key} className="space-y-1.5">
                  <div className="hud-label">{row.label}</div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    <div className={`p-3 rounded-xl border text-xs leading-relaxed whitespace-pre-wrap ${TONE_CLASSES[row.tone] || TONE_CLASSES.cyan}`}>
                      <div className="text-[10px] font-mono opacity-75 mb-1 truncate">{curioA?.title || 'Concept A (empty)'}</div>
                      <div className="text-slate-100"><RichMathText text={row.a} /></div>
                    </div>
                    <div className={`p-3 rounded-xl border text-xs leading-relaxed whitespace-pre-wrap ${TONE_CLASSES[row.tone] || TONE_CLASSES.violet}`}>
                      <div className="text-[10px] font-mono opacity-75 mb-1 truncate">{curioB?.title || 'Concept B (empty)'}</div>
                      <div className="text-slate-100"><RichMathText text={row.b} /></div>
                    </div>
                  </div>
                </div>
              ))}

              {/* Save Pair */}
              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-800">
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional contrast note (e.g. 'Use A only when adiabatic')..."
                  className="input-hud flex-1 min-w-52 !py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={!curioA || !curioB || curioA.id === curioB.id}
                  onClick={handleSave}
                  className="btn btn-primary !py-1.5 cursor-pointer"
                >
                  Save Diff Pair
                </button>
              </div>
            </div>
          )}

          {/* Saved Pairs */}
          {savedDiffs.length > 0 && (
            <div className="pt-3 border-t border-slate-800 space-y-2">
              <div className="hud-label">Saved Diff Pairs ({savedDiffs.length})</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {savedDiffs.map((d) => (
                  <div
                    key={d.id}
                    className="p-2.5 rounded-xl bg-void/80 border border-slate-800 hover:border-violet-500/40 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => diffActions.loadSavedDiff(d)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="text-xs font-semibold text-white truncate">
                        {d.titleA} <span className="text-cyan-400">⇄</span> {d.titleB}
                      </div>
                      {d.notes && <div className="text-[10px] text-slate-400 truncate mt-0.5">{d.notes}</div>}
                    </button>
                    <button
                      type="button"
                      onClick={() => diffActions.deleteSavedDiff(d.id)}
                      aria-label={`Delete diff ${d.titleA} and ${d.titleB}`}
                      className="p-1 text-xs text-slate-500 hover:text-rose-400 cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
