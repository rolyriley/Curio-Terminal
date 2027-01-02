/**
 * Pure multi-subject Synapse, Pathway, Tier, Keyword/Trap, and Multi-Field Search helpers.
 * Zero external dependencies so every normalizer, deduplicator, filter, and search ranker
 * is directly unit-testable in Node with no circular imports against schema.js.
 */

const BASE64_DATA_URI_RE = /data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=\s]{64,}/g;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v, d = '') => (v === undefined || v === null ? d : String(v));

function sanitizeLocalId(raw, prefix = 'syn') {
  const clean = String(raw ?? '').replace(/[^a-zA-Z0-9_-]/g, '');
  return clean || `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function stripBase64Local(text) {
  return str(text).replace(BASE64_DATA_URI_RE, '[image omitted]');
}

export const CURIO_TIER_META = Object.freeze({
  1: Object.freeze({ tier: 1, label: 'Anchor', short: 'T1', full: 'Chapter Anchor' }),
  2: Object.freeze({ tier: 2, label: 'Core', short: 'T2', full: 'Core Subtopic' }),
  3: Object.freeze({ tier: 3, label: 'Mechanism', short: 'T3', full: 'Granular Mechanism' }),
});

export function normalizeTier(raw) {
  const num = Number(raw);
  if (num === 1 || num === 3) return num;
  if (num === 2) return 2;
  const text = String(raw ?? '').trim().toLowerCase();
  if (text === 'anchor' || text === 't1' || text === 'chapter anchor') return 1;
  if (text === 'mechanism' || text === 't3' || text === 'granular mechanism') return 3;
  return 2;
}

/**
 * Normalizes either an array of strings or a newline/comma-separated string
 * into a deduplicated trimmed string array.
 */
export function normalizeStringList(raw, { maxItems = 30, maxLen = 160, splitOnComma = true } = {}) {
  let parts = [];
  if (Array.isArray(raw)) {
    parts = raw.map((x) => str(x));
  } else if (typeof raw === 'string' && raw.trim()) {
    parts = splitOnComma ? raw.split(/[\n,;]+/) : raw.split(/\n+/);
  }
  const seen = new Set();
  const out = [];
  for (const item of parts) {
    const clean = stripBase64Local(item).trim().slice(0, maxLen);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function normalizeSynapseType(raw) {
  const t = String(raw ?? '').trim().toLowerCase();
  if (t === 'synapse' || t === 'cross' || t === 'cross-syllabus' || t === 'cross_syllabus') {
    return 'synapse';
  }
  return 'intra';
}

export function getSynapsePairKey(a, b) {
  return [String(a || ''), String(b || '')].sort().join('--');
}

export function normalizeSynapse(raw, { strictId = false } = {}) {
  if (!isObj(raw)) return null;
  const rawSource = str(raw.source ?? raw.from).trim();
  const rawTarget = str(raw.target ?? raw.to).trim();
  const source = strictId ? rawSource.replace(/[^a-zA-Z0-9_-]/g, '') : rawSource;
  const target = strictId ? rawTarget.replace(/[^a-zA-Z0-9_-]/g, '') : rawTarget;
  if (!source || !target || source === target) return null;

  const fallbackId = `syn_${sanitizeLocalId(source, 'a')}__${sanitizeLocalId(target, 'b')}`;
  const rawId = str(raw.id).trim();
  const id = rawId ? (strictId ? sanitizeLocalId(rawId, 'syn') : rawId) : fallbackId;
  const now = Date.now();
  const label = stripBase64Local(raw.label ?? raw.relation ?? '').trim().slice(0, 100);
  const mechanism = stripBase64Local(raw.mechanism ?? raw.explanation ?? raw.description ?? raw.desc ?? '').trim().slice(0, 1200);

  return {
    id,
    source,
    target,
    type: normalizeSynapseType(raw.type),
    label,
    mechanism,
    createdAt: Number(raw.createdAt) || now,
    updatedAt: Number(raw.updatedAt) || Number(raw.createdAt) || now,
  };
}

export function toFirestoreSynapse(item) {
  const n = normalizeSynapse(item);
  if (!n) return {};
  return {
    source: n.source,
    target: n.target,
    type: n.type,
    label: stripBase64Local(n.label),
    mechanism: stripBase64Local(n.mechanism),
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
  };
}

/**
 * Normalizes and merges incoming synapses into an existing list without creating duplicate
 * edges between the same pair of Curios. Upgrades 'intra' -> 'synapse' and fills/enriches
 * label & mechanism when incoming provides non-empty text.
 */
export function importAndDedupeSynapses(existing = [], incoming = [], { strictId = false } = {}) {
  const merged = [];
  const byPair = new Map();
  let addedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  for (const raw of Array.isArray(existing) ? existing : []) {
    const n = normalizeSynapse(raw, { strictId });
    if (!n) continue;
    const key = getSynapsePairKey(n.source, n.target);
    if (byPair.has(key)) continue;
    byPair.set(key, merged.length);
    merged.push(n);
  }

  for (const raw of Array.isArray(incoming) ? incoming : []) {
    const n = normalizeSynapse(raw, { strictId });
    if (!n) {
      skippedCount += 1;
      continue;
    }
    const key = getSynapsePairKey(n.source, n.target);
    if (!byPair.has(key)) {
      byPair.set(key, merged.length);
      merged.push(n);
      addedCount += 1;
      continue;
    }

    const idx = byPair.get(key);
    const cur = merged[idx];
    const nextType = cur.type === 'synapse' || n.type === 'synapse' ? 'synapse' : 'intra';
    const nextLabel = n.label && (!cur.label || n.label.length > cur.label.length) ? n.label : cur.label;
    const nextMechanism = n.mechanism && (!cur.mechanism || n.mechanism.length > cur.mechanism.length)
      ? n.mechanism
      : cur.mechanism;
    const changed = nextType !== cur.type || nextLabel !== cur.label || nextMechanism !== cur.mechanism;

    if (changed) {
      merged[idx] = {
        ...cur,
        type: nextType,
        label: nextLabel,
        mechanism: nextMechanism,
        updatedAt: Math.max(cur.updatedAt || 0, n.updatedAt || 0, Date.now()),
      };
      updatedCount += 1;
    } else {
      skippedCount += 1;
    }
  }

  return { merged, addedCount, updatedCount, skippedCount };
}

export function normalizePathway(raw, { strictId = false } = {}) {
  if (!isObj(raw)) return null;
  const name = stripBase64Local(raw.name ?? raw.title ?? '').trim().slice(0, 80);
  if (!name) return null;
  const rawId = str(raw.id).trim();
  const id = rawId ? (strictId ? sanitizeLocalId(rawId, 'pw') : rawId) : sanitizeLocalId('', 'pw');
  const nodeIds = normalizeStringList(raw.nodeIds, { maxItems: 200, maxLen: 100 });
  const edgeIds = normalizeStringList(raw.edgeIds, { maxItems: 400, maxLen: 120 });
  const now = Date.now();
  return {
    id,
    name,
    subject: stripBase64Local(raw.subject ?? '').trim().slice(0, 48),
    nodeIds,
    edgeIds,
    createdAt: Number(raw.createdAt) || now,
    updatedAt: Number(raw.updatedAt) || Number(raw.createdAt) || now,
  };
}

export function toFirestorePathway(item) {
  const n = normalizePathway(item);
  if (!n) return {};
  return {
    name: n.name,
    subject: n.subject,
    nodeIds: n.nodeIds,
    edgeIds: n.edgeIds,
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
  };
}

const endpointId = (ep) => (typeof ep === 'object' && ep !== null ? ep.id : ep);

/**
 * Applies saved Pathway isolation and connection-type filtering ('all' | 'synapse' | 'intra').
 */
export function filterGraphByPathway({
  nodes = [],
  links = [],
  pathway = null,
  connectionFilter = 'all',
} = {}) {
  let outNodes = Array.isArray(nodes) ? [...nodes] : [];
  let outLinks = Array.isArray(links) ? [...links] : [];

  if (pathway && isObj(pathway)) {
    const allowedNodeIds = new Set(Array.isArray(pathway.nodeIds) ? pathway.nodeIds : []);
    const allowedEdgeIds = new Set(Array.isArray(pathway.edgeIds) ? pathway.edgeIds : []);

    if (allowedEdgeIds.size > 0) {
      for (const l of outLinks) {
        if (allowedEdgeIds.has(l.id) || (l.synapseId && allowedEdgeIds.has(l.synapseId))) {
          allowedNodeIds.add(endpointId(l.source));
          allowedNodeIds.add(endpointId(l.target));
        }
      }
    }

    outNodes = outNodes.filter((n) => allowedNodeIds.has(n.id) || (n.curioId && allowedNodeIds.has(n.curioId) && n.type === 'curio'));
    const presentIds = new Set(outNodes.map((n) => n.id));
    outLinks = outLinks.filter((l) => {
      const s = endpointId(l.source);
      const t = endpointId(l.target);
      if (!presentIds.has(s) || !presentIds.has(t)) return false;
      if (allowedEdgeIds.size === 0) return true;
      return allowedEdgeIds.has(l.id) || (l.synapseId && allowedEdgeIds.has(l.synapseId)) || (presentIds.has(s) && presentIds.has(t));
    });
  }

  if (connectionFilter === 'synapse') {
    outLinks = outLinks.filter((l) => l.edgeType === 'synapse');
  } else if (connectionFilter === 'intra') {
    outLinks = outLinks.filter((l) => l.edgeType !== 'synapse');
  }

  return { nodes: outNodes, links: outLinks };
}

/**
 * Multi-field weighted search across title, mandatoryKeywords, examinerTraps, negativeTrap,
 * tags, lore, examSpec, and sector name. Returns top `limit` ranked hits.
 */
export function searchGraphCurios(query, curios = [], sectors = [], { limit = 10 } = {}) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];

  const sectorMap = new Map((Array.isArray(sectors) ? sectors : []).map((s) => [s.id, s]));
  const hits = [];

  for (const c of Array.isArray(curios) ? curios : []) {
    if (!c || !c.id) continue;
    const sec = sectorMap.get(c.sectorId) || { name: 'Unassigned', color: 'sky', icon: '◈' };
    const title = str(c.title);
    const titleLow = title.toLowerCase();
    const keywords = Array.isArray(c.mandatoryKeywords) ? c.mandatoryKeywords : [];
    const traps = [
      ...(Array.isArray(c.examinerTraps) ? c.examinerTraps : []),
      ...(c.negativeTrap ? [str(c.negativeTrap)] : []),
    ];
    const tags = Array.isArray(c.tags) ? c.tags : [];
    const lore = str(c.lore);
    const spec = str(c.examSpec);
    const secName = str(sec.name, 'Unassigned');

    let score = 0;
    let matchedField = '';
    let matchedSnippet = '';

    if (titleLow.startsWith(q)) {
      score = 100;
      matchedField = 'title';
      matchedSnippet = title;
    } else if (titleLow.includes(q)) {
      score = 70;
      matchedField = 'title';
      matchedSnippet = title;
    }

    const kwMatch = keywords.find((k) => str(k).toLowerCase().includes(q));
    if (kwMatch && score < 60) {
      score = 60;
      matchedField = 'keyword';
      matchedSnippet = kwMatch;
    } else if (kwMatch) {
      score += 12;
    }

    const trapMatch = traps.find((t) => str(t).toLowerCase().includes(q));
    if (trapMatch && score < 50) {
      score = 50;
      matchedField = 'trap';
      matchedSnippet = trapMatch;
    } else if (trapMatch) {
      score += 8;
    }

    const tagMatch = tags.find((t) => str(t).toLowerCase().includes(q));
    if (tagMatch && score < 45) {
      score = 45;
      matchedField = 'tag';
      matchedSnippet = `#${tagMatch}`;
    } else if (tagMatch) {
      score += 6;
    }

    if (spec.toLowerCase().includes(q) && score < 32) {
      score = 32;
      matchedField = 'spec';
      matchedSnippet = spec.slice(0, 80);
    } else if (lore.toLowerCase().includes(q) && score < 30) {
      score = 30;
      matchedField = 'summary';
      matchedSnippet = lore.slice(0, 80);
    }

    if (secName.toLowerCase().includes(q) && score < 20) {
      score = 20;
      matchedField = 'sector';
      matchedSnippet = secName;
    }

    if (score > 0) {
      hits.push({
        id: c.id,
        title,
        tier: normalizeTier(c.tier),
        status: c.status === 'repaired' ? 'repaired' : 'corrupted',
        drillable: c.drillable !== false,
        sectorName: secName,
        sectorColor: sec.color || 'sky',
        sectorIcon: sec.icon || '◈',
        tags,
        matchedField,
        matchedSnippet: matchedSnippet.slice(0, 90),
        score,
      });
    }
  }

  hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  return hits.slice(0, Math.max(1, limit));
}
