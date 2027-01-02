import { getSectorStyle, UNASSIGNED_SECTOR } from '../../lib/constants.js';
import { getAllWikiLinksForCurio, findCurioByTitle } from '../../lib/wikilinks.js';

export const idOf = (endpoint) => (typeof endpoint === 'object' && endpoint !== null ? endpoint.id : endpoint);

/**
 * Pure graph builder replicating legacy Obsidian-style semantics plus
 * linked 3D model nodes (`model:<id>`). Preserves cached x/y positions
 * so updating a single Curio does not reset the force layout.
 */
export function resolveCurioNodeColor(curio, sector, colorMode = 'subject', nowMs = Date.now()) {
  if (curio.isEphemeral) return '#f59e0b';
  if (colorMode === 'subject') {
    return getSectorStyle(sector.color).dot;
  }
  if (colorMode === 'recency') {
    const lastTs = Number(curio.updatedAt || curio.createdAt || 0);
    if (!lastTs) return '#64748b';
    const ageDays = Math.max(0, (nowMs - lastTs) / 86400000);
    if (ageDays <= 1) return '#22d3ee';
    if (ageDays <= 7) return '#34d399';
    if (ageDays <= 21) return '#fbbf24';
    return '#f43f5e';
  }
  // 'sm2' health (default legacy behavior)
  if (curio.drillable === false) return '#a855f7';
  if (curio.status !== 'repaired') return '#fb7185';
  if (curio.nextReviewAt && curio.nextReviewAt <= nowMs) return '#fbbf24';
  return '#34d399';
}

export function buildGraphData({
  sectors = [],
  curios = [],
  tempCurios = [],
  opts = {},
  localRootId = null,
  localDepth = 1,
  positions = new Map(),
  nowMs = Date.now(),
}) {
  const nodesMap = new Map();
  const links = [];
  const edgeKeys = new Set();
  const colorMode = opts.colorMode || 'sm2';

  const findSector = (sectorId) => sectors.find((s) => s.id === sectorId) || UNASSIGNED_SECTOR;

  const addNode = (node) => {
    if (nodesMap.has(node.id)) return nodesMap.get(node.id);
    const prev = positions.get(node.id);
    const angle = Math.random() * Math.PI * 2;
    const radius = 50 + Math.random() * 140;
    const entry = {
      ...node,
      x: prev ? prev.x : Math.cos(angle) * radius,
      y: prev ? prev.y : Math.sin(angle) * radius,
      degree: 0,
    };
    nodesMap.set(node.id, entry);
    return entry;
  };

  const addEdge = (source, target, kind, directed = false) => {
    if (!source || !target || source === target) return;
    const key = directed ? `${source}->${target}:${kind}` : `${[source, target].sort().join('--')}:${kind}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    links.push({ source, target, kind, directed });
  };

  // 1. Curio nodes (+ ephemeral sandbox nodes)
  const allCurios = [
    ...curios,
    ...(Array.isArray(tempCurios) ? tempCurios.map((t) => ({ ...t, isEphemeral: true })) : []),
  ];
  allCurios.forEach((c) => {
    const sec = findSector(c.sectorId);
    const color = resolveCurioNodeColor(c, sec, colorMode, nowMs);
    addNode({
      id: c.id,
      type: 'curio',
      label: c.title,
      color,
      ringColor: c.isEphemeral ? '#fbbf24' : getSectorStyle(sec.color).dot,
      curioId: c.id,
      hasModel: Boolean(c.modelRef),
      isEphemeral: Boolean(c.isEphemeral),
    });
  });

  // 2. Sector Hub nodes
  if (opts.showSectors !== false) {
    sectors.forEach((sec) => {
      const members = curios.filter((c) => c.sectorId === sec.id);
      if (members.length === 0) return;
      const sid = `sector:${sec.id}`;
      addNode({
        id: sid,
        type: 'sector',
        label: `${sec.icon} ${sec.name}`,
        color: getSectorStyle(sec.color).dot,
        sectorId: sec.id,
      });
      members.forEach((c) => addEdge(sid, c.id, 'sector', false));
    });
  }

  // 3. #Tag nodes
  if (opts.showTags !== false) {
    curios.forEach((c) => {
      (c.tags || []).forEach((tag) => {
        const tid = `tag:${tag}`;
        addNode({ id: tid, type: 'tag', label: `#${tag}`, color: '#2dd4bf' });
        addEdge(c.id, tid, 'tag', false);
      });
    });
  }

  // 4. Linked 3D model nodes
  if (opts.showModels !== false) {
    curios.forEach((c) => {
      if (!c.modelRef?.id) return;
      const mid = `model:${c.modelRef.id}`;
      addNode({
        id: mid,
        type: 'model',
        label: c.modelRef.name || '3D Model',
        color: '#22d3ee',
        modelRef: c.modelRef,
        curioId: c.id,
      });
      addEdge(c.id, mid, 'model', false);
    });
  }

  // 5. Explicit links, [[Wiki-Links]], and ghost nodes
  curios.forEach((c) => {
    (c.linkedIds || []).forEach((lid) => {
      if (nodesMap.has(lid)) addEdge(c.id, lid, 'curio', false);
    });
    getAllWikiLinksForCurio(c).forEach((rawTitle) => {
      const existing = findCurioByTitle(curios, rawTitle);
      if (existing && existing.id !== c.id) {
        addEdge(c.id, existing.id, 'wiki', true);
      } else if (!existing && opts.showGhosts !== false) {
        const gid = `ghost:${rawTitle.toLowerCase()}`;
        addNode({ id: gid, type: 'ghost', label: rawTitle, color: '#94a3b8', ghostTitle: rawTitle });
        addEdge(c.id, gid, 'ghost', true);
      }
    });
  });

  // 6. Compute degrees
  links.forEach((e) => {
    const a = nodesMap.get(e.source);
    const b = nodesMap.get(e.target);
    if (a) a.degree += 1;
    if (b) b.degree += 1;
  });

  // 7. Local Graph BFS filter
  let allowedIds = null;
  if (localRootId && nodesMap.has(localRootId)) {
    allowedIds = new Set([localRootId]);
    let frontier = [localRootId];
    for (let d = 0; d < localDepth; d += 1) {
      const next = [];
      links.forEach((e) => {
        if (frontier.includes(e.source) && !allowedIds.has(e.target)) {
          allowedIds.add(e.target);
          next.push(e.target);
        } else if (frontier.includes(e.target) && !allowedIds.has(e.source)) {
          allowedIds.add(e.source);
          next.push(e.source);
        }
      });
      frontier = next;
    }
  }

  const nodes = Array.from(nodesMap.values()).filter((n) => {
    if (allowedIds && !allowedIds.has(n.id)) return false;
    if (opts.showOrphans === false && n.degree === 0) return false;
    return true;
  });
  const finalSet = new Set(nodes.map((n) => n.id));
  const filteredLinks = links.filter((e) => finalSet.has(e.source) && finalSet.has(e.target));

  return { nodes, links: filteredLinks };
}
