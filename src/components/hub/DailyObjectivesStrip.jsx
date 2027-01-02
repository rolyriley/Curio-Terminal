import React, { useEffect } from 'react';
import { useStore } from '../../store/createStore.js';
import { objectivesStore, objectivesActions } from '../../store/objectivesStore.js';

export function DailyObjectivesStrip({ compact = false }) {
  const doc = useStore(objectivesStore);

  useEffect(() => {
    objectivesActions.refreshDay();
  }, []);

  const doneCount = doc.items.filter((it) => it.done).length;

  return (
    <section className={`glass rounded-2xl ${compact ? 'p-3' : 'p-4'} border border-cyan-500/25 space-y-2`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="hud-label !text-cyan-300">Daily 3 Objectives</span>
          <span className="text-[10px] font-mono text-slate-400">{doc.dateKey}</span>
        </div>
        <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono border ${
          doneCount === 3
            ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
            : 'bg-void border-slate-700 text-slate-300'
        }`}>
          {doneCount}/3 Done
        </span>
      </div>
      <div className={`grid ${compact ? 'grid-cols-1 gap-1.5' : 'grid-cols-1 md:grid-cols-3 gap-2'}`}>
        {doc.items.map((item, idx) => (
          <div
            key={item.id}
            className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border transition-colors ${
              item.done ? 'bg-emerald-950/25 border-emerald-500/40' : 'bg-void/80 border-slate-800'
            }`}
          >
            <input
              type="checkbox"
              checked={item.done}
              onChange={() => objectivesActions.toggleItem(idx)}
              aria-label={`Objective ${idx + 1} complete`}
              className="w-4 h-4 accent-cyan-400 shrink-0 cursor-pointer"
            />
            <input
              value={item.text}
              onChange={(e) => objectivesActions.setItemText(idx, e.target.value)}
              placeholder={`Objective #${idx + 1}...`}
              className={`bg-transparent border-none outline-none text-xs w-full min-w-0 ${
                item.done ? 'line-through text-slate-400' : 'text-slate-100 placeholder-slate-500'
              }`}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
