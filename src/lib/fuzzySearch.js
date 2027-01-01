/**
 * Pure fuzzy search and command ranking helpers (no DOM/store imports).
 */

/**
 * Scores how well `query` matches `text`.
 * Rewards exact matches, prefixes, contiguous substrings, and ordered
 * subsequences with consecutive-character and word-boundary bonuses.
 */
export function fuzzyScore(query, text) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return { match: true, score: 0 };

  const t = String(text ?? '').toLowerCase();
  if (!t) return { match: false, score: -Infinity };

  if (t === q) return { match: true, score: 1000 + q.length };
  if (t.startsWith(q)) return { match: true, score: 600 + q.length * 4 - (t.length - q.length) * 0.25 };

  const subIdx = t.indexOf(q);
  if (subIdx >= 0) {
    const boundaryBonus = subIdx === 0 || /[\s\-_/:.#[\]()]/.test(t[subIdx - 1]) ? 80 : 0;
    return {
      match: true,
      score: 350 + boundaryBonus + q.length * 3 - subIdx * 0.5 - (t.length - q.length) * 0.1,
    };
  }

  let qi = 0;
  let score = 0;
  let consecutive = 0;
  let firstMatchIdx = -1;

  for (let ti = 0; ti < t.length && qi < q.length; ti += 1) {
    if (t[ti] === q[qi]) {
      if (firstMatchIdx < 0) firstMatchIdx = ti;
      consecutive += 1;
      const isBoundary = ti === 0 || /[\s\-_/:.#[\]()]/.test(t[ti - 1]);
      score += 12 + (consecutive > 1 ? consecutive * 8 : 0) + (isBoundary ? 16 : 0);
      qi += 1;
    } else {
      consecutive = 0;
    }
  }

  if (qi < q.length) return { match: false, score: -Infinity };

  // Prefer tighter matches closer to the start of the string.
  score -= Math.max(0, firstMatchIdx) * 0.5;
  score -= Math.max(0, t.length - q.length) * 0.1;
  return { match: true, score };
}

/**
 * Filters and ranks command palette items against `query`.
 * Matches against `item.title`, `item.subtitle`, and `(item.keywords || []).join(' ')`.
 * Preserves input order when scores tie.
 */
export function rankCommands(items = [], query = '') {
  const q = String(query ?? '').trim();
  if (!q) return [...items];

  const ranked = [];
  items.forEach((item, index) => {
    const titleScore = fuzzyScore(q, item?.title || '');
    const subtitleScore = fuzzyScore(q, item?.subtitle || '');
    const keywordsText = Array.isArray(item?.keywords) ? item.keywords.join(' ') : '';
    const keywordsScore = fuzzyScore(q, keywordsText);

    const bestScore = Math.max(
      titleScore.match ? titleScore.score * 1.25 : -Infinity,
      subtitleScore.match ? subtitleScore.score * 0.9 : -Infinity,
      keywordsScore.match ? keywordsScore.score * 0.75 : -Infinity,
    );

    if (bestScore > -Infinity) {
      ranked.push({ item, score: bestScore, index });
    }
  });

  ranked.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.index - b.index));
  return ranked.map((r) => r.item);
}
