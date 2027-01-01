import React, { useMemo, useRef } from 'react';
import { useStore } from '../../store/createStore.js';
import { replayStore, replayActions } from '../../store/replayStore.js';

function MiniSparkline({ values = [], color = '#22d3ee', currentIndex = 0 }) {
  const valid = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (valid.length < 2) return null;
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  const range = max - min || 1;
  const w = 120;
  const h = 24;
  const pts = values
    .map((v, i) => (typeof v === 'number' && Number.isFinite(v)
      ? `${((i / Math.max(1, values.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - min) / range) * (h - 4)).toFixed(1)}`
      : null))
    .filter(Boolean)
    .join(' ');
  const curX = values.length > 1 ? (currentIndex / (values.length - 1)) * w : 0;

  return (
    <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
      <polyline fill="none" stroke={color} strokeWidth="1.5" points={pts} />
      <line x1={curX} y1="0" x2={curX} y2={h} stroke="#eab308" strokeWidth="1.2" />
    </svg>
  );
}

export function TelemetryReplayBar({ readOnly = false }) {
  const replay = useStore(replayStore);
  const fileRef = useRef(null);

  const frame = replay.frames[replay.index] || null;
  const series = useMemo(() => ({
    voltage: replay.frames.map((f) => f.voltage),
    current: replay.frames.map((f) => f.current),
    temp_c: replay.frames.map((f) => f.temp_c),
  }), [replay.frames]);

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    replayActions.loadCsvText(text, file.name);
    e.target.value = '';
  };

  if (!replay.active) {
    return (
      <div className="glass rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono">
        <div className="flex items-center gap-2 text-slate-300">
          <span className="hud-label !text-violet-300">Black-Box Replay</span>
          <span className="text-slate-400">Load a recorded MQTT .csv to scrub 6-DOF joints &amp; power readouts.</span>
        </div>
        <div className="flex items-center gap-1.5">
          {!readOnly && (
            <button type="button" onClick={() => replayActions.loadSample()} className="btn !py-1 !text-[10px] cursor-pointer">
              Sample CSV
            </button>
          )}
          <button type="button" onClick={() => fileRef.current?.click()} className="btn !py-1 !text-[10px] !border-cyan-500/40 !text-cyan-200 cursor-pointer">
            Load .CSV
          </button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={handleFile} />
        </div>
      </div>
    );
  }

  const jointEntries = Object.entries(frame?.joints || {});

  return (
    <div className="glass rounded-2xl p-3 border border-cyan-500/35 space-y-2.5 text-[10px] font-mono">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/45 text-cyan-200 font-bold">BLACK BOX</span>
          <span className="text-slate-200 truncate">{replay.fileName}</span>
          <span className="text-slate-400">
            F{replay.index + 1}/{replay.frames.length} • {frame?.relSec ?? 0}s / {replay.durationSec}s
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => replayActions.step(-1)} title="Previous frame" className="btn !px-2 !py-0.5 cursor-pointer">◀</button>
          <button type="button" onClick={() => replayActions.togglePlay()} className="btn btn-primary !px-2.5 !py-0.5 cursor-pointer">
            {replay.playing ? '❚❚ Pause' : '▶ Play'}
          </button>
          <button type="button" onClick={() => replayActions.step(1)} title="Next frame" className="btn !px-2 !py-0.5 cursor-pointer">▶</button>
          <div className="flex items-center bg-void rounded border border-slate-800 ml-1">
            {[0.25, 0.5, 1, 2].map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => replayActions.setSpeed(sp)}
                className={`px-1.5 py-0.5 cursor-pointer ${replay.speed === sp ? 'bg-violet-500/30 text-white' : 'text-slate-400 hover:text-white'}`}
              >
                {sp}x
              </button>
            ))}
          </div>
          {!readOnly && (
            <button type="button" onClick={() => replayActions.clear()} className="btn !px-2 !py-0.5 ml-1 cursor-pointer">✕</button>
          )}
        </div>
      </div>

      <input
        type="range"
        min={0}
        max={Math.max(0, replay.frames.length - 1)}
        value={replay.index}
        onChange={(e) => replayActions.seek(Number(e.target.value))}
        aria-label="Telemetry replay timeline scrubber"
        className="w-full accent-cyan-400 cursor-pointer"
      />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        {frame?.voltage !== null && frame?.voltage !== undefined && (
          <div className="p-2 rounded-lg bg-void border border-slate-800 space-y-0.5">
            <div className="text-slate-400">VOLTAGE</div>
            <div className="text-sm font-bold text-cyan-200">{frame.voltage} V</div>
            <MiniSparkline values={series.voltage} color="#22d3ee" currentIndex={replay.index} />
          </div>
        )}
        {frame?.current !== null && frame?.current !== undefined && (
          <div className="p-2 rounded-lg bg-void border border-slate-800 space-y-0.5">
            <div className="text-slate-400">CURRENT</div>
            <div className="text-sm font-bold text-amber-200">{frame.current} A</div>
            <MiniSparkline values={series.current} color="#eab308" currentIndex={replay.index} />
          </div>
        )}
        {frame?.temp_c !== null && frame?.temp_c !== undefined && (
          <div className="p-2 rounded-lg bg-void border border-slate-800 space-y-0.5">
            <div className="text-slate-400">TEMP</div>
            <div className="text-sm font-bold text-rose-200">{frame.temp_c} °C</div>
            <MiniSparkline values={series.temp_c} color="#fb7185" currentIndex={replay.index} />
          </div>
        )}
        {jointEntries.length > 0 && (
          <div className="p-2 rounded-lg bg-void border border-slate-800 space-y-1">
            <div className="text-slate-400">JOINTS (deg)</div>
            <div className="grid grid-cols-3 gap-x-2 gap-y-0.5 text-[10px]">
              {jointEntries.map(([k, v]) => (
                <div key={k} className="flex justify-between">
                  <span className="text-slate-500 uppercase">{k}</span>
                  <span className="text-white font-bold">{v}°</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
