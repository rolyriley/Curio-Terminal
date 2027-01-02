import React, { useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { kanbanStore, kanbanActions, KANBAN_COLUMNS } from '../../store/kanbanStore.js';
import { vaultActions } from '../../store/vaultStore.js';

const COL_META = {
  backlog: { label: 'Backlog', tone: 'border-slate-700/80 text-slate-300' },
  doing: { label: 'Doing', tone: 'border-cyan-500/50 text-cyan-200' },
  done: { label: 'Done', tone: 'border-emerald-500/50 text-emerald-200' },
};

export function KanbanView() {
  const cards = useStore(kanbanStore, (s) => s.cards);
  const [title, setTitle] = useState('');
  const [project, setProject] = useState('Robotics');
  const [column, setColumn] = useState('backlog');

  const addCard = (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    kanbanActions.addCard({ title, project, column });
    setTitle('');
  };

  return (
    <div className="h-full overflow-y-auto p-3 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-extrabold text-white">Mini Project Kanban</h1>
          <p className="text-[11px] font-mono text-slate-400">Track multi-step hardware builds &amp; school club deliverables</p>
        </div>
        <button type="button" onClick={() => vaultActions.setModal('code-pad')} className="btn !text-xs cursor-pointer">
          &lt;/&gt; Code Pad
        </button>
      </div>

      <form onSubmit={addCard} className="glass rounded-2xl p-3 flex flex-wrap gap-2 text-xs">
        <input
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New task (e.g. Print Rev 2 cycloidal disc in PETG-CF)..."
          className="input-hud flex-1 min-w-[200px] text-xs"
        />
        <input value={project} onChange={(e) => setProject(e.target.value)} placeholder="Project" className="input-hud w-32 text-xs" />
        <select value={column} onChange={(e) => setColumn(e.target.value)} className="input-hud w-28 text-xs">
          {KANBAN_COLUMNS.map((c) => <option key={c} value={c}>{COL_META[c].label}</option>)}
        </select>
        <button type="submit" className="btn btn-primary !text-xs cursor-pointer">+ Add</button>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {KANBAN_COLUMNS.map((col) => {
          const items = cards.filter((c) => c.column === col);
          return (
            <div key={col} className={`glass rounded-2xl p-3 border space-y-2.5 ${COL_META[col].tone}`}>
              <div className="flex items-center justify-between text-xs font-mono font-bold">
                <span>{COL_META[col].label}</span>
                <span className="px-1.5 py-0.5 rounded bg-void text-slate-400 text-[10px]">{items.length}</span>
              </div>
              <div className="space-y-2">
                {items.length === 0 ? (
                  <div className="py-5 text-center text-[11px] font-mono text-slate-500 border border-dashed border-slate-800 rounded-xl">
                    Empty
                  </div>
                ) : items.map((c) => (
                  <div key={c.id} className="p-2.5 rounded-xl bg-void/90 border border-slate-800 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200">{c.project}</span>
                        <div className="font-semibold text-white mt-1">{c.title}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => kanbanActions.deleteCard(c.id)}
                        className="text-slate-500 hover:text-rose-300 text-xs cursor-pointer"
                        title="Delete card"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="flex gap-1 flex-wrap">
                      {KANBAN_COLUMNS.filter((dest) => dest !== col).map((dest) => (
                        <button
                          key={dest}
                          type="button"
                          onClick={() => kanbanActions.moveCard(c.id, dest)}
                          className="px-1.5 py-0.5 rounded bg-abyss border border-slate-700 text-[10px] font-mono text-slate-300 hover:border-cyan-400 cursor-pointer"
                        >
                          → {COL_META[dest].label}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
