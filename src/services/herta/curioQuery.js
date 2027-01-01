/**
 * Pure Curio lookup, filtering, and serialization helpers for Herta-OS tools.
 * Kept free of store/Firebase/DOM imports so it can run directly in Node tests.
 */
import { computeLinks, getAllWikiLinksForCurio, findCurioByTitle } from '../../lib/wikilinks.js';

function clipText(value, maxChars) {
  const str = String(value ?? '');
  if (!maxChars || str.length <= maxChars) return str;
  const remaining = str.length - maxChars;
  return `${str.slice(0, maxChars)}\n...[truncated ${remaining} chars]`;
}

function toIsoOrNull(ts) {
  return typeof ts === 'number' && Number.isFinite(ts) && ts > 0
    ? new Date(ts).toISOString()
    : null;
}

function normalizeStatus(curio) {
  if (curio.drillable === false) return 'archive';
  return curio.status === 'repaired' ? 'repaired' : 'corrupted';
}

function resolveSector(curio, sectors) {
  const hit = sectors.find((s) => s.id === curio.sectorId);
  return hit
    ? { id: hit.id, name: hit.name }
    : { id: curio.sectorId || 'none', name: 'Unassigned' };
}

function matchesText(haystack, query) {
  const hay = haystack.toLowerCase();
  const q = query.toLowerCase();
  if (hay.includes(q)) return true;
  const tokens = q.split(/\s+/).filter(Boolean);
  return tokens.length > 0 && tokens.every((tok) => hay.includes(tok));
}

function buildSearchHaystack(curio, sectors) {
  const sec = resolveSector(curio, sectors);
  return [
    curio.id,
    curio.title,
    curio.lore,
    curio.examSpec,
    curio.negativeTrap,
    ...(Array.isArray(curio.tags) ? curio.tags : []),
    sec.name,
    curio.modelRef?.name || '',
  ].filter(Boolean).join(' ');
}

/**
 * Determine which Curio is actively open in the UI right now.
 * Guards editing/repair IDs by centerTab so stale selections never leak.
 */
export function getActiveUiCurio(vaultState) {
  if (!vaultState) return null;
  if (vaultState.inspectCurioId) {
    return { id: vaultState.inspectCurioId, mode: 'inspecting' };
  }
  if (vaultState.centerTab === 'forge' && vaultState.editingCurioId) {
    return { id: vaultState.editingCurioId, mode: 'editing' };
  }
  if (vaultState.centerTab === 'repair' && vaultState.repairCurioId) {
    return { id: vaultState.repairCurioId, mode: 'drilling' };
  }
  return null;
}

export function formatCurioRecord(curio, { sectors = [], curios = [], maxFieldChars = 12000 } = {}) {
  const { outgoing, backlinks } = computeLinks(curios, curio);
  const selfLower = String(curio.title || '').trim().toLowerCase();
  const unresolvedWikiLinks = getAllWikiLinksForCurio(curio).filter(
    (title) => title.toLowerCase() !== selfLower && !findCurioByTitle(curios, title),
  );
  const m = curio.modelRef;
  const modelRef = m && m.id
    ? {
      id: m.id,
      name: m.name,
      format: m.format,
      sizeBytes: m.sizeBytes,
      storage: m.storage,
      meta: m.meta || null,
    }
    : null;

  return {
    id: curio.id,
    title: curio.title,
    sector: resolveSector(curio, sectors),
    template: curio.template || 'study',
    rarity: curio.rarity || 'common',
    status: normalizeStatus(curio),
    drillable: curio.drillable !== false,
    streak: Number(curio.streak) || 0,
    pinned: Boolean(curio.pinned),
    origin: curio.origin === 'herta' ? 'herta' : 'manual',
    lore: clipText(curio.lore, maxFieldChars),
    examSpec: clipText(curio.examSpec, maxFieldChars),
    negativeTrap: clipText(curio.negativeTrap, maxFieldChars),
    tags: Array.isArray(curio.tags) ? [...curio.tags] : [],
    outgoingLinks: outgoing.map((x) => ({ id: x.id, title: x.title })),
    backlinks: backlinks.map((x) => ({ id: x.id, title: x.title })),
    unresolvedWikiLinks,
    modelRef,
    nextReviewAt: toIsoOrNull(curio.nextReviewAt),
    intervalDays: Number(curio.intervalDays) || 0,
    easeFactor: Number(curio.easeFactor) >= 1.3 ? Number(curio.easeFactor) : 2.5,
    createdAt: toIsoOrNull(curio.createdAt),
    updatedAt: toIsoOrNull(curio.updatedAt),
  };
}

