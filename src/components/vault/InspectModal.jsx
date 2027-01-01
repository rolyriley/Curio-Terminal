import React from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { getSectorStyle, TEMPLATES, UNASSIGNED_SECTOR } from '../../lib/constants.js';
import { computeLinks } from '../../lib/wikilinks.js';
import { hertaActions } from '../../store/hertaStore.js';
import { updateSettings } from '../../services/settings.js';
import { RichText } from '../common/RichText.jsx';
import { EquationSandbox } from '../common/EquationSandbox.jsx';
import { diffActions } from '../../store/diffStore.js';

export function InspectModal({ onOpenModel }) {
  const id = useStore(vaultStore, (s) => s.inspectCurioId);
  const curios = useStore(vaultStore, (s) => s.curios);
  const sectors = useStore(vaultStore, (s) => s.sectors);

  if (!id) return null;
  const c = curios.find((x) => x.id === id);
  if (!c) return null;

  const sec = sectors.find((s) => s.id === c.sectorId) || UNASSIGNED_SECTOR;
  const st = getSectorStyle(sec.color);
  const tpl = TEMPLATES[c.template] || TEMPLATES.study;
  const isArchive = c.drillable === false;
  const isRepaired = !isArchive && c.status === 'repaired';
  const { outgoing, backlinks } = computeLinks(curios, c);

  const handleDelete = () => {
    vaultActions.openConfirm('Delete Curio', `Remove "${c.title}" from your Vault?`, () => {
      vaultActions.deleteCurio(c.id);
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => vaultActions.setInspectCurioId(null)}
    >
      <div
        className="glass-strong hud-corners rounded-2xl w-full max-w-2xl max-h-[88vh] overflow-y-auto p-5 space-y-4 animate-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3.5">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`px-2 py-0.5 rounded-lg text-[11px] font-mono border ${st.badge}`}>{sec.icon} {sec.name}</span>
              <span className="px-2 py-0.5 rounded-lg text-[10px] font-mono bg-void border border-slate-800 text-slate-300">{tpl.icon} {tpl.name}</span>
              {c.origin === 'herta' && (
                <span className="px-2 py-0.5 rounded-lg text-[10px] font-mono bg-violet-500/20 border border-violet-400/40 text-violet-200">◈ Herta</span>
              )}
              {isArchive ? (
                <span className="px-2 py-0.5 rounded-lg text-[10px] font-mono bg-violet-500/15 text-violet-300 border border-violet-500/35">ARCHIVE</span>
              ) : isRepaired ? (
                <span className="px-2 py-0.5 rounded-lg text-[10px] font-mono bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">REPAIRED • STREAK {c.streak || 0}</span>
              ) : (
                <span className="px-2 py-0.5 rounded-lg text-[10px] font-mono bg-rose-500/15 text-rose-300 border border-rose-500/35">CORRUPTED</span>
              )}
            </div>
            <h2 className="text-xl font-extrabold text-white break-words">{c.title}</h2>
          </div>
          <button type="button" onClick={() => vaultActions.setInspectCurioId(null)} className="btn !px-2.5 !py-1 cursor-pointer">✕</button>
        </div>

        <div className="space-y-3">
          <div className="p-3.5 rounded-xl bg-violet-950/25 border border-violet-500/25 space-y-1">
            <p className="hud-label">{tpl.loreLabel}</p>
            <RichText text={c.lore} className="text-sm text-slate-200 leading-relaxed" />
          </div>

          <div className="p-3.5 rounded-xl bg-void border border-cyan-500/30 space-y-1">
            <p className="hud-label !text-cyan-300">{tpl.specLabel}</p>
            <RichText text={c.examSpec} className="text-sm font-mono text-cyan-100 leading-relaxed" />
          </div>

          {c.equationConfig && <EquationSandbox config={c.equationConfig} />}

          {c.negativeTrap && (
            <div className="p-3.5 rounded-xl bg-rose-950/20 border border-rose-500/25 space-y-1">
              <p className="hud-label !text-rose-300">{tpl.trapLabel}</p>
              <RichText text={c.negativeTrap} className="text-sm text-rose-100/90 leading-relaxed" />
            </div>
          )}

          {c.modelRef && (
            <div className="p-3 rounded-xl bg-cyan-950/20 border border-cyan-500/40 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10px] font-mono uppercase text-cyan-300">Linked 3D Model ({c.modelRef.format.toUpperCase()})</div>
                <div className="text-xs font-mono text-white truncate">{c.modelRef.name}</div>
                {c.modelRef.meta?.dimensions && (
                  <div className="text-[10px] font-mono text-slate-400">
                    {c.modelRef.meta.dimensions.x} × {c.modelRef.meta.dimensions.y} × {c.modelRef.meta.dimensions.z} mm
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    vaultActions.setInspectCurioId(null);
                    if (onOpenModel) onOpenModel(c);
                    else vaultActions.setCenterTab('lab');
                  }}
                  className="btn btn-primary !py-1.5 cursor-pointer"
                >
                  Open in 3D Lab
                </button>
                <button
                  type="button"
                  onClick={() => vaultActions.attachModelToCurio(c.id, null)}
                  className="btn btn-danger !py-1.5 cursor-pointer"
                >
                  Unlink
                </button>
              </div>
            </div>
          )}

          {c.tags?.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {c.tags.map((t) => (
                <span key={t} className="px-2 py-0.5 rounded-md bg-void border border-slate-800 text-xs font-mono text-teal-300">#{t}</span>
              ))}
            </div>
          )}

          {(outgoing.length > 0 || backlinks.length > 0) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-800">
              <div>
                <p className="text-[10px] font-mono uppercase text-slate-400 mb-1.5">Outgoing Links ({outgoing.length})</p>
                <div className="flex flex-wrap gap-1.5">
                  {outgoing.length > 0
                    ? outgoing.map((x) => (
                      <button key={x.id} type="button" onClick={() => vaultActions.setInspectCurioId(x.id)} className="px-2 py-1 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/25 border border-cyan-500/35 text-xs font-mono text-cyan-300 cursor-pointer">
                        {x.title}
                      </button>
                    ))
                    : <span className="text-xs text-slate-500">None</span>}
                </div>
              </div>
              <div>
                <p className="text-[10px] font-mono uppercase text-slate-400 mb-1.5">Backlinks ({backlinks.length})</p>
                <div className="flex flex-wrap gap-1.5">
                  {backlinks.length > 0
                    ? backlinks.map((x) => (
                      <button key={x.id} type="button" onClick={() => vaultActions.setInspectCurioId(x.id)} className="px-2 py-1 rounded-lg bg-violet-500/10 hover:bg-violet-500/25 border border-violet-500/35 text-xs font-mono text-violet-300 cursor-pointer">
                        {x.title}
                      </button>
                    ))
                    : <span className="text-xs text-slate-500">None</span>}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800">
          <div className="flex flex-wrap gap-1.5">
            {!isArchive && (
              <>
                <button type="button" onClick={() => vaultActions.jumpToRepair(c.id)} className="btn btn-primary cursor-pointer">⚡ Drill Now</button>
                <button type="button" onClick={() => vaultActions.toggleCurioStatus(c.id)} className="btn cursor-pointer">
                  {isRepaired ? 'Mark Corrupted' : 'Mark Repaired'}
                </button>
              </>
            )}
            <button type="button" onClick={() => vaultActions.openLocalGraph(c.id)} className="btn !text-violet-300 !border-violet-500/40 cursor-pointer">
              🕸 Local Graph
            </button>
            <button
              type="button"
              onClick={() => {
                vaultActions.setInspectCurioId(null);
                diffActions.pinForDiff(c.id);
              }}
              className="btn !text-violet-200 !border-violet-500/40 cursor-pointer"
            >
              ⇄ Pin to Diff
            </button>
            <button
              type="button"
              onClick={() => {
                vaultActions.setInspectCurioId(null);
                updateSettings({ ui: { dockOpen: true } });
                hertaActions.sendMessage(
                  `Read my Curio "${c.title}" (ID: ${c.id}) and audit its explanation, exam spec, and negative trap from first principles.`,
                );
              }}
              className="btn !text-cyan-200 !border-cyan-400/45 bg-cyan-500/10 hover:bg-cyan-500/20 cursor-pointer"
            >
              ◈ Audit with Herta
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => vaultActions.togglePinCurio(c.id)} className={`btn cursor-pointer ${c.pinned ? 'btn-gold' : ''}`}>
              {c.pinned ? '★ Starred' : '☆ Star'}
            </button>
            <button type="button" onClick={() => vaultActions.editCurio(c.id)} className="btn cursor-pointer">Edit</button>
            <button type="button" onClick={handleDelete} className="btn btn-danger cursor-pointer">Delete</button>
          </div>
        </div>
      </div>
    </div>
  );
}
