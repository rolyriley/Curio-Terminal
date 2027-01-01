/**
 * Lightweight SM-2 spaced repetition scheduler (pure module, no DOM/store imports).
 */

export const DAY_MS = 86400000;
export const DEFAULT_EASE_FACTOR = 2.5;
export const MIN_EASE_FACTOR = 1.3;

const round2 = (n) => Math.round(n * 100) / 100;

export function normalizeSm2Rating(rating) {
  const r = String(rating ?? '').trim().toLowerCase();
  if (r === 'again' || r === 'miss') return 'again';
  if (r === 'hard' || r === 'shaky') return 'hard';
  if (r === 'easy') return 'easy';
  return 'good';
}

export function isCurioDue(curio, now = Date.now()) {
  if (!curio || curio.drillable === false) return false;
  if (curio.status !== 'repaired') return true;
  return (
    typeof curio.nextReviewAt === 'number'
    && Number.isFinite(curio.nextReviewAt)
    && curio.nextReviewAt > 0
    && curio.nextReviewAt <= now
  );
}

/**
 * Computes next SM-2 scheduling fields for a Curio given a rating:
 * 'again' | 'hard' | 'good' | 'easy' (legacy aliases 'miss' | 'shaky' accepted).
 */
export function computeSm2Review(curio, rating, now = Date.now()) {
  const norm = normalizeSm2Rating(rating);
  const rawPrevInterval = Number(curio?.intervalDays);
  const prevInterval = Number.isFinite(rawPrevInterval) && rawPrevInterval > 0 ? rawPrevInterval : 0;
  const rawPrevEase = Number(curio?.easeFactor);
  const prevEase = Number.isFinite(rawPrevEase) && rawPrevEase >= MIN_EASE_FACTOR
    ? rawPrevEase
    : DEFAULT_EASE_FACTOR;
  const prevStreak = Math.max(0, Number(curio?.streak) || 0);

  if (norm === 'again') {
    return {
      rating: 'again',
      status: 'corrupted',
      streak: 0,
      intervalDays: 0,
      easeFactor: round2(Math.max(MIN_EASE_FACTOR, prevEase - 0.2)),
      nextReviewAt: now,
    };
  }

  if (norm === 'hard') {
    const intervalDays = prevInterval <= 0 ? 1 : Math.max(1, Math.round(prevInterval * 1.2));
    return {
      rating: 'hard',
      status: 'repaired',
      streak: prevStreak + 1,
      intervalDays,
      easeFactor: round2(Math.max(MIN_EASE_FACTOR, prevEase - 0.15)),
      nextReviewAt: now + intervalDays * DAY_MS,
    };
  }

  if (norm === 'easy') {
    const intervalDays = prevInterval <= 0
      ? 4
      : prevInterval === 1
        ? 8
        : Math.max(4, Math.round(prevInterval * prevEase * 1.3));
    return {
      rating: 'easy',
      status: 'repaired',
      streak: prevStreak + 1,
      intervalDays,
      easeFactor: round2(prevEase + 0.15),
      nextReviewAt: now + intervalDays * DAY_MS,
    };
  }

  // 'good'
  const intervalDays = prevInterval <= 0
    ? 1
    : prevInterval === 1
      ? 6
      : Math.max(2, Math.round(prevInterval * prevEase));
  return {
    rating: 'good',
    status: 'repaired',
    streak: prevStreak + 1,
    intervalDays,
    easeFactor: round2(prevEase),
    nextReviewAt: now + intervalDays * DAY_MS,
  };
}

export function formatIntervalLabel(intervalDays) {
  const days = Number(intervalDays) || 0;
  if (days <= 0) return 'Now';
  if (days < 14) return `${days}d`;
  if (days < 30) {
    const weeks = Math.round((days / 7) * 10) / 10;
    return `${weeks}w`;
  }
  const months = Math.round((days / 30) * 10) / 10;
  return `${months}mo`;
}

export function formatDueBadge(curio, now = Date.now()) {
  if (!curio || curio.drillable === false) return null;
  const nextAt = Number(curio.nextReviewAt);
  if (curio.status !== 'repaired') {
    if (Number.isFinite(nextAt) && nextAt > 0 && nextAt < now - DAY_MS) {
      const daysOverdue = Math.floor((now - nextAt) / DAY_MS);
      return { label: `OVERDUE ${daysOverdue}d`, tone: 'overdue' };
    }
    return { label: 'DUE NOW', tone: 'due' };
  }
  if (!Number.isFinite(nextAt) || nextAt <= 0) return null;
  if (nextAt <= now) {
    const daysOverdue = Math.floor((now - nextAt) / DAY_MS);
    return daysOverdue >= 1
      ? { label: `OVERDUE ${daysOverdue}d`, tone: 'overdue' }
      : { label: 'DUE NOW', tone: 'due' };
  }
  const daysUntil = Math.max(1, Math.ceil((nextAt - now) / DAY_MS));
  return { label: `IN ${formatIntervalLabel(daysUntil).toUpperCase()}`, tone: 'scheduled' };
}
