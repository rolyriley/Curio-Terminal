import React from 'react';
import { getSectorStyle, TEMPLATES, UNASSIGNED_SECTOR } from '../../lib/constants.js';

export function CurioCard({ curio, sector, onInspect }) {
  const sec = sector || UNASSIGNED_SECTOR;
  const st = getSectorStyle(sec.color);
  const tpl = TEMPLATES[curio.template] || TEMPLATES.study;
  const isArchive = curio.drillable === false;
  const isRepaired = !isArchive && curio.status === 'repaired';

  const statusBadge = isArchive
    ? <span className="px-1.5 py-0.5 text-[9px] font-mono tracking-wider rounded-sm bg-purple-500/12 text-purple-200 border border-purple-400/35">ARCHIVE</span>
    : isRepaired
      ? <span className="px-1.5 py-0.5 text-[9px] font-mono tracking-wider rounded-sm bg-[#f5c451]/10 text-[#f5c451] border border-[#f5c451]/40">REPAIRED</span>
      : <span className="px-1.5 py-0.5 text-[9px] font-mono tracking-wider rounded-sm bg-rose-500/12 text-rose-300 border border-rose-500/35">CORRUPTED</span>;

  const borderClass = isArchive
    ? 'border-purple-400/20 hover:border-purple-400/55'
    : isRepaired
      ? 'border-[#f5c451]/28 hover:border-[#f5c451]/65'
      : 'border-rose-500/25 hover:border-rose-400/60';

  const rarity = curio.rarity === 'mythic'
    ? <span className="text-[#f5c451]">★★★</span>
    : curio.rarity === 'rare'
      ? <span className="text-[#00f0ff]">★★</span>
      : <span className="text-slate-600">★</span>;

  return (
    <article
      onClick={() => onInspect(curio.id)}
      className={`glass rounded-lg p-3.5 border ${borderClass} ${isRepaired ? 'hud-corners-gold' : ''} cursor-pointer transition-colors hover:bg-panel/90 flex flex-col justify-between gap-2.5`}
    >
      <div className="space-y-2">
        <div className="flex items-start justify-between gap-2">
          <span className={`px-1.5 py-0.5 rounded-sm text-[10px] font-mono border truncate max-w-[62%] ${st.badge}`}>
            {sec.icon} {sec.name}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            {curio.pinned && <span className="text-[#f5c451] text-xs" title="Starred">★</span>}
            {curio.modelRef && (
              <span className="px-1.5 py-0.5 text-[9px] font-mono rounded-sm bg-cyan-500/12 text-[#00f0ff] border border-cyan-400/35">
                3D
              </span>
            )}
            {statusBadge}
          </div>
        </div>

        <div>
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100 leading-snug line-clamp-2">{curio.title}</h3>
            <span className="text-[10px] font-mono shrink-0">{rarity}</span>
          </div>
          <p className="text-xs text-slate-400 mt-1 line-clamp-2 leading-relaxed">{curio.lore}</p>
        </div>

        <div className="p-2 rounded-md bg-void border border-slate-400/15 font-mono text-[11px] text-cyan-200 line-clamp-2">
          {curio.examSpec}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-400/12">
        <div className="flex flex-wrap gap-1 overflow-hidden">
          {(curio.tags || []).length > 0 ? (
            curio.tags.slice(0, 3).map((t) => (
              <span key={t} className="px-1.5 py-0.5 rounded-sm bg-void text-[10px] font-mono text-slate-400 border border-slate-400/15">
                #{t}
              </span>
            ))
          ) : (
            <span className="text-[10px] font-mono text-slate-500">{tpl.icon} {tpl.name}</span>
          )}
        </div>
        <span className="text-[10px] font-mono tabular-nums text-slate-500 shrink-0">
          {curio.streak > 0 ? <span className="text-[#f5c451]">🔥 {curio.streak}</span> : 'Inspect →'}
        </span>
      </div>
    </article>
  );
}
