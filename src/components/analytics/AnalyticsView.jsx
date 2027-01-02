import React, { useMemo, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore } from '../../store/vaultStore.js';
import { settingsStore } from '../../services/settings.js';
import { focusStore } from '../../store/focusStore.js';
import { pastPaperStore } from '../../store/pastPaperStore.js';
import { reviewLogStore } from '../../store/reviewLogStore.js';
import { computeFocusStats } from '../../lib/focusStats.js';
import { buildErrorAnalytics, buildStudyActivityHeatmap } from '../../lib/activityAnalytics.js';
import { PastPapersPanel } from './PastPapersPanel.jsx';

const LEVEL_CLASSES = [
  'bg-slate-900 border-slate-800',
  'bg-emerald-950 border-emerald-800/70',
  'bg-emerald-700/75 border-emerald-600/80',
  'bg-emerald-500/85 border-emerald-400',
  'bg-cyan-400 border-cyan-200',
];

export function AnalyticsView() {
  const isDaylight = useStore(settingsStore, (s) => (s.theme || 'default') === 'daylight');
  const curios = useStore(vaultStore, (s) => s.curios);
  const sectors = useStore(vaultStore, (s) => s.sectors);
  const focusSessions = useStore(focusStore, (s) => s.sessions);
  const pastPapers = useStore(pastPaperStore, (s) => s.papers);
  const reviewLogs = useStore(reviewLogStore, (s) => s.logs);

  const [tab, setTab] = useState('overview'); // 'overview' | 'papers' | 'syllabus'
  const [hoveredDay, setHoveredDay] = useState(null);

  const focusStats = useMemo(() => computeFocusStats(focusSessions), [focusSessions]);
  const errorStats = useMemo(
    () => buildErrorAnalytics({ reviewLogs, pastPapers, curios, sectors }),
    [reviewLogs, pastPapers, curios, sectors],
  );
  const heatmap = useMemo(
    () => buildStudyActivityHeatmap({ reviewLogs, pastPapers, focusSessions, weeks: 16 }),
    [reviewLogs, pastPapers, focusSessions],
  );

  const maxHourTotal = Math.max(1, ...errorStats.byHour.map((h) => h.total));
  const maxSubjTotal = Math.max(1, ...errorStats.subjectRows.map((s) => s.total));

  return (
    <div className="h-full overflow-y-auto p-3 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-extrabold text-white tracking-tight">Analytics &amp; Exam Readiness</h1>
          <p className="text-[11px] font-mono text-slate-400">
            Error breakdown, 16-week study streak heatmap, past-paper trends &amp; syllabus blind spots
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          {[
            ['overview', '📊 Errors & Streak'],
            ['papers', `📄 Past Papers (${pastPapers.length})`],
            ['syllabus', '🗺 Syllabus Heatmap'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-mono border cursor-pointer ${tab === id ? 'chip-active' : 'bg-void border-slate-800 text-slate-400'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab !== 'overview' ? (
        <PastPapersPanel subMode={tab} />
      ) : (
        <div className="space-y-4">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5">
            <div className="p-3 rounded-xl glass border border-slate-800">
              <div className="hud-label">Today Focus</div>
              <div className="text-xl font-extrabold text-cyan-300 font-mono">{focusStats.todayMinutes}m</div>
              <div className="text-[10px] font-mono text-slate-400">{focusStats.completedPomodorosToday} Pomodoros</div>
            </div>
            <div className="p-3 rounded-xl glass border border-slate-800">
              <div className="hud-label">Activity Streak</div>
              <div className="text-xl font-extrabold text-emerald-300 font-mono">{heatmap.streak}d</div>
              <div className="text-[10px] font-mono text-slate-400">{heatmap.activeDays} active days / 16w</div>
            </div>
            <div className="p-3 rounded-xl glass border border-slate-800">
              <div className="hud-label">7d Accuracy</div>
              <div className="text-xl font-extrabold text-violet-200 font-mono">
                {errorStats.accuracy7d === null ? '—' : `${errorStats.accuracy7d}%`}
              </div>
              <div className="text-[10px] font-mono text-slate-400">{errorStats.totalReviews7d} repairs</div>
            </div>
            <div className="p-3 rounded-xl glass border border-slate-800">
              <div className="hud-label">7d Focus Hours</div>
              <div className="text-xl font-extrabold text-amber-200 font-mono">{focusStats.rolling7DayHours}h</div>
              <div className="text-[10px] font-mono text-slate-400">{focusStats.completionRatePct}% completion</div>
            </div>
            <div className="p-3 rounded-xl glass border border-rose-500/30 col-span-2 md:col-span-1">
              <div className="hud-label !text-rose-300">Weakest Cluster</div>
              <div className="text-xs font-bold text-white truncate mt-1">
                {errorStats.weakestCluster ? errorStats.weakestCluster.name : 'No errors logged'}
              </div>
              <div className="text-[10px] font-mono text-rose-300">
                {errorStats.weakestCluster ? `${errorStats.weakestCluster.total} misses` : 'Keep drilling'}
              </div>
            </div>
          </div>

          {/* 16-week GitHub-Style Activity Heatmap */}
          <div className="p-4 rounded-2xl glass border border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-mono font-bold text-emerald-300">16-Week Study Activity Heatmap</div>
              <div className="text-[10px] font-mono text-slate-400">
                {hoveredDay
                  ? `${hoveredDay.date}: ${hoveredDay.repairs} repairs • ${hoveredDay.papers} papers • ${hoveredDay.focusMin}m focus`
                  : `${heatmap.totalRepairs} repairs • ${heatmap.totalPapers} papers • ${heatmap.totalFocusMin}m focus`}
              </div>
            </div>
            <div className="overflow-x-auto max-w-full pb-1">
              <div className="inline-flex gap-1 min-w-max">
                {heatmap.columns.map((week, wIdx) => (
                  <div key={wIdx} className="flex flex-col gap-1">
                    {week.map((day) => (
                      <button
                        key={day.date}
                        type="button"
                        onMouseEnter={() => setHoveredDay(day)}
                        onFocus={() => setHoveredDay(day)}
                        onClick={() => setHoveredDay(day)}
                        title={`${day.date}: ${day.repairs} repairs, ${day.papers} papers, ${day.focusMin}m focus`}
                        style={day.level === 0 && isDaylight ? { backgroundColor: '#e2e8f0', borderColor: '#cbd5e1' } : undefined}
                        className={`w-4 h-4 rounded-[3px] border cursor-pointer transition-transform hover:scale-125 ${day.level === 0 && isDaylight ? '' : LEVEL_CLASSES[day.level]}`}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Error Breakdown by Subject & Hour of Day */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="p-4 rounded-2xl glass border border-slate-800 space-y-3">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="font-bold text-white">Errors by Subject (C / F / U)</span>
                <span className="flex gap-2 text-[10px]">
                  <span className="text-amber-300">■ Careless</span>
                  <span className="text-cyan-300">■ Forgotten</span>
                  <span className="text-rose-300">■ Unlearned</span>
                </span>
              </div>
              {errorStats.subjectRows.length === 0 ? (
                <div className="py-6 text-center text-xs font-mono text-slate-500">
                  No error data yet — grade Repair cards or log Past Papers.
                </div>
              ) : (
                <div className="space-y-2">
                  {errorStats.subjectRows.slice(0, 8).map((row) => (
                    <div key={row.name} className="space-y-1">
                      <div className="flex justify-between text-[11px] font-mono">
                        <span className="text-slate-200 truncate">{row.name}</span>
                        <span className="text-slate-400">{row.total}</span>
                      </div>
                      <div className="h-2.5 rounded-full bg-void overflow-hidden flex">
                        <div className="bg-amber-400" style={{ width: `${(row.Careless / maxSubjTotal) * 100}%` }} />
                        <div className="bg-cyan-400" style={{ width: `${(row.Forgotten / maxSubjTotal) * 100}%` }} />
                        <div className="bg-rose-400" style={{ width: `${(row.Unlearned / maxSubjTotal) * 100}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-4 rounded-2xl glass border border-slate-800 space-y-3">
              <div className="text-xs font-mono font-bold text-white">Mistakes by Hour of Day (00:00–23:59)</div>
              <div className="overflow-x-auto max-w-full">
                <svg viewBox="0 0 480 120" className="w-full min-w-[320px] h-32">
                  {errorStats.byHour.map((h) => {
                    const x = h.hour * 20 + 2;
                    const barH = (h.total / maxHourTotal) * 86;
                    const y = 96 - barH;
                    return (
                      <g key={h.hour}>
                        <rect
                          x={x}
                          y={y}
                          width="14"
                          height={Math.max(2, barH)}
                          rx="2"
                          fill={h.total > 0 ? (isDaylight ? '#dc2626' : '#f43f5e') : (isDaylight ? '#e2e8f0' : '#1e293b')}
                        >
                          <title>{`${String(h.hour).padStart(2, '0')}:00 — ${h.total} errors`}</title>
                        </rect>
                        {h.hour % 3 === 0 && (
                          <text x={x + 7} y="112" textAnchor="middle" fontSize="9" fill={isDaylight ? '#475569' : '#94a3b8'} fontFamily="monospace">
                            {String(h.hour).padStart(2, '0')}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
              {errorStats.chapterRows.length > 0 && (
                <div className="pt-2 border-t border-slate-800 flex flex-wrap gap-1.5">
                  {errorStats.chapterRows.slice(0, 5).map((ch) => (
                    <span key={ch.name} className="px-2 py-0.5 rounded-lg bg-rose-950/35 border border-rose-500/35 text-[10px] font-mono text-rose-200">
                      {ch.name}: {ch.total}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Per-Subject Focus Breakdown */}
          {focusStats.subjectBreakdown?.length > 0 && (
            <div className="p-4 rounded-2xl glass border border-slate-800 space-y-2.5">
              <div className="text-xs font-mono font-bold text-cyan-300">Focus Time by Subject (All Logged)</div>
              <div className="space-y-1.5">
                {focusStats.subjectBreakdown.map((s) => (
                  <div key={s.subject} className="flex items-center gap-3 text-[11px] font-mono">
                    <span className="w-28 truncate text-slate-200">{s.subject}</span>
                    <div className="flex-1 h-2 rounded-full bg-void overflow-hidden">
                      <div className="h-full bg-gradient-to-r from-violet-500 to-cyan-400" style={{ width: `${s.pct}%` }} />
                    </div>
                    <span className="w-16 text-right text-slate-300">{s.minutes}m</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
