import React from 'react';
import { getSectorStyle, TEMPLATES, UNASSIGNED_SECTOR } from '../../lib/constants.js';
import { RichMathText } from '../common/RichMathText.js';
import { diffActions } from '../../store/diffStore.js';

export function CurioCard({ curio, sector, onInspect }) {
  const sec = sector || UNASSIGNED_SECTOR;
  const st = getSectorStyle(sec.color);
  const tpl = TEMPLATES[curio.template] || TEMPLATES.study;
  const isArchive = curio.drillable === false;
  const isRepaired = !isArchive && curio.status === 'repaired';

  const statusBadge = isArchive
    ? <span data-status-badge="archive" className="px-2 py-0.5 text-[10px] font-mono rounded-md bg-violet-500/15 text-violet-300 border border-violet-500/35">ARCHIVE</span>
    : isRepaired
      ? <span data-status-badge="repaired" className="px-2 py-0.5 text-[10px] font-mono rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">REPAIRED</span>
      : <span data-status-badge="corrupted" className="px-2 py-0.5 text-[10px] font-mono rounded-md bg-rose-500/15 text-rose-300 border border-rose-500/35">CORRUPTED</span>;

  const borderClass = isArchive
    ? 'border-violet-500/25 hover:border-violet-400/65'
    : isRepaired
      ? 'border-emerald-500/25 hover:border-emerald-400/65'
      : 'border-rose-500/25 hover:border-rose-400/65';

  const rarity = curio.rarity === 'mythic'
    ? <span className="text-amber-400">★★★</span>
    : curio.rarity === 'rare'
      ? <span className="text-cyan-400">★★</span>
      : <span className="text-slate-500">★</span>;

  return (
    <article
      data-curio-card="true"
      onClick={() => onInspect(curio.id)}
      className={`glass rounded-2xl p-4 border ${borderClass} cursor-pointer transition-all hover:-translate-y-0.5 flex flex-col justify-between gap-3`}
    >
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <span className={`px-2 py-0.5 rounded-lg text-[10px] font-mono border truncate max-w-[62%] ${st.badge}`}>
            {sec.icon} {sec.name}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            {curio.pinned && <span className="text-amber-400 text-xs" title="Starred">★</span>}
            {curio.modelRef && (
              <span className="px-1.5 py-0.5 text-[9px] font-mono rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/40">
                🧊 3D
              </span>
            )}
            {statusBadge}
          </div>
        </div>

        <div>
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-sm font-bold text-white leading-snug line-clamp-2">{curio.title}</h3>
            <span className="text-[10px] font-mono shrink-0">{rarity}</span>
          </div>
          <p className="text-xs text-slate-400 mt-1 line-clamp-2 leading-relaxed">
            <RichMathText text={curio.lore} inline />
          </p>
        </div>

        <div data-curio-spec="true" className="p-2 rounded-xl bg-void/90 border border-slate-800/90 font-mono text-[11px] text-cyan-200 line-clamp-2">
          <RichMathText text={curio.examSpec} inline />
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/70">
        <div className="flex flex-wrap gap-1 overflow-hidden">
          {(curio.tags || []).length > 0 ? (
            curio.tags.slice(0, 3).map((t) => (
              <span key={t} data-curio-tag="true" className="px-1.5 py-0.5 rounded bg-void text-[10px] font-mono text-slate-400 border border-slate-800">
                #{t}
              </span>
            ))
          ) : (
            <span className="text-[10px] font-mono text-slate-500">{tpl.icon} {tpl.name}</span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              diffActions.pinForDiff(curio.id);
            }}
            title="Pin to Concept Diff Matrix"
            className="px-1.5 py-0.5 rounded bg-void/90 hover:bg-violet-500/20 border border-slate-800 hover:border-violet-400/50 text-[9px] font-mono text-slate-400 hover:text-cyan-200 cursor-pointer"
          >
            ⇄ Diff
          </button>
          <span
            data-inspect-cta={curio.streak > 0 ? 'streak' : 'inspect'}
            className="text-[10px] font-mono text-slate-500"
          >
            {curio.streak > 0 ? `🔥 ${curio.streak}` : 'Inspect →'}
          </span>
        </div>
      </div>
    </article>
  );
}
