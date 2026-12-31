import React, { useState } from 'react';

const STATUS_META = {
  running: { badge: 'border-[#f5c451]/55 bg-[#f5c451]/10 text-[#f5c451]', dot: 'bg-[#f5c451] animate-pulse', label: 'RUN' },
  done: { badge: 'border-cyan-400/35 bg-cyan-500/[0.07] text-cyan-200', dot: 'bg-[#00f0ff]', label: 'OK' },
  gate: { badge: 'border-[#f5c451]/70 bg-[#f5c451]/15 text-[#fde68a]', dot: 'bg-[#f5c451] animate-pulse', label: 'GATE' },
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
          <div key={tc.id} className={`rounded-md border text-[10px] font-mono tabular-nums overflow-hidden ${meta.badge}`}>
            <button
              type="button"
              onClick={() => setExpandedId(open ? null : tc.id)}
              className="w-full px-2 py-1 flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <span className={`w-1.5 h-1.5 rounded-xs shrink-0 ${meta.dot}`} />
                <span className="truncate font-semibold">{tc.name}()</span>
              </span>
              <span className="shrink-0 opacity-85">{meta.label} {open ? '▴' : '▾'}</span>
            </button>
            {open && (
              <div className="border-t border-white/10 bg-void/90 p-2 space-y-1.5 text-[10px] text-slate-300 max-h-40 overflow-y-auto">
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
