import React, { useEffect, useMemo, useState } from 'react';
import { normalizeEquationConfig, sampleEquationCurve } from '../../lib/safeMathParser.js';

function buildInitialValues(cfg) {
  const map = {};
  (cfg?.params || []).forEach((p) => { map[p.name] = p.default; });
  return map;
}

const fmtNum = (n) => {
  if (!Number.isFinite(n)) return 'NaN';
  const abs = Math.abs(n);
  if (abs === 0) return '0';
  if (abs >= 1000 || abs < 0.01) return n.toExponential(2);
  return (Math.round(n * 1000) / 1000).toString();
};

export function EquationSandbox({ config, compact = false }) {
  const cfg = useMemo(() => normalizeEquationConfig(config), [config]);
  const [values, setValues] = useState(() => buildInitialValues(cfg));

  useEffect(() => {
    setValues(buildInitialValues(cfg));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg?.expression, cfg?.independentVar, cfg?.params?.length]);

  const curve = useMemo(
    () => (cfg ? sampleEquationCurve(cfg, values, 80) : null),
    [cfg, values],
  );

  if (!cfg || !curve) return null;

  const w = 360;
  const h = compact ? 110 : 145;
  const padL = 38;
  const padR = 12;
  const padT = 12;
  const padB = 22;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const xSpan = Math.max(1e-9, (curve.xMax ?? 1) - (curve.xMin ?? 0));
  const ySpan = Math.max(1e-9, curve.yMax - curve.yMin);

  const mapX = (x) => padL + ((x - (curve.xMin ?? 0)) / xSpan) * plotW;
  const mapY = (y) => padT + plotH - ((y - curve.yMin) / ySpan) * plotH;

  const segments = [];
  let curSeg = [];
  for (const pt of curve.samples) {
    if (pt.y === null || !Number.isFinite(pt.y)) {
      if (curSeg.length > 1) segments.push(curSeg.join(' '));
      curSeg = [];
    } else {
      curSeg.push(`${mapX(pt.x).toFixed(1)},${mapY(pt.y).toFixed(1)}`);
    }
  }
  if (curSeg.length > 1) segments.push(curSeg.join(' '));

  const dotX = Number.isFinite(curve.currentX) ? mapX(curve.currentX) : null;
  const dotY = Number.isFinite(curve.currentY) ? mapY(curve.currentY) : null;
  const xParam = cfg.params.find((p) => p.name === cfg.independentVar) || cfg.params[0];

  return (
    <div className="p-3 rounded-xl bg-void/90 border border-cyan-500/35 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="hud-label !text-cyan-300">Equation Sandbox</span>
          <code className="text-[11px] font-mono text-white truncate">
            {cfg.dependentVar} = {cfg.expression}
          </code>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/40 text-[11px] font-mono font-bold text-cyan-200">
            {cfg.dependentVar} = {fmtNum(curve.currentY)}
          </span>
          <button
            type="button"
            onClick={() => setValues(buildInitialValues(cfg))}
            className="text-[10px] font-mono text-slate-400 hover:text-cyan-300 cursor-pointer"
          >
            Reset
          </button>
        </div>
      </div>

      {curve.error ? (
        <div className="p-2 rounded bg-rose-950/50 border border-rose-500/40 text-[11px] font-mono text-rose-200">
          Parser error: {curve.error}
        </div>
      ) : (
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto rounded-lg bg-abyss/80 border border-slate-800/80">
          {/* Grid lines */}
          {[0, 0.5, 1].map((t) => {
            const y = padT + plotH * t;
            return (
              <line
                key={t}
                x1={padL}
                y1={y}
                x2={w - padR}
                y2={y}
                stroke="rgba(148,163,184,0.16)"
                strokeDasharray="3 3"
              />
            );
          })}
          {/* Axes */}
          <line x1={padL} y1={padT} x2={padL} y2={h - padB} stroke="rgba(148,163,184,0.45)" />
          <line x1={padL} y1={h - padB} x2={w - padR} y2={h - padB} stroke="rgba(148,163,184,0.45)" />

          {/* Curve */}
          {segments.map((pts, idx) => (
            <polyline
              key={idx}
              fill="none"
              stroke="#22d3ee"
              strokeWidth="2"
              points={pts}
            />
          ))}

          {/* Current operating point */}
          {dotX !== null && dotY !== null && Number.isFinite(dotY) && (
            <>
              <line
                x1={dotX}
                y1={padT}
                x2={dotX}
                y2={h - padB}
                stroke="rgba(234,179,8,0.45)"
                strokeDasharray="2 2"
              />
              <circle cx={dotX} cy={dotY} r="4" fill="#eab308" stroke="#09090f" strokeWidth="1.5" />
            </>
          )}

          {/* Labels */}
          <text x={padL - 4} y={padT + 8} textAnchor="end" fill="#94a3b8" fontSize="8" fontFamily="monospace">
            {fmtNum(curve.yMax)}
          </text>
          <text x={padL - 4} y={h - padB} textAnchor="end" fill="#94a3b8" fontSize="8" fontFamily="monospace">
            {fmtNum(curve.yMin)}
          </text>
          <text x={padL} y={h - 6} textAnchor="start" fill="#94a3b8" fontSize="8" fontFamily="monospace">
            {fmtNum(curve.xMin)}
          </text>
          <text x={(padL + w - padR) / 2} y={h - 6} textAnchor="middle" fill="#a78bfa" fontSize="8" fontFamily="monospace">
            {cfg.independentVar}{xParam?.unit ? ` (${xParam.unit})` : ''}
          </text>
          <text x={w - padR} y={h - 6} textAnchor="end" fill="#94a3b8" fontSize="8" fontFamily="monospace">
            {fmtNum(curve.xMax)}
          </text>
        </svg>
      )}

      {/* Sliders */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {cfg.params.map((p) => {
          const val = Number.isFinite(Number(values[p.name])) ? Number(values[p.name]) : p.default;
          return (
            <label key={p.name} className="block text-[10px] font-mono space-y-0.5">
              <div className="flex items-center justify-between text-slate-300">
                <span>
                  {p.name}
                  {p.name === cfg.independentVar && <span className="text-cyan-400 ml-1">(x-axis)</span>}
                </span>
                <span className="text-cyan-200 font-bold">
                  {fmtNum(val)} {p.unit}
                </span>
              </div>
              <input
                type="range"
                min={p.min}
                max={p.max}
                step={p.step}
                value={val}
                onChange={(e) => setValues((prev) => ({ ...prev, [p.name]: Number(e.target.value) }))}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </label>
          );
        })}
      </div>
    </div>
  );
}