export function lookupCurio({ curios = [], sectors = [], identifier = '', activeCurioId = null } = {}) {
  if (curios.length === 0) {
    return { ok: false, error: 'The vault is empty — no Curios exist yet.' };
  }

  const q = String(identifier ?? '').trim();
  const listTitles = () => curios.slice(0, 20).map((c) => ({ id: c.id, title: c.title }));

  if (!q) {
    if (activeCurioId) {
      const activeHit = curios.find((c) => c.id === activeCurioId);
      if (activeHit) {
        return {
          ok: true,
          matchedBy: 'active_ui',
          matchCount: 1,
          curio: formatCurioRecord(activeHit, { sectors, curios }),
        };
      }
    }
    if (curios.length === 1) {
      return {
        ok: true,
        matchedBy: 'only_curio',
        matchCount: 1,
        curio: formatCurioRecord(curios[0], { sectors, curios }),
      };
    }
    return {
      ok: false,
      error: 'No Curio is currently open and no identifier was provided. Specify a title/ID or call search_curios.',
      availableTitles: listTitles(),
    };
  }

  const byId = curios.find((c) => c.id === q);
  if (byId) {
    return {
      ok: true,
      matchedBy: 'id',
      matchCount: 1,
      curio: formatCurioRecord(byId, { sectors, curios }),
    };
  }

  const qLower = q.toLowerCase();
  const byExactTitle = curios.find((c) => String(c.title || '').trim().toLowerCase() === qLower);
  if (byExactTitle) {
    return {
      ok: true,
      matchedBy: 'exact_title',
      matchCount: 1,
      curio: formatCurioRecord(byExactTitle, { sectors, curios }),
    };
  }

  const formatMatches = (hits, matchedBy) => {
    if (hits.length === 1) {
      return {
        ok: true,
        matchedBy,
        matchCount: 1,
        curio: formatCurioRecord(hits[0], { sectors, curios }),
      };
    }
    const formatted = hits.slice(0, 5).map((c) =>
      formatCurioRecord(c, { sectors, curios, maxFieldChars: 6000 }),
    );
    return {
      ok: true,
      matchedBy,
      ambiguous: true,
      matchCount: hits.length,
      curio: formatted[0],
      matches: formatted,
    };
  };

  const byPartialTitle = curios.filter((c) => matchesText(String(c.title || ''), q));
  if (byPartialTitle.length > 0) {
    return formatMatches(byPartialTitle, 'partial_title');
  }

  const byContent = curios.filter((c) => matchesText(buildSearchHaystack(c, sectors), q));
  if (byContent.length > 0) {
    return formatMatches(byContent, 'content_fallback');
  }

  return {
    ok: false,
    error: `No Curio matched "${q}".`,
    availableTitles: listTitles(),
  };
}

