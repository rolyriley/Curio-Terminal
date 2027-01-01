import React, { useMemo } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { settingsStore, updateSettings } from '../../services/settings.js';
import { build14DayForecast, DEFAULT_DAILY_REVIEW_CAP } from '../../lib/decayForecast.js';

export function DecayForecastChart({ compact = false }) {
  const curios = useStore(vaultStore, (s) => s.curios);
  const dailyCap = useStore(settingsStore, (s) => s.study?.dailyReviewCap ?? DEFAULT_DAILY_REVIEW_CAP);

  const forecast = useMemo(() => build14DayForecast(curios), [curios]);
  const maxVal = Math.max(dailyCap, forecast.peakCount, 1);
  const capPct = Math.min(100, (dailyCap / maxVal) * 100);
  const hasSpike = forecast.days.some((d) => d.count > dailyCap);

  return (
    <div className={`glass rounded-2xl ${compact ? 'p-3' : 'p-4'} space-y-2.5`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="hud-label">SM-2 Load Forecast</span>
          <div className="text-xs font-bold text-white flex items-center gap-2">
            <span>14-Day Decay Curve</span>
            <span className="text-[10px] font-mono text-slate-400 font-normal">
              {forecast.totalDue14d} due • peak {forecast.peakCount}/day
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
          <label className="flex items-center gap-1 text-slate-300">
            <span>Cap</span>
            <input
              type="number"
              min={1}
              max={500}
              value={dailyCap}
              onChange={(e) => {
                const v = Math.max(1, Math.min(500, Math.floor(Number(e.target.value) || DEFAULT_DAILY_REVIEW_CAP)));
                updateSettings({ study: { dailyReviewCap: v } });
              }}
              className="input-hud !w-14 !px-1.5 !py-0.5 !text-[10px] font-mono !rounded-md"
              aria-label="Daily Review Cap"
            />
          </label>
          <button
            type="button"
            disabled={!hasSpike}
            onClick={() => vaultActions.smoothBacklog(dailyCap)}
            title="Redistribute excess cards across subsequent days while keeping SM-2 intervals intact"
            className="btn !py-1 !px-2 !text-[10px] !border-cyan-500/40 !text-cyan-200 cursor-pointer disabled:opacity-40"
          >
            Smooth Backlog
          </button>
        </div>
      </div>

      <div className="relative h-20 flex items-end gap-1 pt-2 px-1 rounded-xl bg-void/70 border border-slate-800/80">
        {/* Daily cap dashed line */}
        <div
          className="absolute inset-x-1 border-t border-dashed border-amber-400/55 pointer-events-none"
          style={{ bottom: `calc(${capPct}% + 16px)` }}
          title={`Daily review cap: ${dailyCap}`}
        />

        {forecast.days.map((d) => {
          const pct = d.count > 0 ? Math.max(6, Math.round((d.count / maxVal) * 100)) : 0;
          const overCap = d.count > dailyCap;
          const barColor = overCap
            ? 'bg-gradient-to-t from-rose-600/80 to-amber-400/90'
            : d.corruptedCount > 0
              ? 'bg-gradient-to-t from-violet-600/80 to-rose-400/80'
              : 'bg-gradient-to-t from-violet-600/70 to-cyan-400/90';

          return (
            <div
              key={d.dateKey}
              className="flex-1 min-w-0 flex flex-col items-center justify-end h-full gap-0.5"
              title={`${d.label} (${d.dateKey}): ${d.count} due (${d.corruptedCount} corrupted)`}
            >
              <div className="w-full flex-1 flex items-end">
                {d.count > 0 ? (
                  <div className={`w-full rounded-t-sm transition-all ${barColor}`} style={{ height: `${pct}%` }} />
                ) : (
                  <div className="w-full h-px bg-slate-800" />
                )}
              </div>
              <span className={`text-[8px] font-mono leading-none pb-0.5 truncate w-full text-center ${d.dayOffset === 0 ? 'text-cyan-300 font-bold' : 'text-slate-500'}`}>
                {d.dayOffset === 0 ? 'T' : d.dayOffset}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
