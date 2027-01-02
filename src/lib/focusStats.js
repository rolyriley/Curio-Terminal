/**
 * Pure Pomodoro / Exam Pace focus session schema & stats aggregation helpers.
 * Zero DOM or Firebase imports so Node tests can run directly.
 */
import { stripBase64ImagesForStorage } from './imageAttach.js';

export const FOCUS_MODES = Object.freeze(['pomodoro', 'exam', 'break']);

export function toLocalDateKey(ts = Date.now()) {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function normalizeFocusSession(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const id = String(s.id || '').trim() || `foc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const mode = FOCUS_MODES.includes(s.mode) ? s.mode : 'pomodoro';
  const subject = String(s.subject || 'General').trim().slice(0, 48) || 'General';
  const plannedMin = Math.max(1, Math.min(300, Math.round((Number(s.plannedMin) || 25) * 10) / 10));
  const rawActual = Number(s.actualMin);
  const actualMin = Number.isFinite(rawActual) && rawActual >= 0
    ? Math.round(rawActual * 100) / 100
    : plannedMin;
  const endedAt = Number(s.endedAt) || Date.now();
  const startedAt = Number(s.startedAt) || Math.max(0, endedAt - Math.round(actualMin * 60000));
  return {
    id,
    mode,
    subject,
    plannedMin,
    actualMin,
    completed: Boolean(s.completed),
    startedAt,
    endedAt,
    note: stripBase64ImagesForStorage(String(s.note || '')).trim().slice(0, 240),
  };
}

export function toFirestoreFocusSession(session) {
  const n = normalizeFocusSession(session);
  return {
    mode: n.mode,
    subject: n.subject,
    plannedMin: n.plannedMin,
    actualMin: n.actualMin,
    completed: n.completed,
    startedAt: n.startedAt,
    endedAt: n.endedAt,
    note: n.note,
  };
}

export function computeFocusStats(sessions = [], now = Date.now()) {
  const list = (Array.isArray(sessions) ? sessions : [])
    .filter((s) => s && typeof s === 'object')
    .map(normalizeFocusSession);

  const todayKey = toLocalDateKey(now);
  const workSessions = list.filter((s) => s.mode !== 'break');

  const todaySessions = workSessions.filter((s) => toLocalDateKey(s.endedAt) === todayKey);
  const todayMinutes = Math.round(todaySessions.reduce((acc, s) => acc + (s.actualMin || 0), 0) * 10) / 10;
  const completedPomodorosToday = todaySessions.filter((s) => s.mode === 'pomodoro' && s.completed).length;

  const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000;
  const recent7d = workSessions.filter((s) => s.endedAt >= sevenDaysAgo && s.endedAt <= now + 60000);
  const rolling7DayMinutes = recent7d.reduce((acc, s) => acc + (s.actualMin || 0), 0);
  const rolling7DayHours = Math.round((rolling7DayMinutes / 60) * 100) / 100;

  const completedCount = workSessions.filter((s) => s.completed).length;
  const completionRatePct = workSessions.length > 0
    ? Math.round((completedCount / workSessions.length) * 100)
    : 0;

  // Daily minutes map (local date YYYY-MM-DD -> minutes)
  const dailyMinutesByDate = {};
  const activeDateKeys = new Set();
  for (const s of workSessions) {
    const key = toLocalDateKey(s.endedAt);
    if (!key) continue;
    dailyMinutesByDate[key] = Math.round(((dailyMinutesByDate[key] || 0) + (s.actualMin || 0)) * 10) / 10;
    if ((s.actualMin || 0) >= 1 || s.completed) activeDateKeys.add(key);
  }

  // Daily focus streak: consecutive local days ending today (or yesterday if today has no logged session yet)
  let dailyStreak = 0;
  const cursor = new Date(now);
  cursor.setHours(12, 0, 0, 0);
  if (!activeDateKeys.has(toLocalDateKey(cursor.getTime()))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (activeDateKeys.has(toLocalDateKey(cursor.getTime()))) {
    dailyStreak += 1;
    cursor.setDate(cursor.getDate() - 1);
    if (dailyStreak > 3650) break;
  }

  // Subject breakdown
  const subjMap = new Map();
  let totalFocusMinutes = 0;
  for (const s of workSessions) {
    const label = s.subject || 'General';
    const prev = subjMap.get(label) || 0;
    subjMap.set(label, prev + (s.actualMin || 0));
    totalFocusMinutes += s.actualMin || 0;
  }
  const subjectBreakdown = Array.from(subjMap.entries())
    .map(([subject, minutes]) => ({
      subject,
      minutes: Math.round(minutes * 10) / 10,
      pct: totalFocusMinutes > 0 ? Math.round((minutes / totalFocusMinutes) * 100) : 0,
    }))
    .sort((a, b) => b.minutes - a.minutes);

  return {
    todayMinutes,
    completedPomodorosToday,
    dailyStreak,
    rolling7DayHours,
    completionRatePct,
    totalSessions: workSessions.length,
    totalFocusMinutes: Math.round(totalFocusMinutes * 10) / 10,
    subjectBreakdown,
    dailyMinutesByDate,
  };
}
