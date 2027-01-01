import React from 'react';

function Sparkline({ data = [] }) {
  if (data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const w = 120;
  const h = 24;
  const pts = data
    .map((v, i) => `${((i / (data.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - min) / range) * (h - 4)).toFixed(1)}`)
    .join(' ');
  return (
    <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="opacity-85">
      <polyline fill="none" stroke="#22d3ee" strokeWidth="1.6" points={pts} />
    </svg>
  );
}

export function TelemetryCard({ entry }) {
  const ageSec = Math.max(0, Math.floor((Date.now() - entry.updatedAt) / 1000));
  const isObj = entry.isJson && entry.parsed && typeof entry.parsed === 'object' && !Array.isArray(entry.parsed);

  return (
    <article className="glass hud-corners rounded-2xl p-4 space-y-2.5">
      <div className="flex items-start justify-between gap-2 border-b border-slate-800/80 pb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse shrink-0" />
            <h3 className="text-xs font-mono font-bold text-cyan-300 truncate">{entry.topic}</h3>
          </div>
          <div className="text-[10px] font-mono text-slate-500 mt-0.5">
            {ageSec < 2 ? 'just now' : `${ageSec}s ago`} • {entry.count} msg{entry.count === 1 ? '' : 's'}
          </div>
        </div>
        <span className="px-1.5 py-0.5 rounded bg-violet-500/15 border border-violet-500/30 text-[9px] font-mono text-violet-200">
          {entry.isJson ? 'JSON' : 'RAW'}
        </span>
      </div>

      {isObj ? (
        <div className="grid grid-cols-2 gap-2">
          {Object.entries(entry.parsed).slice(0, 12).map(([k, v]) => (
            <div key={k} className="p-2 rounded-xl bg-void border border-slate-800/90 space-y-1">
              <div className="text-[9px] font-mono uppercase text-slate-500 truncate">{k}</div>
              <div className="text-sm font-mono font-bold text-white truncate">
                {typeof v === 'object' ? JSON.stringify(v) : String(v)}
              </div>
              {typeof v === 'number' && entry.numericHistory?.[k]?.length >= 2 && (
                <Sparkline data={entry.numericHistory[k]} />
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="p-2.5 rounded-xl bg-void border border-slate-800 font-mono text-xs text-slate-100 break-all space-y-1">
          <div>{entry.raw}</div>
          {entry.numericHistory?.value?.length >= 2 && <Sparkline data={entry.numericHistory.value} />}
        </div>
      )}
    </article>
  );
}
