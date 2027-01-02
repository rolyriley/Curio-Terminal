/**
 * Pure analytics builders for Error Analytics Dashboard and 16-week GitHub-style
 * Study Activity & Streak Heatmap (combining Repairs, Past Papers, and Focus sessions).
 */
import { toLocalDateKey } from './focusStats.js';

export function buildErrorAnalytics({
  reviewLogs = [],
  pastPapers = [],
  curios = [],
  sectors = [],
  nowMs = Date.now(),
} = {}) {
  const sectorMap = new Map((sectors || []).map((s) => [s.id, s.name]));
  const curioMap = new Map((curios || []).map((c) => [c.id, c]));

  const bySubject = {};
  const byChapter = {};
  const byHour = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    Careless: 0,
    Forgotten: 0,
    Unlearned: 0,
    total: 0,
  }));

  const bump = (map, key, cat, count = 1) => {
    const cleanKey = String(key || 'General').trim() || 'General';
    if (!map[cleanKey]) map[cleanKey] = { name: cleanKey, Careless: 0, Forgotten: 0, Unlearned: 0, total: 0 };
    const safeCat = (cat === 'Careless' || cat === 'Forgotten' || cat === 'Unlearned') ? cat : 'Forgotten';
    map[cleanKey][safeCat] += count;
    map[cleanKey].total += count;
  };

  let totalReviews7d = 0;
  let passedReviews7d = 0;
  const sevenDaysAgo = nowMs - 7 * 86400000;

  for (const log of (reviewLogs || [])) {
    const ts = Number(log.ts) || nowMs;
    const isRecent = ts >= sevenDaysAgo;
    const passed = log.rating === 'good' || log.rating === 'easy';
    if (isRecent) {
      totalReviews7d += 1;
      if (passed) passedReviews7d += 1;
    }
    if (log.rating === 'again' || log.rating === 'hard' || log.errorTag) {
      const curio = curioMap.get(log.curioId);
      const subject = log.subject || (curio ? sectorMap.get(curio.sectorId) : null) || 'General';
      const chapter = log.chapter || curio?.tags?.[0] || curio?.title?.slice(0, 24) || 'General';
      const cat = log.errorTag || (log.rating === 'again' ? 'Unlearned' : 'Forgotten');
      bump(bySubject, subject, cat, 1);
      bump(byChapter, chapter, cat, 1);
      const h = new Date(ts).getHours();
      if (h >= 0 && h <= 23) {
        byHour[h][cat] += 1;
        byHour[h].total += 1;
      }
    }
  }

  for (const p of (pastPapers || [])) {
    const h = new Date(Number(p.loggedAt) || nowMs).getHours();
    const chapter = p.tags?.[0] || p.paperCode || 'Paper';
    ['Careless', 'Forgotten', 'Unlearned'].forEach((cat) => {
      const c = Number(p.errors?.[cat]) || 0;
      if (c > 0) {
        bump(bySubject, p.subject, cat, c);
        bump(byChapter, `${p.subject}: ${chapter}`, cat, c);
        if (h >= 0 && h <= 23) {
          byHour[h][cat] += c;
          byHour[h].total += c;
        }
      }
    });
  }

  const subjectRows = Object.values(bySubject).sort((a, b) => b.total - a.total);
  const chapterRows = Object.values(byChapter).sort((a, b) => b.total - a.total);
  const totalErrors = subjectRows.reduce((acc, r) => acc + r.total, 0);
  const accuracy7d = totalReviews7d > 0 ? Math.round((passedReviews7d / totalReviews7d) * 100) : null;

  return {
    totalErrors,
    totalReviews7d,
    accuracy7d,
    subjectRows,
    chapterRows: chapterRows.slice(0, 8),
    byHour,
    weakestSubject: subjectRows[0] || null,
    weakestCluster: chapterRows[0] || null,
  };
}

export function buildStudyActivityHeatmap({
  reviewLogs = [],
  pastPapers = [],
  focusSessions = [],
  weeks = 16,
  nowMs = Date.now(),
} = {}) {
  const buckets = new Map();
  const ensure = (key) => {
    if (!buckets.has(key)) buckets.set(key, { date: key, repairs: 0, papers: 0, focusMin: 0, score: 0 });
    return buckets.get(key);
  };

  for (const r of (reviewLogs || [])) {
    const b = ensure(toLocalDateKey(r.ts || nowMs));
    b.repairs += 1;
  }
  for (const p of (pastPapers || [])) {
    const b = ensure(toLocalDateKey(p.loggedAt || nowMs));
    b.papers += 1;
  }
  for (const s of (focusSessions || [])) {
    if (s.mode === 'break') continue;
    const b = ensure(toLocalDateKey(s.endedAt || s.startedAt || nowMs));
    b.focusMin += Math.round(Number(s.actualMin) || 0);
  }

  const totalDays = Math.max(7, weeks * 7);
  const today = new Date(nowMs);
  today.setHours(12, 0, 0, 0);
  const days = [];
  for (let offset = totalDays - 1; offset >= 0; offset -= 1) {
    const d = new Date(today.getTime() - offset * 86400000);
    const key = toLocalDateKey(d.getTime());
    const entry = buckets.get(key) || { date: key, repairs: 0, papers: 0, focusMin: 0, score: 0 };
    const score = entry.repairs + entry.papers * 8 + Math.round(entry.focusMin / 10);
    const level = score === 0 ? 0 : score <= 3 ? 1 : score <= 7 ? 2 : score <= 14 ? 3 : 4;
    days.push({
      ...entry,
      score,
      level,
      dayOfWeek: d.getDay(),
    });
  }

  let streak = 0;
  for (let i = days.length - 1; i >= 0; i -= 1) {
    if (days[i].score > 0) streak += 1;
    else if (i === days.length - 1) continue; // allow zero so far today
    else break;
  }

  const columns = [];
  for (let w = 0; w < weeks; w += 1) {
    columns.push(days.slice(w * 7, w * 7 + 7));
  }

  return {
    days,
    columns,
    streak,
    activeDays: days.filter((d) => d.score > 0).length,
    totalRepairs: days.reduce((a, d) => a + d.repairs, 0),
    totalPapers: days.reduce((a, d) => a + d.papers, 0),
    totalFocusMin: days.reduce((a, d) => a + d.focusMin, 0),
  };
}
