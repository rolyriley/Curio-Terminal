// [[Wiki-Link]] helpers ported from legacy (parseWikiLinks / getAllWikiLinksForCurio / findCurioByTitle).

const WIKI_RE = /\[\[([^[\]]+)\]\]/g;

export function parseWikiLinks(text) {
  const titles = [];
  const re = new RegExp(WIKI_RE.source, 'g');
  let m;
  while ((m = re.exec(String(text || ''))) !== null) {
    const clean = m[1].trim();
    if (clean && !titles.includes(clean)) titles.push(clean);
  }
  return titles;
}

export const getAllWikiLinksForCurio = (c) =>
  parseWikiLinks(`${c.lore || ''}\n${c.examSpec || ''}\n${c.negativeTrap || ''}`);

export function findCurioByTitle(curios, title) {
  const target = String(title || '').trim().toLowerCase();
  return curios.find((c) => c.title.trim().toLowerCase() === target) || null;
}

/** Split text into plain / wiki segments for React rendering. */
export function splitWikiSegments(text) {
  const out = [];
  const src = String(text || '');
  const re = new RegExp(WIKI_RE.source, 'g');
  let last = 0;
  let m;
  while ((m = re.exec(src)) !== null) {
    if (m.index > last) out.push({ type: 'text', value: src.slice(last, m.index) });
    out.push({ type: 'wiki', value: m[1].trim() });
    last = m.index + m[0].length;
  }
  if (last < src.length) out.push({ type: 'text', value: src.slice(last) });
  return out;
}

/** Outgoing (explicit + wiki) and backlinks for a curio — same semantics as legacy inspect modal. */
export function computeLinks(curios, c) {
  const outMap = new Map();
  (c.linkedIds || []).forEach((lid) => {
    const x = curios.find((y) => y.id === lid);
    if (x) outMap.set(x.id, x);
  });
  getAllWikiLinksForCurio(c).forEach((t) => {
    const x = findCurioByTitle(curios, t);
    if (x && x.id !== c.id) outMap.set(x.id, x);
  });
  const lowerTitle = c.title.trim().toLowerCase();
  const backlinks = curios.filter((o) => {
    if (o.id === c.id) return false;
    const explicit = (o.linkedIds || []).includes(c.id);
    const wiki = getAllWikiLinksForCurio(o).some((t) => t.toLowerCase() === lowerTitle);
    return explicit || wiki;
  });
  return { outgoing: Array.from(outMap.values()), backlinks };
}
