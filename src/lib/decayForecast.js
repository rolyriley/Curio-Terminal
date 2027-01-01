/**
 * 14-day SM-2 decay forecaster and load smoother (pure module, no DOM/store imports).
 * Smoothing adjusts ONLY nextReviewAt while preserving SM-2 intervalDays & easeFactor.
 */
import { DAY_MS } from './sm2.js';

export const DEFAULT_DAILY_REVIEW_CAP = 20;

function startOfDay(ms) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function formatDayLabel(dayOffset, dayStartMs) {
  if (dayOffset === 0) return 'Today';
  if (dayOffset === 1) return 'Tmr';
  const d = new Date(dayStartMs);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function dateKeyOf(ms) {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getBucketDayOffset(curio, todayStart, horizonDays = 14) {
  if (!curio || curio.drillable === false) return null;
  const nextAt = Number(curio.nextReviewAt);
  if (curio.status !== 'repaired') return 0;
  if (!Number.isFinite(nextAt) || nextAt <= 0) return null;
  if (nextAt < todayStart + DAY_MS) return 0;
  const diff = Math.floor((nextAt - todayStart) / DAY_MS);
  if (diff >= horizonDays) return null;
  return diff;
}

export function build14DayForecast(curios = [], now = Date.now()) {
  const todayStart = startOfDay(now);
  const horizonDays = 14;
  const days = Array.from({ length: horizonDays }, (_, i) => {
    const ms = todayStart + i * DAY_MS;
    return {
      dayOffset: i,
      dateKey: dateKeyOf(ms),
      label: formatDayLabel(i, ms),
      count: 0,
      overdueCount: 0,
      corruptedCount: 0,
      curioIds: [],
    };
  });

  let overdueNowCount = 0;

  for (const c of Array.isArray(curios) ? curios : []) {
    const offset = getBucketDayOffset(c, todayStart, horizonDays);
    if (offset === null) continue;
    const bucket = days[offset];
    bucket.count += 1;
    bucket.curioIds.push(c.id);
    if (c.status !== 'repaired') {
      bucket.corruptedCount += 1;
      if (offset === 0) overdueNowCount += 1;
    } else if (Number(c.nextReviewAt) <= now) {
      bucket.overdueCount += 1;
      overdueNowCount += 1;
    }
  }

  const totalDue14d = days.reduce((sum, d) => sum + d.count, 0);
  const peakCount = days.reduce((max, d) => Math.max(max, d.count), 0);

  return { days, totalDue14d, peakCount, overdueNowCount };
}

/**
 * Gently redistributes excess overdue/spiked Curios across subsequent days
 * so no day exceeds `dailyCap`. Prioritizes lowest easeFactor and corrupted
 * cards on earlier days while strictly preserving intervalDays & easeFactor.
 */
export function computeSmoothedSchedule(
  curios = [],
  { dailyCap = DEFAULT_DAILY_REVIEW_CAP, now = Date.now(), horizonDays = 14 } = {},
) {
  const cap = Math.max(1, Math.min(500, Math.floor(Number(dailyCap) || DEFAULT_DAILY_REVIEW_CAP)));
  const todayStart = startOfDay(now);
  const maxSpan = Math.max(horizonDays, 14) + 60;
  const before = build14DayForecast(curios, now);

  const candidates = (Array.isArray(curios) ? curios : [])
    .filter((c) => c && c.drillable !== false)
    .map((c) => {
      const origOffset = getBucketDayOffset(c, todayStart, maxSpan);
      if (origOffset === null) return null;
      return {
        curio: c,
        origOffset,
        isCorrupted: c.status !== 'repaired',
        ease: Number.isFinite(Number(c.easeFactor)) ? Number(c.easeFactor) : 2.5,
        nextReviewAt: Number(c.nextReviewAt) || 0,
      };
    })
    .filter(Boolean);

  // Lowest easeFactor & corrupted cards get earliest slots first.
  candidates.sort((a, b) => {
    if (a.origOffset !== b.origOffset) return a.origOffset - b.origOffset;
    if (a.isCorrupted !== b.isCorrupted) return a.isCorrupted ? -1 : 1;
    if (a.ease !== b.ease) return a.ease - b.ease;
    return a.nextReviewAt - b.nextReviewAt;
  });

  const buckets = new Map();
  const getCount = (offset) => buckets.get(offset) || 0;
  const updates = [];

  for (const item of candidates) {
    let targetOffset = item.origOffset;
    while (getCount(targetOffset) >= cap && targetOffset < maxSpan) {
      targetOffset += 1;
    }
    buckets.set(targetOffset, getCount(targetOffset) + 1);

    if (targetOffset !== item.origOffset) {
      // Noon on target day avoids midnight DST/timezone boundary flips
      const targetMs = todayStart + targetOffset * DAY_MS + 12 * 3600 * 1000;
      updates.push({
        id: item.curio.id,
        fromOffset: item.origOffset,
        toOffset: targetOffset,
        nextReviewAt: targetMs,
      });
    }
  }

  let afterPeak = 0;
  for (let i = 0; i < horizonDays; i += 1) {
    afterPeak = Math.max(afterPeak, getCount(i));
  }

  return {
    updates,
    movedCount: updates.length,
    beforePeak: before.peakCount,
    afterPeak,
    dailyCap: cap,
  };
}
