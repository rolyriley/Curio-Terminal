import React, { useState } from 'react';

const STATUS_META = {
  running: { badge: 'border-cyan-500/45 bg-cyan-500/10 text-cyan-200', dot: 'bg-cyan-400 animate-pulse', label: 'RUN' },
  done: { badge: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200', dot: 'bg-emerald-400', label: 'OK' },
  gate: { badge: 'border-amber-400/60 bg-amber-500/15 text-amber-200', dot: 'bg-amber-400 animate-pulse', label: 'GATE' },
  error: { badge: 'border-rose-500/45 bg-rose-500/10 text-rose-200', dot: 'bg-rose-400', label: 'ERR' },
};

export function ToolCallLog({ calls = [] }) {
  const [expandedId, setExpandedId] = useState(null);
  if (calls.length === 0) return null;

  return (
    <div className="space-y-1.5 mt-2">
      {calls.map((tc) => {
        const meta = STATUS_META[tc.status] || STATUS_META.running;
        const open = expandedId === tc.id;
        return (
          <div key={tc.id} className={`rounded-lg border text-[10px] font-mono overflow-hidden ${meta.badge}`}>
            <button
              type="button"
              onClick={() => setExpandedId(open ? null : tc.id)}
              className="w-full px-2 py-1 flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dot}`} />
                <span className="truncate font-semibold">{tc.name}()</span>
              </span>
              <span className="shrink-0 opacity-80">{meta.label} {open ? '▴' : '▾'}</span>
            </button>
            {open && (
              <div className="border-t border-white/10 bg-void/80 p-2 space-y-1.5 text-[10px] text-slate-300 max-h-40 overflow-y-auto">
                <div>
                  <span className="text-slate-500">args:</span>{' '}
                  <span className="break-all whitespace-pre-wrap">{JSON.stringify(tc.args, null, 2)}</span>
                </div>
                {tc.response && (
                  <div>
                    <span className="text-slate-500">result:</span>{' '}
                    <span className="break-all whitespace-pre-wrap">{JSON.stringify(tc.response, null, 2)}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
