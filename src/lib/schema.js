/**
 * Schema adapter: the ONLY place that knows how legacy (v2) data maps to the
 * upgraded (v3) app state. Used on every Firestore read, every Firestore write,
 * and every JSON import/export so old documents and old backups stay valid.
 *
 * Rules:
 *  - Legacy fields are coerced exactly like legacy index.html did.
 *  - New fields are optional and default gracefully (absent => legacy doc).
 *  - Unknown fields are passed through untouched (forward compatibility).
 *  - Writers always emit every legacy field with the legacy type, so the
 *    legacy app can still read documents written by this app.
 */
import { COLOR_STYLES, TEMPLATES, RARITIES } from './constants.js';
import { stripBase64ImagesForStorage } from './imageAttach.js';
import { normalizeEquationConfig } from './safeMathParser.js';
import {
  normalizeTier,
  normalizeStringList,
  importAndDedupeSynapses,
  normalizePathway,
  toFirestoreSynapse,
  toFirestorePathway,
} from './synapseModel.js';

export const SCHEMA_VERSION = 3;
export const BACKUP_SCHEMA_ID = 'curio-terminal';

const LEGACY_CURIO_KEYS = [
  'title', 'sectorId', 'template', 'rarity', 'status', 'drillable', 'streak', 'pinned',
  'lore', 'examSpec', 'negativeTrap', 'tags', 'linkedIds', 'createdAt',
];
const EXT_CURIO_KEYS = [
  'modelRef', 'updatedAt', 'origin', 'schemaVersion', 'nextReviewAt', 'intervalDays', 'easeFactor',
  'equationConfig', 'tier', 'mandatoryKeywords', 'examinerTraps',
];
const KNOWN_CURIO_KEYS = new Set(['id', ...LEGACY_CURIO_KEYS, ...EXT_CURIO_KEYS]);
const MODEL_FORMATS = ['stl', 'glb', 'gltf'];

