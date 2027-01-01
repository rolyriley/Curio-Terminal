import React, { useMemo, useRef, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import {
  parseSubjectPack,
  diffIncomingPack,
  applyPackImportResolutions,
} from '../../lib/packPortability.js';
import { importMarkdownZipOrEntries } from '../../lib/markdownBridge.js';

const KIND_STYLE = {
  new: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200',
  updated: 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200',
  conflict: 'bg-amber-500/15 border-amber-500/45 text-amber-200',
  identical: 'bg-slate-800 border-slate-700 text-slate-400',
};

export function PackImportModal() {
  const open = useStore(vaultStore, (s) => s.modal === 'pack-import');
  const localCurios = useStore(vaultStore, (s) => s.curios);
  const localSectors = useStore(vaultStore, (s) => s.sectors);

  const [pack, setPack] = useState(null);
  const [resolutions, setResolutions] = useState({});
  const [filterKind, setFilterKind] = useState('all');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const fileRef = useRef(null);

  const diff = useMemo(
    () => (pack ? diffIncomingPack(pack, localCurios) : null),
    [pack, localCurios],
  );

  if (!open) return null;

  const reset = () => {
    setPack(null);
    setResolutions({});
    setFilterKind('all');
    setError('');
  };

  const handleFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter(Boolean);
    if (files.length === 0) return;
    setLoading(true);
    setError('');
    try {
      const first = files[0];
      const name = String(first.name || '').toLowerCase();
      let parsedPack;
      if (name.endsWith('.json')) {
        const text = await first.text();
        parsedPack = parseSubjectPack(text);
      } else if (name.endsWith('.zip')) {
        const buf = await first.arrayBuffer();
        parsedPack = await importMarkdownZipOrEntries(buf);
      } else if (files.every((f) => f.name.toLowerCase().endsWith('.md'))) {
        const entries = await Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() })));
        parsedPack = await importMarkdownZipOrEntries(entries);
      } else {
        throw new Error('Unsupported file type. Select .curio-pack.json, .md file(s), or a .zip of Markdown notes.');
      }
      setPack(parsedPack);
      const computed = diffIncomingPack(parsedPack, localCurios);
      const initial = {};
      computed.items.forEach((it) => { initial[it.key] = it.defaultAction; });
      setResolutions(initial);
    } catch (err) {
      setError(err?.message || 'Could not parse incoming pack.');
    } finally {
      setLoading(false);
    }
  };

  const setBulkAction = (kindFilter, action) => {
    if (!diff) return;
    setResolutions((prev) => {
      const next = { ...prev };
      diff.items.forEach((it) => {
        if (kindFilter === 'all' || it.kind === kindFilter) {
          if (it.kind === 'new' && action !== 'keep_mine') next[it.key] = 'import_new';
          else if (it.kind === 'new') next[it.key] = 'keep_mine';
          else next[it.key] = action;
        }
      });
      return next;
    });
  };

  const handleApply = () => {
    if (!pack || !diff) return;
    const result = applyPackImportResolutions({
      diffItems: diff.items,
      resolutions,
      localCurios,
      localSectors,
      incomingSectors: pack.sectors,
    });
    vaultActions.applyPackImport(result);
    const { stats } = result;
    vaultActions.toast(
      `Imported ${stats.importedNew} new, merged ${stats.mergedPreservingSm2} (SM-2 preserved), replaced ${stats.takenIncoming}.`,
      'success',
    );
    reset();
    vaultActions.setModal(null);
  };

  const visibleItems = diff
    ? diff.items.filter((it) => filterKind === 'all' || it.kind === filterKind)
    : [];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={() => { reset(); vaultActions.setModal(null); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Git-Style Pack Importer"
        className="glass-strong hud-corners rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden animate-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 p-4 border-b border-slate-800 flex items-center justify-between gap-2">
          <div>
            <span className="hud-label">Git-Style Diff Importer</span>
            <h2 className="text-lg font-extrabold text-white">
              {pack ? (pack.meta?.title || 'Incoming Pack') : 'Import .curio-pack.json / Obsidian .md / .zip'}
            </h2>
          </div>
          <button type="button" onClick={() => { reset(); vaultActions.setModal(null); }} className="btn !px-2.5 !py-1 cursor-pointer">✕</button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
          {error && (
            <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/45 text-xs font-mono text-rose-200">
              ⚠ {error}
            </div>
          )}

          {!pack ? (
            <div className="p-10 rounded-2xl bg-void/70 border border-dashed border-violet-500/45 text-center space-y-3">
              <div className="text-2xl">📦</div>
              <p className="text-xs text-slate-300 max-w-md mx-auto">
                Load a sanitized <code>.curio-pack.json</code>, one or more Obsidian <code>.md</code> files, or a <code>.zip</code> archive. Personal SM-2 review intervals are never silently overwritten.
              </p>
              <button
                type="button"
                disabled={loading}
                onClick={() => fileRef.current?.click()}
                className="btn btn-primary cursor-pointer"
              >
                {loading ? 'Parsing…' : 'Choose Pack / .md / .zip'}
              </button>
              <input
                ref={fileRef}
                type="file"
                multiple
                accept=".json,.md,.zip,application/json,application/zip,text/markdown"
                className="hidden"
                onChange={(e) => { handleFiles(e.target.files); e.target.value = ''; }}
              />
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    ['all', `All (${diff.items.length})`],
                    ['new', `New (${diff.summary.newCount})`],
                    ['updated', `Updated (${diff.summary.updatedCount})`],
                    ['conflict', `Conflict (${diff.summary.conflictCount})`],
                    ['identical', `Identical (${diff.summary.identicalCount})`],
                  ].map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setFilterKind(k)}
                      className={`px-2 py-1 rounded-lg border cursor-pointer ${filterKind === k ? 'chip-active' : 'bg-void border-slate-800 text-slate-400'}`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1">
                  <button type="button" onClick={() => setBulkAction('new', 'import_new')} className="btn !py-0.5 !px-2 !text-[10px] cursor-pointer">Import All New</button>
                  <button type="button" onClick={() => setBulkAction('updated', 'merge_preserve_sm2')} className="btn !py-0.5 !px-2 !text-[10px] cursor-pointer">Merge Updated (Keep SM-2)</button>
                  <button type="button" onClick={() => setBulkAction('conflict', 'keep_mine')} className="btn !py-0.5 !px-2 !text-[10px] cursor-pointer">Keep All Conflicts</button>
                </div>
              </div>

              <div className="space-y-2">
                {visibleItems.map((it) => {
                  const chosen = resolutions[it.key] || it.defaultAction;
                  return (
                    <div key={it.key} className="p-3 rounded-xl bg-void/85 border border-slate-800 flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono uppercase border ${KIND_STYLE[it.kind]}`}>
                            {it.kind}
                          </span>
                          <span className="text-xs font-bold text-white truncate">{it.incoming.title}</span>
                        </div>
                        {it.changedFields.length > 0 && (
                          <div className="text-[10px] font-mono text-slate-400">
                            Changed: <span className="text-cyan-300">{it.changedFields.join(', ')}</span>
                          </div>
                        )}
                        {it.local && (
                          <div className="text-[10px] font-mono text-slate-500">
                            Your SM-2: interval {it.local.intervalDays || 0}d • ease {it.local.easeFactor || 2.5} • streak {it.local.streak || 0}
                          </div>
                        )}
                      </div>
                      <select
                        value={chosen}
                        onChange={(e) => setResolutions((p) => ({ ...p, [it.key]: e.target.value }))}
                        className="input-hud !w-56 !py-1 !text-[10px] font-mono shrink-0"
                      >
                        {it.kind === 'new' ? (
                          <>
                            <option value="import_new">Import New</option>
                            <option value="keep_mine">Skip</option>
                          </>
                        ) : (
                          <>
                            <option value="merge_preserve_sm2">Merge Content — Preserve My SM-2</option>
                            <option value="keep_mine">Keep Mine</option>
                            <option value="take_incoming">Take Incoming (Replace)</option>
                          </>
                        )}
                      </select>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {pack && (
          <div className="shrink-0 p-3 border-t border-slate-800 flex items-center justify-between gap-2 bg-void/60">
            <button type="button" onClick={reset} className="btn cursor-pointer">Pick Different File</button>
            <button type="button" onClick={handleApply} className="btn btn-primary cursor-pointer">Apply Import Resolutions</button>
          </div>
        )}
      </div>
    </div>
  );
}
