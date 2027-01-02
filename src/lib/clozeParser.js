/**
 * Pure Cloze `{{keyword}}` span parser for Exam Spec phrasing drills.
 */
const CLOZE_RE = /\{\{([^{}]+)\}\}/g;

export function hasClozeSpans(text = '') {
  return /\{\{[^{}]+\}\}/.test(String(text || ''));
}

export function parseClozeSpec(text = '') {
  const src = String(text || '');
  const segments = [];
  let lastIndex = 0;
  let clozeIndex = 0;
  CLOZE_RE.lastIndex = 0;

  let m;
  while ((m = CLOZE_RE.exec(src)) !== null) {
    if (m.index > lastIndex) {
      segments.push({ type: 'text', value: src.slice(lastIndex, m.index) });
    }
    const val = String(m[1] || '').trim();
    if (val) {
      segments.push({ type: 'cloze', value: val, index: clozeIndex });
      clozeIndex += 1;
    }
    lastIndex = m.index + m[0].length;
  }

  if (lastIndex < src.length) {
    segments.push({ type: 'text', value: src.slice(lastIndex) });
  }

  return {
    segments,
    clozeCount: clozeIndex,
    hasExplicitCloze: clozeIndex > 0,
  };
}

/**
 * Generates automatic cloze segments from plain Exam Spec text if the user
 * hasn't tagged explicit `{{keywords}}` yet (masks key formulas/numbers/long terms).
 */
export function parseClozeSpecWithFallback(text = '') {
  const parsed = parseClozeSpec(text);
  if (parsed.hasExplicitCloze) return parsed;
  const src = String(text || '').trim();
  if (!src) return parsed;

  const words = src.split(/(\s+)/);
  let idx = 0;
  let picked = 0;
  const segments = words.map((tok) => {
    if (/^\s+$/.test(tok)) return { type: 'text', value: tok };
    const clean = tok.replace(/^[("'[]+|[)"'\],.;:!?]+$/g, '');
    const isCandidate = clean.length >= 6 || /\d/.test(clean);
    if (isCandidate && picked < 4 && (idx % 3 === 1 || /\d/.test(clean))) {
      picked += 1;
      idx += 1;
      return { type: 'cloze', value: tok, index: picked - 1 };
    }
    idx += 1;
    return { type: 'text', value: tok };
  });

  if (picked === 0) return parsed;
  return { segments, clozeCount: picked, hasExplicitCloze: false };
}
