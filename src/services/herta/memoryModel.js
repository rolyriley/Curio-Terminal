/**
 * Pure persistent user memory domain model (no Firebase or DOM imports).
 * Capped at 50 items with semantic/token deduplication and category grouping.
 */
import { stripBase64ImagesForStorage } from '../../lib/imageAttach.js';

export const MEMORY_CATEGORIES = ['academics', 'hardware', 'preferences', 'goals', 'general'];
export const MAX_MEMORY_ITEMS = 50;
const MAX_FACT_LEN = 300;

export const MEMORY_CATEGORY_LABELS = {
  academics: 'Academics',
  hardware: 'Hardware & Tools',
  preferences: 'Preferences',
  goals: 'Goals & Projects',
  general: 'General',
};

export function normalizeMemoryCategory(cat) {
  const c = String(cat ?? '').trim().toLowerCase();
  if (MEMORY_CATEGORIES.includes(c)) return c;
  if (/exam|study|math|bio|phys|chem|school|igcse|course|topic|class/.test(c)) return 'academics';
  if (/hw|robot|esp|mcu|print|cad|3d|sensor|tool|servo|pcb/.test(c)) return 'hardware';
  if (/pref|style|tone|format|like|dislike|habit|workflow/.test(c)) return 'preferences';
  if (/goal|project|plan|target|deadline|build/.test(c)) return 'goals';
  return 'general';
}

function makeMemId() {
  return `mem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeFactText(fact) {
  const stripped = stripBase64ImagesForStorage(String(fact ?? ''))
    .replace(/\s+/g, ' ')
    .trim();
  if (!stripped) return '';
  return stripped.length > MAX_FACT_LEN ? `${stripped.slice(0, MAX_FACT_LEN - 1).trimEnd()}…` : stripped;
}

function tokenize(text) {
  return new Set(
    String(text ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3),
  );
}

function jaccardSimilarity(setA, setB) {
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersect = 0;
  setA.forEach((tok) => { if (setB.has(tok)) intersect += 1; });
  const union = setA.size + setB.size - intersect;
  return union > 0 ? intersect / union : 0;
}

export function normalizeMemoryItem(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const fact = normalizeFactText(src.fact);
  if (!fact) return null;
  const id = String(src.id || '').trim() || makeMemId();
  const category = normalizeMemoryCategory(src.category);
  const updatedAt = Number.isFinite(Number(src.updatedAt)) && Number(src.updatedAt) > 0
    ? Number(src.updatedAt)
    : Date.now();
  return { id, category, fact, updatedAt };
}

export function normalizeMemoryDoc(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rawItems = Array.isArray(src.items) ? src.items : [];
  const deduped = [];
  const seenIds = new Set();
  rawItems.forEach((entry) => {
    const item = normalizeMemoryItem(entry);
    if (!item || seenIds.has(item.id)) return;
    seenIds.add(item.id);
    deduped.push(item);
  });
  deduped.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  return {
    items: deduped.slice(0, MAX_MEMORY_ITEMS),
    autoLearnEnabled: src.autoLearnEnabled !== false,
  };
}

/**
 * Inserts or updates a memory fact, deduplicating exact and similar facts and
 * capping total stored items at MAX_MEMORY_ITEMS (50).
 */
export function upsertMemoryItem(items = [], { id = '', fact = '', category = 'general' } = {}, now = Date.now()) {
  const cleanFact = normalizeFactText(fact);
  if (!cleanFact) {
    return { ok: false, error: 'Memory fact cannot be empty.', items: [...items] };
  }
  const cleanCategory = normalizeMemoryCategory(category);
  const list = Array.isArray(items) ? items.map((x) => ({ ...x })) : [];
  const lowerFact = cleanFact.toLowerCase();
  const newTokens = tokenize(cleanFact);

  let matchIdx = -1;
  if (id) {
    matchIdx = list.findIndex((x) => x.id === id);
  }
  if (matchIdx === -1) {
    matchIdx = list.findIndex((x) => String(x.fact || '').trim().toLowerCase() === lowerFact);
  }
  if (matchIdx === -1 && newTokens.size >= 2) {
    let bestScore = 0;
    list.forEach((x, idx) => {
      const existingLower = String(x.fact || '').trim().toLowerCase();
      if (x.category === cleanCategory) {
        if (existingLower.includes(lowerFact) || lowerFact.includes(existingLower)) {
          if (bestScore < 0.9) {
            bestScore = 0.9;
            matchIdx = idx;
          }
          return;
        }
      }
      const sim = jaccardSimilarity(newTokens, tokenize(x.fact));
      if (sim >= 0.65 && sim > bestScore) {
        bestScore = sim;
        matchIdx = idx;
      }
    });
  }

  let action = 'added';
  let item;
  if (matchIdx >= 0) {
    action = 'updated';
    item = {
      id: list[matchIdx].id,
      category: cleanCategory,
      fact: cleanFact,
      updatedAt: now,
    };
    list[matchIdx] = item;
  } else {
    item = {
      id: String(id || '').trim() || makeMemId(),
      category: cleanCategory,
      fact: cleanFact,
      updatedAt: now,
    };
    list.push(item);
  }

  list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const capped = list.slice(0, MAX_MEMORY_ITEMS);
  return { ok: true, action, item, items: capped };
}

/**
 * Deletes a memory fact by exact id, exact normalized text, or substring/token match.
 */
export function removeMemoryItem(items = [], idOrQuery = '') {
  const list = Array.isArray(items) ? [...items] : [];
  const q = String(idOrQuery ?? '').trim();
  if (!q) {
    return { ok: false, error: 'Memory id or search query is required.', items: list };
  }
  const qLower = q.toLowerCase();

  let idx = list.findIndex((x) => x.id === q);
  if (idx === -1) {
    idx = list.findIndex((x) => String(x.fact || '').trim().toLowerCase() === qLower);
  }
  if (idx === -1) {
    idx = list.findIndex((x) => String(x.fact || '').toLowerCase().includes(qLower));
  }
  if (idx === -1) {
    const qTokens = tokenize(q);
    if (qTokens.size > 0) {
      let bestSim = 0;
      list.forEach((x, i) => {
        const sim = jaccardSimilarity(qTokens, tokenize(x.fact));
        if (sim >= 0.45 && sim > bestSim) {
          bestSim = sim;
          idx = i;
        }
      });
    }
  }

  if (idx === -1) {
    return { ok: false, error: `No memory matched "${q}".`, items: list };
  }

  const [removed] = list.splice(idx, 1);
  return { ok: true, removed, items: list };
}

/**
 * Formats persisted user memory facts for injection into Herta's system prompt.
 */
export function formatUserMemoryBlock(items = []) {
  const list = Array.isArray(items) ? items.filter((x) => x && x.fact) : [];
  if (list.length === 0) {
    return '<USER_MEMORY>\n(No durable user facts saved yet.)\n</USER_MEMORY>';
  }

  const lines = ['<USER_MEMORY>'];
  MEMORY_CATEGORIES.forEach((cat) => {
    const group = list.filter((x) => normalizeMemoryCategory(x.category) === cat);
    if (group.length === 0) return;
    lines.push(`[${MEMORY_CATEGORY_LABELS[cat]}]`);
    group.forEach((item) => {
      lines.push(`- (${item.id}) ${item.fact}`);
    });
  });
  lines.push('</USER_MEMORY>');
  return lines.join('\n');
}
