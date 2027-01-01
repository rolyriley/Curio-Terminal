/**
 * Pure Exam Pace timer metrics and summary formatters.
 */
export function computeExamPaceMetrics({
  elapsedSec = 0,
  totalSec = 2700,
  totalQuestions = 40,
  completedCount = 0,
  currentQ = 1,
} = {}) {
  const safeTotal = Math.max(60, Number(totalSec) || 2700);
  const safeQs = Math.max(1, Math.floor(Number(totalQuestions) || 1));
  const safeElapsed = Math.max(0, Math.min(safeTotal, Number(elapsedSec) || 0));
  const safeCompleted = Math.max(0, Math.floor(Number(completedCount) || 0));

  const targetSecPerQ = safeTotal / safeQs;
  const actualAvgSecPerQ = safeCompleted > 0 ? safeElapsed / safeCompleted : null;
  const expectedQ = Math.min(safeQs, Math.max(1, Math.floor(safeElapsed / targetSecPerQ) + 1));

  // Positive deltaSec = ahead of target pace (saving time); negative = behind
  const expectedElapsedForCompleted = safeCompleted * targetSecPerQ;
  const deltaSec = safeCompleted > 0
    ? Math.round(expectedElapsedForCompleted - safeElapsed)
    : Math.round((Math.min(safeQs, Math.max(1, currentQ)) - 1) * targetSecPerQ - safeElapsed);

  let paceStatus = 'on-pace';
  if (deltaSec >= Math.max(10, targetSecPerQ * 0.15)) paceStatus = 'ahead';
  else if (deltaSec <= -Math.max(10, targetSecPerQ * 0.15)) paceStatus = 'behind';

  const progressPct = Math.min(100, Math.round((safeElapsed / safeTotal) * 100));

  return {
    targetSecPerQ,
    actualAvgSecPerQ,
    expectedQ,
    deltaSec,
    paceStatus,
    progressPct,
  };
}

export function formatSecShort(sec) {
  const s = Math.max(0, Math.round(Math.abs(Number(sec) || 0)));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r === 0 ? `${m}m` : `${m}m ${r}s`;
}

export function formatPaceDelta(deltaSec) {
  const d = Math.round(Number(deltaSec) || 0);
  if (Math.abs(d) < 5) return 'On pace';
  return d > 0 ? `+${formatSecShort(d)} ahead` : `-${formatSecShort(d)} behind`;
}

export function formatPaceSummaryText(summary) {
  if (!summary) return '';
  const totalStr = formatSecShort(summary.elapsedSec);
  const avgStr = summary.avgSecPerQ !== null ? `${summary.avgSecPerQ.toFixed(1)}s/Q` : '—';
  const targetStr = `${summary.targetSecPerQ.toFixed(1)}s/Q`;
  const skippedStr = Array.isArray(summary.skippedQs) && summary.skippedQs.length > 0
    ? summary.skippedQs.map((q) => `Q${q}`).join(', ')
    : 'None';
  return [
    `Exam Pace Summary (${summary.completedCount}/${summary.totalQuestions} Qs)`,
    `Total time: ${totalStr} (of ${summary.durationMin}m)`,
    `Avg pace: ${avgStr} (target ${targetStr})`,
    `Skipped Qs: ${skippedStr}`,
  ].join('\n');
}
