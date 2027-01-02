/**
 * Pure models for Past-Paper Tracker, user-editable Grade Boundaries,
 * and Syllabus Coverage Heatmap cross-referenced with Vault Curios & Past Papers.
 */

export const ERROR_CATEGORIES = ['Careless', 'Forgotten', 'Unlearned'];

export const DEFAULT_GRADE_BOUNDARIES = Object.freeze({
  default: [
    { grade: 'A*', minPct: 80 },
    { grade: 'A', minPct: 70 },
    { grade: 'B', minPct: 60 },
    { grade: 'C', minPct: 50 },
    { grade: 'D', minPct: 40 },
    { grade: 'E', minPct: 30 },
    { grade: 'U', minPct: 0 },
  ],
});

export function normalizeBoundaryRows(rows) {
  const list = Array.isArray(rows) ? rows : DEFAULT_GRADE_BOUNDARIES.default;
  return list
    .map((r) => ({
      grade: String(r?.grade || '').trim().slice(0, 6),
      minPct: Math.max(0, Math.min(100, Number(r?.minPct) || 0)),
    }))
    .filter((r) => r.grade)
    .sort((a, b) => b.minPct - a.minPct);
}

export function predictGrade(pct, subject = '', boundaryTable = DEFAULT_GRADE_BOUNDARIES) {
  const val = Number(pct);
  if (!Number.isFinite(val)) return '—';
  const rows = normalizeBoundaryRows(
    boundaryTable?.[subject] || boundaryTable?.default || DEFAULT_GRADE_BOUNDARIES.default,
  );
  for (const r of rows) {
    if (val >= r.minPct) return r.grade;
  }
  return rows[rows.length - 1]?.grade || 'U';
}

export function normalizePastPaper(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  if (!id) return null;
  const maxMarks = Math.max(1, Number(raw.maxMarks) || 1);
  const rawScore = Math.max(0, Math.min(maxMarks, Number(raw.rawScore) || 0));
  const pct = Math.round((rawScore / maxMarks) * 1000) / 10;
  const errs = raw.errors && typeof raw.errors === 'object' ? raw.errors : {};
  const tags = Array.isArray(raw.tags)
    ? [...new Set(raw.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean))]
    : [];
  const loggedAt = Number(raw.loggedAt) || Date.now();
  return {
    id,
    subject: String(raw.subject || 'General').trim().slice(0, 48) || 'General',
    paperCode: String(raw.paperCode || 'Paper').trim().slice(0, 64) || 'Paper',
    rawScore,
    maxMarks,
    pct,
    timeTakenMin: Math.max(0, Math.round(Number(raw.timeTakenMin) || 0)),
    errors: {
      Careless: Math.max(0, Math.round(Number(errs.Careless) || 0)),
      Forgotten: Math.max(0, Math.round(Number(errs.Forgotten) || 0)),
      Unlearned: Math.max(0, Math.round(Number(errs.Unlearned) || 0)),
    },
    tags,
    notes: String(raw.notes || '').trim().slice(0, 1000),
    loggedAt,
  };
}

export function toFirestorePastPaper(item) {
  const n = normalizePastPaper(item);
  if (!n) return {};
  return {
    subject: n.subject,
    paperCode: n.paperCode,
    rawScore: n.rawScore,
    maxMarks: n.maxMarks,
    pct: n.pct,
    timeTakenMin: n.timeTakenMin,
    errors: n.errors,
    tags: n.tags,
    notes: n.notes,
    loggedAt: n.loggedAt,
  };
}

export function normalizeSyllabusItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  if (!id) return null;
  return {
    id,
    subject: String(raw.subject || 'General').trim().slice(0, 48) || 'General',
    chapter: String(raw.chapter || 'Chapter').trim().slice(0, 100) || 'Chapter',
    keyword: String(raw.keyword || '').trim().toLowerCase().slice(0, 64),
    done: Boolean(raw.done),
    updatedAt: Number(raw.updatedAt) || Date.now(),
  };
}

export function toFirestoreSyllabusItem(item) {
  const n = normalizeSyllabusItem(item);
  if (!n) return {};
  return {
    subject: n.subject,
    chapter: n.chapter,
    keyword: n.keyword,
    done: n.done,
    updatedAt: n.updatedAt,
  };
}

export function computeSyllabusCoverage(syllabusItems = [], curios = [], pastPapers = []) {
  return (Array.isArray(syllabusItems) ? syllabusItems : []).map((item) => {
    const kw = (item.keyword || item.chapter || '').toLowerCase().trim();
    const subj = (item.subject || '').toLowerCase().trim();
    const tokens = kw.split(/\s+/).filter((t) => t.length >= 2);
    const matchesText = (hay) => {
      if (!hay) return false;
      const lower = String(hay).toLowerCase();
      if (kw && lower.includes(kw)) return true;
      return tokens.length > 0 && tokens.some((tok) => lower.includes(tok));
    };

    const linkedCurios = curios.filter((c) => {
      const hay = [c.title, ...(c.tags || []), c.examSpec || ''].join(' ');
      return matchesText(hay);
    });
    const repairedCount = linkedCurios.filter((c) => c.status === 'repaired').length;
    const masteryPct = linkedCurios.length > 0
      ? Math.round((repairedCount / linkedCurios.length) * 100)
      : 0;
    const paperHits = pastPapers.filter((p) => {
      if (subj && p.subject.toLowerCase() !== subj) return false;
      const hay = [p.paperCode, p.notes, ...(p.tags || [])].join(' ');
      return matchesText(hay);
    }).length;

    const status = linkedCurios.length === 0
      ? 'blind-spot'
      : masteryPct < 50
        ? 'weak'
        : masteryPct < 85
          ? 'growing'
          : 'mastered';

    return {
      ...item,
      curioCount: linkedCurios.length,
      repairedCount,
      masteryPct,
      paperHits,
      status,
    };
  });
}
