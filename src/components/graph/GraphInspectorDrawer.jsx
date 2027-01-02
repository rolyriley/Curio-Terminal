import React, { useEffect, useMemo, useState } from 'react';
import { getSectorStyle, UNASSIGNED_SECTOR } from '../../lib/constants.js';
import { CURIO_TIER_META, normalizeTier, getSynapsePairKey } from '../../lib/synapseModel.js';
import { idOf } from './graphBuilder.js';
import { RichMathText } from '../common/RichMathText.js';

function getTierBadgeClasses(tier) {
  if (tier === 1) return 'bg-amber-500/15 text-amber-300 border-amber-500/40';
  if (tier === 3) return 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40';
  return 'bg-violet-500/15 text-violet-300 border-violet-500/40';
}

export function GraphInspectorDrawer({
  selection,
  curios = [],
  sectors = [],
  allLinks = [],
  onClose,
  onSelectEdge,
  onJumpToNode,
  onSaveSynapse,
  onRemoveLink,
  onRepairCurio,
  onEditCurio,
  onFocusBubble,
}) {
  const sectorMap = useMemo(() => new Map(sectors.map((s) => [s.id, s])), [sectors]);
  const curioMap = useMemo(() => new Map(curios.map((c) => [c.id, c])), [curios]);

  const [edgeType, setEdgeType] = useState('intra');
  const [edgeLabel, setEdgeLabel] = useState('');
  const [edgeMechanism, setEdgeMechanism] = useState('');

  const activeEdge = selection?.kind === 'edge' ? selection.edge : null;

  useEffect(() => {
    if (!activeEdge) return;
    setEdgeType(activeEdge.edgeType === 'synapse' ? 'synapse' : 'intra');
    setEdgeLabel(activeEdge.label || '');
    setEdgeMechanism(activeEdge.mechanism || '');
  }, [activeEdge?.id, activeEdge?.edgeType, activeEdge?.label, activeEdge?.mechanism]);

  if (!selection) return null;

  const drawerShell = (
    'fixed md:absolute z-30 inset-x-0 bottom-[calc(3.75rem+env(safe-area-inset-bottom))] md:bottom-12 md:top-24 md:right-3 md:left-auto '
    + 'w-full md:w-88 lg:w-96 max-h-[72dvh] md:max-h-none '
    + 'rounded-t-2xl md:rounded-2xl glass-strong border border-violet-500/35 shadow-2xl '
    + 'flex flex-col overflow-hidden animate-in'
  );

  if (selection.kind === 'node') {
    const curio = curioMap.get(selection.curioId);
    if (!curio) return null;
    const sec = sectorMap.get(curio.sectorId) || UNASSIGNED_SECTOR;
    const st = getSectorStyle(sec.color);
    const tier = normalizeTier(curio.tier);
    const tierMeta = CURIO_TIER_META[tier];
    const isArchive = curio.drillable === false;
    const isRepaired = !isArchive && curio.status === 'repaired';

    const keywords = Array.isArray(curio.mandatoryKeywords) ? curio.mandatoryKeywords : [];
    const traps = [
      ...(Array.isArray(curio.examinerTraps) ? curio.examinerTraps : []),
      ...(curio.negativeTrap ? [curio.negativeTrap] : []),
    ].filter((val, idx, arr) => val && arr.findIndex((x) => x.toLowerCase() === val.toLowerCase()) === idx);

    const connectedEdges = allLinks.filter((l) => {
      const s = idOf(l.source);
      const t = idOf(l.target);
      if (s !== curio.id && t !== curio.id) return false;
      const peerId = s === curio.id ? t : s;
      return curioMap.has(peerId);
    });

    return (
      <aside data-inspector-drawer="true" aria-label="Node Inspector" className={drawerShell}>
        {/* Mobile grab handle */}
        <div className="md:hidden pt-2 flex justify-center shrink-0">
          <span className="w-10 h-1 rounded-full bg-slate-600/70" />
        </div>

        {/* Header */}
        <div className="p-3.5 border-b border-slate-800 shrink-0 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono border ${st.badge}`}>
                  {sec.icon} {sec.name}
                </span>
                <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono border ${getTierBadgeClasses(tier)}`}>
                  {tierMeta.short} {tierMeta.label}
                </span>
                {isArchive ? (
                  <span data-status-badge="archive" className="px-1.5 py-0.5 text-[10px] font-mono rounded-md bg-violet-500/15 text-violet-300 border border-violet-500/35">ARCHIVE</span>
                ) : isRepaired ? (
                  <span data-status-badge="repaired" className="px-1.5 py-0.5 text-[10px] font-mono rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">REPAIRED</span>
                ) : (
                  <span data-status-badge="corrupted" className="px-1.5 py-0.5 text-[10px] font-mono rounded-md bg-rose-500/15 text-rose-300 border border-rose-500/35">CORRUPTED</span>
                )}
              </div>
              <h3 className="text-sm font-extrabold text-white leading-snug">{curio.title}</h3>
              {curio.tags?.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {curio.tags.map((tag) => (
                    <span key={tag} data-curio-tag="true" className="px-1.5 py-0.2 rounded bg-void border border-slate-800 text-[10px] font-mono text-slate-400">
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Inspector"
              className="btn !px-2 !py-1 !text-[11px] shrink-0 cursor-pointer"
            >
              ✕
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => onRepairCurio(curio.id)} className="btn btn-primary !py-1 !px-2 !text-[10px] cursor-pointer">
              ⚡ Repair Curio
            </button>
            <button type="button" onClick={() => onEditCurio(curio.id)} className="btn !py-1 !px-2 !text-[10px] cursor-pointer">
              ✎ Edit
            </button>
            <button type="button" onClick={() => onFocusBubble(curio.id)} className="btn !py-1 !px-2 !text-[10px] cursor-pointer">
              ◎ Focus Bubble (1-hop)
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3.5 text-xs">
          <section className="space-y-1.5">
            <div className="hud-label">Concept Summary / Exam Spec</div>
            {curio.lore && (
              <div className="text-slate-300 leading-relaxed">
                <RichMathText text={curio.lore} />
              </div>
            )}
            <div data-curio-spec="true" className="p-2.5 rounded-xl bg-void border border-slate-800 font-mono text-[11px] text-cyan-200 leading-relaxed">
              <RichMathText text={curio.examSpec || '—'} />
            </div>
          </section>

          <section className="space-y-1.5">
            <div className="hud-label !text-emerald-300">Mandatory Examiner Keywords ({keywords.length})</div>
            {keywords.length === 0 ? (
              <p className="text-[11px] font-mono text-slate-500">None listed — add under Edit → Exam Mark-Scheme Details.</p>
            ) : (
              <div className="space-y-1.5">
                {keywords.map((kw) => (
                  <div
                    key={kw}
                    data-keyword-card="true"
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/35 text-emerald-200 font-mono text-[11px] flex items-start gap-1.5"
                  >
                    <span className="font-bold shrink-0">✓</span>
                    <span className="leading-snug">{kw}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-1.5">
            <div className="hud-label !text-rose-300">Examiner Traps to Avoid ({traps.length})</div>
            {traps.length === 0 ? (
              <p className="text-[11px] font-mono text-slate-500">No traps logged yet.</p>
            ) : (
              <div className="space-y-1.5">
                {traps.map((trap) => (
                  <div
                    key={trap}
                    data-trap-card="true"
                    className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/35 text-rose-200 text-[11px] flex items-start gap-1.5"
                  >
                    <span className="font-bold shrink-0">⚠</span>
                    <span className="leading-snug">{trap}</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-1.5">
            <div className="hud-label !text-amber-300">Connected Synapses ({connectedEdges.length})</div>
            {connectedEdges.length === 0 ? (
              <p className="text-[11px] font-mono text-slate-500">No connected Curios yet — use 🔗 Wire to link.</p>
            ) : (
              <div className="space-y-1.5">
                {connectedEdges.map((edge) => {
                  const sId = idOf(edge.source);
                  const tId = idOf(edge.target);
                  const outgoing = sId === curio.id;
                  const peer = curioMap.get(outgoing ? tId : sId);
                  if (!peer) return null;
                  const isSyn = edge.edgeType === 'synapse';
                  return (
                    <button
                      key={edge.id || getSynapsePairKey(sId, tId)}
                      type="button"
                      onClick={() => onSelectEdge(edge)}
                      className="w-full text-left p-2.5 rounded-xl bg-void/80 hover:bg-white/5 border border-slate-800 hover:border-amber-400/50 transition-colors cursor-pointer space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-white truncate">
                          {outgoing ? '→ ' : '← '}{peer.title}
                        </span>
                        <span
                          data-synapse-badge={isSyn ? 'synapse' : 'intra'}
                          className={`px-1.5 py-0.2 rounded text-[9px] font-mono border shrink-0 ${
                            isSyn
                              ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                              : 'bg-slate-800/80 text-slate-300 border-slate-700'
                          }`}
                        >
                          {isSyn ? 'SYNAPSE' : 'INTRA'}
                        </span>
                      </div>
                      {edge.label && (
                        <div className="text-[10px] font-mono text-cyan-300 truncate">{edge.label}</div>
                      )}
                      {edge.mechanism && (
                        <div className="text-[10px] text-slate-400 line-clamp-2 leading-snug">{edge.mechanism}</div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </aside>
    );
  }

  // Edge / Synapse Inspector Mode
  const sId = idOf(activeEdge.source);
  const tId = idOf(activeEdge.target);
  const srcCurio = curioMap.get(sId);
  const tgtCurio = curioMap.get(tId);
  const srcSec = srcCurio ? (sectorMap.get(srcCurio.sectorId) || UNASSIGNED_SECTOR) : UNASSIGNED_SECTOR;
  const tgtSec = tgtCurio ? (sectorMap.get(tgtCurio.sectorId) || UNASSIGNED_SECTOR) : UNASSIGNED_SECTOR;

  const handleSave = (e) => {
    e.preventDefault();
    onSaveSynapse({
      id: activeEdge.synapseId || undefined,
      source: sId,
      target: tId,
      type: edgeType,
      label: edgeLabel.trim(),
      mechanism: edgeMechanism.trim(),
    });
  };

  return (
    <aside data-inspector-drawer="true" aria-label="Synapse Inspector" className={drawerShell}>
      <div className="md:hidden pt-2 flex justify-center shrink-0">
        <span className="w-10 h-1 rounded-full bg-slate-600/70" />
      </div>

      <div className="p-3.5 border-b border-slate-800 shrink-0 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            data-synapse-badge={edgeType === 'synapse' ? 'synapse' : 'intra'}
            className={`px-1.5 py-0.5 rounded text-[10px] font-mono border shrink-0 ${
              edgeType === 'synapse'
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/45'
                : 'bg-slate-800 text-slate-300 border-slate-700'
            }`}
          >
            {edgeType === 'synapse' ? '✦ SYNAPSE' : 'INTRA'}
          </span>
          <h3 className="text-sm font-extrabold text-white truncate">Synapse Inspector</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Inspector"
          className="btn !px-2 !py-1 !text-[11px] shrink-0 cursor-pointer"
        >
          ✕
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3.5 text-xs">
        {/* Clickable Source ➔ Target Endpoint Cards */}
        <section className="space-y-1.5">
          <div className="hud-label">Connected Nodes (click to jump)</div>
          <div className="grid grid-cols-1 gap-1.5">
            {srcCurio && (
              <button
                type="button"
                onClick={() => onJumpToNode(srcCurio.id)}
                className="p-2.5 rounded-xl bg-void border border-slate-800 hover:border-cyan-400/60 text-left cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono text-slate-400">Source • {srcSec.icon} {srcSec.name}</span>
                  <span className={`px-1 py-0.2 rounded text-[9px] font-mono border ${getTierBadgeClasses(normalizeTier(srcCurio.tier))}`}>
                    T{normalizeTier(srcCurio.tier)}
                  </span>
                </div>
                <div className="text-xs font-bold text-white mt-0.5 truncate">{srcCurio.title}</div>
              </button>
            )}
            <div className="text-center text-[11px] font-mono text-amber-300 leading-none">
              ➔ {edgeLabel || 'relates to'}
            </div>
            {tgtCurio && (
              <button
                type="button"
                onClick={() => onJumpToNode(tgtCurio.id)}
                className="p-2.5 rounded-xl bg-void border border-slate-800 hover:border-cyan-400/60 text-left cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono text-slate-400">Target • {tgtSec.icon} {tgtSec.name}</span>
                  <span className={`px-1 py-0.2 rounded text-[9px] font-mono border ${getTierBadgeClasses(normalizeTier(tgtCurio.tier))}`}>
                    T{normalizeTier(tgtCurio.tier)}
                  </span>
                </div>
                <div className="text-xs font-bold text-white mt-0.5 truncate">{tgtCurio.title}</div>
              </button>
            )}
          </div>
        </section>

        {/* Editable Synapse Metadata Form */}
        {srcCurio && tgtCurio && (
          <form onSubmit={handleSave} className="space-y-2.5">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setEdgeType('intra')}
                className={`btn !py-1.5 !text-[10px] cursor-pointer ${edgeType === 'intra' ? 'chip-active' : ''}`}
              >
                Intra-Chapter
              </button>
              <button
                type="button"
                onClick={() => setEdgeType('synapse')}
                className={`btn !py-1.5 !text-[10px] cursor-pointer ${edgeType === 'synapse' ? '!border-amber-400/70 !bg-amber-500/20 !text-amber-200 font-bold' : ''}`}
              >
                ✦ Cross-Syllabus Synapse
              </button>
            </div>
            <div>
              <label className="hud-label block mb-1">Relation Label</label>
              <input
                value={edgeLabel}
                onChange={(e) => setEdgeLabel(e.target.value)}
                placeholder="e.g. releases ATP for"
                className="input-hud !py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="hud-label block mb-1">Synaptic Mechanism</label>
              <textarea
                rows={4}
                value={edgeMechanism}
                onChange={(e) => setEdgeMechanism(e.target.value)}
                placeholder="Explain how these two concepts link mechanistically..."
                className="input-hud text-xs leading-relaxed"
              />
            </div>
            <div className="flex gap-2">
              <button type="submit" className="btn btn-primary flex-1 !py-1.5 !text-xs cursor-pointer">
                Save Synapse
              </button>
              <button
                type="button"
                onClick={() => onRemoveLink(activeEdge)}
                className="btn btn-danger !py-1.5 !px-2.5 !text-xs cursor-pointer"
              >
                Remove
              </button>
            </div>
          </form>
        )}

        {/* Combined Mandatory Keywords Preview */}
        {(srcCurio?.mandatoryKeywords?.length > 0 || tgtCurio?.mandatoryKeywords?.length > 0) && (
          <section className="space-y-2 pt-2 border-t border-slate-800">
            <div className="hud-label !text-emerald-300">Combined Mandatory Keywords</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-1 gap-2">
              {srcCurio?.mandatoryKeywords?.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-mono text-slate-400 truncate">{srcCurio.title}</div>
                  <div className="flex flex-wrap gap-1">
                    {srcCurio.mandatoryKeywords.slice(0, 5).map((kw) => (
                      <span key={kw} data-keyword-card="true" className="px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/35 text-[10px] font-mono text-emerald-200">
                        ✓ {kw}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {tgtCurio?.mandatoryKeywords?.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-mono text-slate-400 truncate">{tgtCurio.title}</div>
                  <div className="flex flex-wrap gap-1">
                    {tgtCurio.mandatoryKeywords.slice(0, 5).map((kw) => (
                      <span key={kw} data-keyword-card="true" className="px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/35 text-[10px] font-mono text-emerald-200">
                        ✓ {kw}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </aside>
  );
}
