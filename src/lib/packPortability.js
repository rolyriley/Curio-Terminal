/**
 * Sanitized Subject Pack (.curio-pack.json) exporter & git-style diff importer.
 * Pure module (zero DOM/store imports so it runs directly in Node tests).
 */
import { normalizeCurio, normalizeSector, uid } from './schema.js';
import { stripBase64ImagesForStorage } from './imageAttach.js';

export const PACK_SCHEMA_ID = 'curio-pack';
export const PACK_SCHEMA_VERSION = 1;

const SECRET_FIELD_RE = /(api[_-]?key|password|token|secret|uid|email|memory|chat)/i;

function sanitizeTags(tags) {
  return [...new Set((Array.isArray(tags) ? tags : []).map((t) => String(t).trim().replace(/^#/, '').toLowerCase()).filter(Boolean))];
}

function stripAnySecrets(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SECRET_FIELD_RE.test(k)) continue;
    if (typeof v === 'string') out[k] = stripBase64ImagesForStorage(v);
    else if (Array.isArray(v)) out[k] = v.map((it) => (typeof it === 'string' ? stripBase64ImagesForStorage(it) : it));
    else if (v && typeof v === 'object') out[k] = stripAnySecrets(v);
    else out[k] = v;
  }
  return out;
}

export function buildSubjectPack({
  curios = [],
  sectors = [],
  sectorId = 'All',
  tag = '',
  cleanTemplate = true,
  title = '',
} = {}) {
  const cleanTag = String(tag || '').trim().replace(/^#/, '').toLowerCase();
  const filteredCurios = (Array.isArray(curios) ? curios : []).filter((c) => {
    if (!c) return false;
    if (sectorId && sectorId !== 'All' && c.sectorId !== sectorId) return false;
    if (cleanTag && !(c.tags || []).some((t) => String(t).toLowerCase() === cleanTag)) return false;
    return true;
  });

  const usedSectorIds = new Set(filteredCurios.map((c) => c.sectorId).filter((id) => id && id !== 'none'));
  const includedSectors = (Array.isArray(sectors) ? sectors : [])
    .filter((s) => s && usedSectorIds.has(s.id))
    .map((s) => ({
      id: s.id,
      name: stripBase64ImagesForStorage(String(s.name || 'Sector')),
      icon: String(s.icon || '◈').slice(0, 2),
      color: String(s.color || 'sky'),
    }));

  const includedIds = new Set(filteredCurios.map((c) => c.id));
  const sanitizedCurios = filteredCurios.map((c) => {
    const base = {
      id: c.id,
      title: stripBase64ImagesForStorage(String(c.title || 'Untitled Curio')),
      sectorId: c.sectorId || 'none',
      template: c.template || 'study',
      rarity: c.rarity || 'common',
      drillable: c.drillable !== false,
      lore: stripBase64ImagesForStorage(String(c.lore || '')),
      examSpec: stripBase64ImagesForStorage(String(c.examSpec || '')),
      negativeTrap: stripBase64ImagesForStorage(String(c.negativeTrap || '')),
      tags: sanitizeTags(c.tags),
      linkedIds: (Array.isArray(c.linkedIds) ? c.linkedIds : []).filter((lid) => includedIds.has(lid)),
      ...(c.equationConfig ? { equationConfig: stripAnySecrets(c.equationConfig) } : {}),
      createdAt: Number(c.createdAt) || Date.now(),
      updatedAt: Number(c.updatedAt) || Number(c.createdAt) || Date.now(),
    };
    if (cleanTemplate) {
      return {
        ...base,
        status: 'corrupted',
        streak: 0,
        pinned: false,
        nextReviewAt: null,
        intervalDays: 0,
        easeFactor: 2.5,
      };
    }
    return {
      ...base,
      status: c.status === 'repaired' ? 'repaired' : 'corrupted',
      streak: Number(c.streak) || 0,
      pinned: Boolean(c.pinned),
      nextReviewAt: Number.isFinite(Number(c.nextReviewAt)) && Number(c.nextReviewAt) > 0 ? Number(c.nextReviewAt) : null,
      intervalDays: Number.isFinite(Number(c.intervalDays)) ? Number(c.intervalDays) : 0,
      easeFactor: Number.isFinite(Number(c.easeFactor)) && Number(c.easeFactor) >= 1.3 ? Number(c.easeFactor) : 2.5,
    };
  });

  const sectorName = sectorId && sectorId !== 'All'
    ? (sectors.find((s) => s.id === sectorId)?.name || sectorId)
    : 'All Subjects';

  return {
    schema: PACK_SCHEMA_ID,
    version: PACK_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    meta: {
      title: String(title || `${sectorName}${cleanTag ? ` #${cleanTag}` : ''} Pack`).trim(),
      sectorFilter: sectorId || 'All',
      tagFilter: cleanTag,
      cleanTemplate: Boolean(cleanTemplate),
      count: sanitizedCurios.length,
    },
    sectors: includedSectors,
    curios: sanitizedCurios,
  };
}

export function parseSubjectPack(input) {
  const parsed = typeof input === 'string' ? JSON.parse(input) : input;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Subject pack must be a JSON object.');
  }
  const root = parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
  if (!Array.isArray(root.curios)) {
    throw new Error('No "curios" array found in this pack.');
  }
  const sectors = Array.isArray(root.sectors)
    ? root.sectors.map((s) => normalizeSector(s, { strictId: true }))
    : [];
  const curios = root.curios.map((c) => normalizeCurio(c, { strictId: true }));
  return {
    schema: parsed.schema || PACK_SCHEMA_ID,
    version: Number(parsed.version) || PACK_SCHEMA_VERSION,
    meta: parsed.meta && typeof parsed.meta === 'object' ? parsed.meta : { title: 'Imported Pack', count: curios.length },
    sectors,
    curios,
  };
}

const CONTENT_KEYS = ['title', 'lore', 'examSpec', 'negativeTrap', 'template', 'rarity', 'drillable'];

function getChangedFields(incoming, local) {
  const changed = [];
  for (const k of CONTENT_KEYS) {
    if (String(incoming?.[k] ?? '') !== String(local?.[k] ?? '')) changed.push(k);
  }
  const inTags = [...sanitizeTags(incoming?.tags)].sort().join(',');
  const loTags = [...sanitizeTags(local?.tags)].sort().join(',');
  if (inTags !== loTags) changed.push('tags');

  const inEq = JSON.stringify(incoming?.equationConfig || null);
  const loEq = JSON.stringify(local?.equationConfig || null);
  if (inEq !== loEq) changed.push('equationConfig');
  return changed;
}

export function diffIncomingPack(incomingPack, localCurios = []) {
  const incomingList = Array.isArray(incomingPack?.curios) ? incomingPack.curios : [];
  const byId = new Map();
  const byTitle = new Map();
  for (const c of Array.isArray(localCurios) ? localCurios : []) {
    if (!c) continue;
    byId.set(c.id, c);
    byTitle.set(String(c.title || '').trim().toLowerCase(), c);
  }

  const items = [];
  let newCount = 0;
  let updatedCount = 0;
  let conflictCount = 0;
  let identicalCount = 0;

  incomingList.forEach((incRaw, index) => {
    const incoming = normalizeCurio(incRaw);
    const local = byId.get(incoming.id) || byTitle.get(String(incoming.title || '').trim().toLowerCase()) || null;

    if (!local) {
      newCount += 1;
      items.push({
        key: `${incoming.id}:${index}`,
        kind: 'new',
        incoming,
        local: null,
        changedFields: [],
        defaultAction: 'import_new',
      });
      return;
    }

    const changedFields = getChangedFields(incoming, local);
    if (changedFields.length === 0) {
      identicalCount += 1;
      items.push({
        key: `${incoming.id}:${index}`,
        kind: 'identical',
        incoming,
        local,
        changedFields: [],
        defaultAction: 'keep_mine',
      });
      return;
    }

    const incTs = Number(incoming.updatedAt) || 0;
    const locTs = Number(local.updatedAt) || 0;
    const localLooksStub = !String(local.examSpec || '').trim() || !String(local.lore || '').trim();
    const isUpdated = (incTs > locTs && locTs > 0) || localLooksStub;

    if (isUpdated) {
      updatedCount += 1;
      items.push({
        key: `${incoming.id}:${index}`,
        kind: 'updated',
        incoming,
        local,
        changedFields,
        defaultAction: 'merge_preserve_sm2',
      });
    } else {
      conflictCount += 1;
      items.push({
        key: `${incoming.id}:${index}`,
        kind: 'conflict',
        incoming,
        local,
        changedFields,
        defaultAction: 'keep_mine',
      });
    }
  });

  return {
    items,
    summary: { newCount, updatedCount, conflictCount, identicalCount },
  };
}

export function applyPackImportResolutions({
  diffItems = [],
  resolutions = {},
  localCurios = [],
  localSectors = [],
  incomingSectors = [],
} = {}) {
  const nextSectors = [...localSectors];
  const sectorMapByName = new Map(nextSectors.map((s) => [s.name.toLowerCase(), s.id]));
  const incomingSectorById = new Map((Array.isArray(incomingSectors) ? incomingSectors : []).map((s) => [s.id, s]));
  const addedSectors = [];

  const resolveSectorId = (incSectorId) => {
    if (!incSectorId || incSectorId === 'none') return 'none';
    if (nextSectors.some((s) => s.id === incSectorId)) return incSectorId;
    const incSec = incomingSectorById.get(incSectorId);
    if (!incSec) return 'none';
    const byName = sectorMapByName.get(String(incSec.name || '').toLowerCase());
    if (byName) return byName;
    const created = normalizeSector({
      id: nextSectors.some((s) => s.id === incSec.id) ? uid('sec') : incSec.id,
      name: incSec.name,
      icon: incSec.icon || '◈',
      color: incSec.color || 'sky',
    });
    nextSectors.push(created);
    sectorMapByName.set(created.name.toLowerCase(), created.id);
    addedSectors.push(created);
    return created.id;
  };

  const curioById = new Map((Array.isArray(localCurios) ? localCurios : []).map((c) => [c.id, c]));
  const changedCurios = [];
  const stats = { importedNew: 0, takenIncoming: 0, mergedPreservingSm2: 0, keptMine: 0 };
  const now = Date.now();

  for (const item of diffItems) {
    const action = resolutions[item.key] || item.defaultAction;
    if (action === 'keep_mine') {
      stats.keptMine += 1;
      continue;
    }

    if (action === 'import_new' || !item.local) {
      const targetSectorId = resolveSectorId(item.incoming.sectorId);
      const id = curioById.has(item.incoming.id) ? uid('curio') : item.incoming.id;
      const created = normalizeCurio({
        ...item.incoming,
        id,
        sectorId: targetSectorId,
        createdAt: item.incoming.createdAt || now,
        updatedAt: now,
      });
      curioById.set(created.id, created);
      changedCurios.push(created);
      stats.importedNew += 1;
      continue;
    }

    if (action === 'take_incoming') {
      const targetSectorId = resolveSectorId(item.incoming.sectorId);
      const replaced = normalizeCurio({
        ...item.incoming,
        id: item.local.id,
        sectorId: targetSectorId !== 'none' ? targetSectorId : item.local.sectorId,
        updatedAt: now,
      });
      curioById.set(replaced.id, replaced);
      changedCurios.push(replaced);
      stats.takenIncoming += 1;
      continue;
    }

    if (action === 'merge_preserve_sm2') {
      const targetSectorId = resolveSectorId(item.incoming.sectorId);
      const merged = normalizeCurio({
        ...item.local,
        title: item.incoming.title || item.local.title,
        sectorId: targetSectorId !== 'none' ? targetSectorId : item.local.sectorId,
        template: item.incoming.template || item.local.template,
        rarity: item.incoming.rarity || item.local.rarity,
        drillable: item.incoming.drillable !== false,
        lore: item.incoming.lore || item.local.lore,
        examSpec: item.incoming.examSpec || item.local.examSpec,
        negativeTrap: item.incoming.negativeTrap !== undefined ? item.incoming.negativeTrap : item.local.negativeTrap,
        tags: sanitizeTags([...(item.local.tags || []), ...(item.incoming.tags || [])]),
        linkedIds: [...new Set([...(item.local.linkedIds || []), ...(item.incoming.linkedIds || [])])],
        equationConfig: item.incoming.equationConfig || item.local.equationConfig || null,
        // Strictly preserve personal SM-2 & pin state:
        status: item.local.status,
        streak: item.local.streak,
        pinned: item.local.pinned,
        nextReviewAt: item.local.nextReviewAt,
        intervalDays: item.local.intervalDays,
        easeFactor: item.local.easeFactor,
        id: item.local.id,
        updatedAt: now,
      });
      curioById.set(merged.id, merged);
      changedCurios.push(merged);
      stats.mergedPreservingSm2 += 1;
    }
  }

  return {
    nextSectors,
    nextCurios: Array.from(curioById.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
    changedCurios,
    addedSectors,
    stats,
  };
}