export function uid(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/** Legacy sanitizeId: strip to [A-Za-z0-9_-], fall back to a fresh id. */
export function sanitizeId(raw, prefix) {
  const clean = String(raw ?? '').replace(/[^a-zA-Z0-9_-]/g, '');
  return clean || uid(prefix);
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v, d = '') => (v === undefined || v === null ? d : String(v));
const strArr = (v) => (Array.isArray(v) ? v.map(String) : []);
const pickUnknown = (raw, known) => {
  const out = {};
  if (!isObj(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (!known.has(k) && v !== undefined && typeof v !== 'function') out[k] = v;
  }
  return out;
};
const stripUndefined = (obj) => {
  const out = {};
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) out[k] = v;
  return out;
};

/* ---------------------------------- Sectors --------------------------------- */
export function normalizeSector(raw, { strictId = false } = {}) {
  const s = isObj(raw) ? raw : {};
  const icon = Array.from(str(s.icon, '◈').trim() || '◈').slice(0, 2).join('');
  return {
    ...pickUnknown(s, new Set(['id', 'name', 'icon', 'color'])),
    id: strictId ? sanitizeId(s.id, 'sec') : str(s.id) || uid('sec'),
    name: str(s.name, 'Sector') || 'Sector',
    icon,
    color: COLOR_STYLES[s.color] ? s.color : 'sky',
  };
}

export function toFirestoreSector(s) {
  return {
    ...pickUnknown(s, new Set(['id', 'name', 'icon', 'color'])),
    name: str(s.name),
    icon: str(s.icon, '◈'),
    color: str(s.color, 'sky'),
  };
}

/* ---------------------------------- Curios ---------------------------------- */
export function normalizeModelRef(raw) {
  if (!isObj(raw) || !raw.id) return null;
  const format = String(raw.format || '').toLowerCase();
  return {
    id: String(raw.id),
    name: str(raw.name, 'model'),
    format: MODEL_FORMATS.includes(format) ? format : 'stl',
    sizeBytes: Number(raw.sizeBytes) || 0,
    storage: raw.storage === 'cloud' ? 'cloud' : 'local',
    addedAt: Number(raw.addedAt) || 0,
    ...(raw.meta && isObj(raw.meta) ? { meta: raw.meta } : {}),
  };
}

export function normalizeCurio(raw, { strictId = false } = {}) {
  const c = isObj(raw) ? raw : {};
  const rawNextReview = Number(c.nextReviewAt);
  const rawInterval = Number(c.intervalDays);
  const rawEase = Number(c.easeFactor);
  return {
    ...pickUnknown(c, KNOWN_CURIO_KEYS),
    id: strictId ? sanitizeId(c.id, 'curio') : str(c.id) || uid('curio'),
    title: str(c.title, 'Untitled Curio') || 'Untitled Curio',
    sectorId: str(c.sectorId, 'none') || 'none',
    template: TEMPLATES[c.template] ? c.template : 'study',
    rarity: RARITIES.includes(c.rarity) ? c.rarity : 'common',
    status: c.status === 'repaired' ? 'repaired' : 'corrupted',
    drillable: c.drillable !== false,
    streak: Number(c.streak) || 0,
    pinned: Boolean(c.pinned),
    lore: str(c.lore),
    examSpec: str(c.examSpec),
    negativeTrap: str(c.negativeTrap),
    tags: strArr(c.tags),
    linkedIds: strArr(c.linkedIds),
    createdAt: Number(c.createdAt) || Date.now(),
    // ---- v3 extensions (all optional) ----
    modelRef: normalizeModelRef(c.modelRef),
    updatedAt: Number(c.updatedAt) || 0,
    origin: c.origin === 'herta' ? 'herta' : 'manual',
    // ---- SM-2 Light spaced repetition extensions (all optional) ----
    nextReviewAt: Number.isFinite(rawNextReview) && rawNextReview > 0 ? rawNextReview : null,
    intervalDays: Number.isFinite(rawInterval) && rawInterval >= 0 ? Math.round(rawInterval * 100) / 100 : 0,
    easeFactor: Number.isFinite(rawEase) && rawEase >= 1.3 ? Math.round(rawEase * 100) / 100 : 2.5,
    // ---- Interactive Equation Sandbox extension (optional) ----
    equationConfig: normalizeEquationConfig(c.equationConfig),
    // ---- Bio-Network Synapse extensions (all optional, default-safe) ----
    tier: normalizeTier(c.tier),
    mandatoryKeywords: normalizeStringList(c.mandatoryKeywords),
    examinerTraps: normalizeStringList(c.examinerTraps, { splitOnComma: false }),
  };
}

/** Firestore body for a curio (doc id is the key, never stored in the body). */
export function toFirestoreCurio(c) {
  const body = {
    ...pickUnknown(c, KNOWN_CURIO_KEYS),
    // Legacy whitelist with legacy coercion — keeps the old app able to read it.
    title: str(c.title),
    sectorId: str(c.sectorId, 'none') || 'none',
    template: str(c.template, 'study'),
    rarity: str(c.rarity, 'common'),
    status: c.status === 'repaired' ? 'repaired' : 'corrupted',
    drillable: c.drillable !== false,
    streak: Number(c.streak) || 0,
    pinned: Boolean(c.pinned),
    lore: stripBase64ImagesForStorage(str(c.lore)),
    examSpec: stripBase64ImagesForStorage(str(c.examSpec)),
    negativeTrap: stripBase64ImagesForStorage(str(c.negativeTrap)),
    tags: strArr(c.tags),
    linkedIds: strArr(c.linkedIds),
    createdAt: Number(c.createdAt) || Date.now(),
    schemaVersion: SCHEMA_VERSION,
    updatedAt: Number(c.updatedAt) || Date.now(),
  };
  const ref = normalizeModelRef(c.modelRef);
  if (ref) body.modelRef = stripUndefined(ref);
  if (c.origin === 'herta') body.origin = 'herta';
  const eq = normalizeEquationConfig(c.equationConfig);
  if (eq) body.equationConfig = eq;
  const tier = normalizeTier(c.tier);
  if (tier === 1 || tier === 3) body.tier = tier;
  const kw = normalizeStringList(c.mandatoryKeywords).map(stripBase64ImagesForStorage);
  if (kw.length > 0) body.mandatoryKeywords = kw;
  const traps = normalizeStringList(c.examinerTraps, { splitOnComma: false }).map(stripBase64ImagesForStorage);
  if (traps.length > 0) body.examinerTraps = traps;
  const nextReviewAt = Number(c.nextReviewAt);
  const intervalDays = Number(c.intervalDays);
  const easeFactor = Number(c.easeFactor);
  const hasSm2State = (Number.isFinite(nextReviewAt) && nextReviewAt > 0)
    || (Number.isFinite(intervalDays) && intervalDays > 0)
    || (Number.isFinite(easeFactor) && easeFactor >= 1.3 && Math.round(easeFactor * 100) / 100 !== 2.5);
  if (hasSm2State) {
    if (Number.isFinite(nextReviewAt) && nextReviewAt > 0) body.nextReviewAt = nextReviewAt;
    if (Number.isFinite(intervalDays) && intervalDays >= 0) body.intervalDays = Math.round(intervalDays * 100) / 100;
    if (Number.isFinite(easeFactor) && easeFactor >= 1.3) body.easeFactor = Math.round(easeFactor * 100) / 100;
  }
  return stripUndefined(body);
}

/* ------------------------------ Queue / Countdowns -------------------------- */
export function normalizeQueueItem(raw, { strictId = false } = {}) {
  const q = isObj(raw) ? raw : {};
  return {
    ...pickUnknown(q, new Set(['id', 'text', 'createdAt'])),
    id: strictId ? sanitizeId(q.id, 'q') : str(q.id) || uid('q'),
    text: str(q.text),
    createdAt: Number(q.createdAt) || Date.now(),
  };
}
export const toFirestoreQueueItem = (q) => ({
  ...pickUnknown(q, new Set(['id', 'text', 'createdAt'])),
  text: stripBase64ImagesForStorage(str(q.text)),
  createdAt: Number(q.createdAt) || Date.now(),
});

export function normalizeCountdown(raw, { strictId = false } = {}) {
  const cd = isObj(raw) ? raw : {};
  return {
    ...pickUnknown(cd, new Set(['id', 'title', 'date'])),
    id: strictId ? sanitizeId(cd.id, 'cd') : str(cd.id) || uid('cd'),
    title: str(cd.title),
    date: str(cd.date),
  };
}
export const toFirestoreCountdown = (cd) => ({
  ...pickUnknown(cd, new Set(['id', 'title', 'date'])),
  title: str(cd.title),
  date: str(cd.date),
});

/* ---------------------------------- Profile --------------------------------- */
export const DEFAULT_PROFILE = Object.freeze({ xp: 0, soundEnabled: false, scratchpad: '' });

export function normalizeProfile(raw) {
  const p = isObj(raw) ? raw : {};
  return { xp: Number(p.xp) || 0, soundEnabled: Boolean(p.soundEnabled), scratchpad: str(p.scratchpad) };
}
export const toFirestoreProfile = (p) => {
  const n = normalizeProfile(p);
  return { ...n, scratchpad: stripBase64ImagesForStorage(n.scratchpad) };
};

/* ------------------------------ Sorting helpers ----------------------------- */
export const byCreatedDesc = (a, b) => (b.createdAt || 0) - (a.createdAt || 0);

/* ---------------------------------- Backups --------------------------------- */
/**
 * Accepts every known backup shape:
 *  - legacy v2 export   { version: 2, exportedAt, data: {...} }
 *  - legacy raw root    { sectors, curios, queue, countdowns, profile }
 *  - v3 export          { version: 3, schema: 'curio-terminal', exportedAt, data: {...} }
 */
export function detectBackupFormat(parsed) {
  if (!isObj(parsed)) throw new Error('Backup must be a JSON object.');
  const wrapped = isObj(parsed.data);
  const root = wrapped ? parsed.data : parsed;
  const looksLikeVault = ['sectors', 'curios', 'queue', 'countdowns', 'profile'].some((k) => k in root);
  if (!looksLikeVault) throw new Error('No Curio Terminal data found in this JSON.');
  const version = Number(parsed.version) || (wrapped ? 2 : 1);
  const format = !wrapped ? 'legacy-raw' : version >= 3 ? 'v3' : 'legacy-v2';
  return { format, version, root };
}

export function normalizeBackup(parsed) {
  const { format, version, root } = detectBackupFormat(parsed);
  const arr = (v) => (Array.isArray(v) ? v : []);
  const rawSynapses = Array.isArray(root.synapses)
    ? root.synapses
    : Array.isArray(root.edges)
      ? root.edges
      : null;
  const rawPathways = Array.isArray(root.pathways) ? root.pathways : null;
  return {
    format,
    version,
    sectors: arr(root.sectors).map((s) => normalizeSector(s, { strictId: true })),
    curios: arr(root.curios).map((c) => normalizeCurio(c, { strictId: true })).sort(byCreatedDesc),
    queue: arr(root.queue).map((q) => normalizeQueueItem(q, { strictId: true })),
    countdowns: arr(root.countdowns).map((cd) => normalizeCountdown(cd, { strictId: true })),
    profile: root.profile ? normalizeProfile(root.profile) : null,
    synapses: rawSynapses ? importAndDedupeSynapses([], rawSynapses, { strictId: true }).merged : null,
    pathways: rawPathways ? rawPathways.map((p) => normalizePathway(p, { strictId: true })).filter(Boolean) : null,
  };
}

/** v3 export. `data` stays where legacy expects it, so legacy can import it too. */
export function buildBackup(state) {
  const data = {
    sectors: state.sectors.map((s) => ({ id: s.id, ...toFirestoreSector(s) })),
    curios: state.curios.map((c) => ({ id: c.id, ...toFirestoreCurio(c) })),
    queue: state.queue.map((q) => ({ id: q.id, ...toFirestoreQueueItem(q) })),
    countdowns: state.countdowns.map((cd) => ({ id: cd.id, ...toFirestoreCountdown(cd) })),
    profile: normalizeProfile(state.profile),
  };
  if (Array.isArray(state.synapses) && state.synapses.length > 0) {
    data.synapses = state.synapses.map((syn) => ({ id: syn.id, ...toFirestoreSynapse(syn) }));
  }
  if (Array.isArray(state.pathways) && state.pathways.length > 0) {
    data.pathways = state.pathways.map((pw) => ({ id: pw.id, ...toFirestorePathway(pw) }));
  }
  return {
    version: SCHEMA_VERSION,
    schema: BACKUP_SCHEMA_ID,
    exportedAt: new Date().toISOString(),
    data,
  };
}