export function queryCurios({
  curios = [],
  sectors = [],
  query = '',
  vault = '',
  status = 'all',
  tag = '',
  pinnedOnly = false,
  limit = 10,
} = {}) {
  const numLimit = Number(limit);
  const clampedLimit = Number.isFinite(numLimit) && numLimit > 0
    ? Math.max(1, Math.min(25, Math.floor(numLimit)))
    : 10;

  let pool = [...curios];
  const vaultRaw = String(vault ?? '').trim();
  const vaultLower = vaultRaw.toLowerCase();

  if (vaultLower && vaultLower !== 'all') {
    const sectorIds = new Set(sectors.map((s) => s.id));
    if (vaultLower === 'none' || vaultLower === 'unassigned') {
      pool = pool.filter((c) => !sectorIds.has(c.sectorId));
    } else {
      let matchedSectors = sectors.filter(
        (s) => s.id === vaultRaw || String(s.name || '').trim().toLowerCase() === vaultLower,
      );
      if (matchedSectors.length === 0) {
        matchedSectors = sectors.filter((s) => String(s.name || '').toLowerCase().includes(vaultLower));
      }
      if (matchedSectors.length === 0) {
        return {
          ok: true,
          totalVaultCurios: curios.length,
          matchedCount: 0,
          returnedCount: 0,
          truncated: false,
          note: `No sector/vault matched "${vaultRaw}".`,
          availableSectors: sectors.map((s) => ({ id: s.id, name: s.name })),
          curios: [],
        };
      }
      const allowed = new Set(matchedSectors.map((s) => s.id));
      pool = pool.filter((c) => allowed.has(c.sectorId));
    }
  }

  const statusLower = String(status ?? 'all').trim().toLowerCase();
  if (statusLower && statusLower !== 'all') {
    const want = statusLower === 'corrupt' || statusLower === 'corrupted'
      ? 'corrupted'
      : statusLower === 'ok' || statusLower === 'repaired'
        ? 'repaired'
        : statusLower === 'archive' || statusLower === 'archived'
          ? 'archive'
          : null;
    if (want) pool = pool.filter((c) => normalizeStatus(c) === want);
  }

  const cleanTag = String(tag ?? '').trim().replace(/^#/, '').toLowerCase();
  if (cleanTag) {
    pool = pool.filter((c) =>
      Array.isArray(c.tags) && c.tags.some((t) => String(t).replace(/^#/, '').toLowerCase() === cleanTag),
    );
  }

  if (pinnedOnly) {
    pool = pool.filter((c) => Boolean(c.pinned));
  }

  const q = String(query ?? '').trim();
  if (q) {
    pool = pool.filter((c) => matchesText(buildSearchHaystack(c, sectors), q));
  }

  const sliced = pool.slice(0, clampedLimit);
  const maxFieldChars = sliced.length <= 5 ? 6000 : 2500;
  const formatted = sliced.map((c) => formatCurioRecord(c, { sectors, curios, maxFieldChars }));

  return {
    ok: true,
    totalVaultCurios: curios.length,
    matchedCount: pool.length,
    returnedCount: formatted.length,
    truncated: pool.length > formatted.length,
    curios: formatted,
  };
}

/**
 * Validates and resolves a target Curio + status update for Herta's
 * `set_curio_status(id, status)` tool call.
 */
export function resolveCurioStatusUpdate({ curios = [], id = '', status = '' } = {}) {
  const statusUpper = String(status ?? '').trim().toUpperCase();
  let nextStatus = null;
  if (statusUpper === 'REPAIRED') nextStatus = 'repaired';
  else if (statusUpper === 'CORRUPTED') nextStatus = 'corrupted';
  if (!nextStatus) {
    return { ok: false, error: 'Status must be REPAIRED or CORRUPTED.' };
  }

  const ref = String(id ?? '').trim();
  if (!ref) {
    return { ok: false, error: 'Curio id (or exact title) is required.' };
  }

  const refLower = ref.toLowerCase();
  const curio = curios.find((c) => c.id === ref)
    || curios.find((c) => String(c.title || '').trim().toLowerCase() === refLower);
  if (!curio) {
    return { ok: false, error: `No Curio found matching "${ref}".` };
  }

  return { ok: true, curio, nextStatus };
}
