/**
 * Pure Graph Intelligence helpers:
 *  - Dependency Cascade Highlighter (BFS over downstream dependents)
 *  - Multi-Node Curio Synthesis ("Boss Fight") prompt builder
 */
import { idOf } from '../components/graph/graphBuilder.js';

export function computeDependencyCascade(rootId, { curios = [], links = [] } = {}) {
  if (!rootId) {
    return {
      rootId: null,
      depthById: new Map(),
      maxDepth: 0,
      affectedIds: new Set(),
      affectedEdgeSet: new Set(),
    };
  }

  // Downstream adjacency:
  // 1) For a wiki link `source -> target` (source references [[target]]),
  //    `source` depends on foundational node `target`, so `target` -> `source` is downstream.
  // 2) For explicit bidirectional `curio` links, follow outward across subjects.
  const downstream = new Map();
  const addAdj = (from, to) => {
    if (!from || !to || from === to) return;
    if (!downstream.has(from)) downstream.set(from, new Set());
    downstream.get(from).add(to);
  };

  for (const l of Array.isArray(links) ? links : []) {
    const s = idOf(l.source);
    const t = idOf(l.target);
    if (!s || !t) continue;
    if (l.kind === 'wiki') {
      // `s` mentions `[[t]]` => `s` depends on `t`
      addAdj(t, s);
    } else if (l.kind === 'curio') {
      addAdj(s, t);
      addAdj(t, s);
    }
  }

  // Also include curio linkedIds when `links` wasn't passed explicitly
  for (const c of Array.isArray(curios) ? curios : []) {
    if (!c?.id) continue;
    for (const lid of Array.isArray(c.linkedIds) ? c.linkedIds : []) {
      addAdj(c.id, lid);
      addAdj(lid, c.id);
    }
  }

  const depthById = new Map([[rootId, 0]]);
  const queue = [rootId];
  let maxDepth = 0;

  while (queue.length > 0) {
    const cur = queue.shift();
    const curDepth = depthById.get(cur) || 0;
    const nexts = downstream.get(cur);
    if (!nexts) continue;
    for (const nxt of nexts) {
      if (depthById.has(nxt)) continue;
      const nd = curDepth + 1;
      depthById.set(nxt, nd);
      if (nd > maxDepth) maxDepth = nd;
      queue.push(nxt);
    }
  }

  const affectedIds = new Set(depthById.keys());
  const affectedEdgeSet = new Set();
  for (const l of Array.isArray(links) ? links : []) {
    const s = idOf(l.source);
    const t = idOf(l.target);
    if (affectedIds.has(s) && affectedIds.has(t)) {
      affectedEdgeSet.add(`${[s, t].sort().join('--')}:${l.kind || ''}`);
    }
  }

  return { rootId, depthById, maxDepth, affectedIds, affectedEdgeSet };
}

export function buildSynthesisChallengePrompt(selectedCurios = [], sectors = []) {
  const sectorMap = new Map((Array.isArray(sectors) ? sectors : []).map((s) => [s.id, s.name]));
  const items = (Array.isArray(selectedCurios) ? selectedCurios : []).filter(Boolean).slice(0, 3);
  if (items.length < 2) return '';

  const blocks = items.map((c, idx) => {
    const secName = sectorMap.get(c.sectorId) || 'Unassigned';
    return [
      `[NODE ${idx + 1}] ${c.title} (${secName})`,
      `Lore: ${c.lore || '(none)'}`,
      `Exam Spec: ${c.examSpec || '(none)'}`,
      c.negativeTrap ? `Careless Trap: ${c.negativeTrap}` : null,
    ].filter(Boolean).join('\n');
  }).join('\n\n');

  return [
    `Create ONE hard, multi-step "Boss Fight" synthesis challenge that genuinely chains ALL ${items.length} concepts below into a single realistic exam or engineering problem.`,
    'Structure your response concisely as:',
    '1) **Scenario / Problem Statement** (include concrete numbers and SI units)',
    '2) **Required Chain of Reasoning** (Step A → Step B → Step C)',
    '3) **Key Traps Tested** (referencing each node)',
    '4) **Hidden Model Solution** (crisp derivation with final exact answer & units)',
    'Do NOT call `forge_curio` — keep this challenge ephemeral unless the operator promotes it.',
    '',
    blocks,
  ].join('\n');
}

export const CASCADE_DEPTH_COLORS = [
  '#eab308', // depth 0: root (gold)
  '#22d3ee', // depth 1: direct dependent (cyan)
  '#a78bfa', // depth 2: secondary (violet)
  '#e879f9', // depth 3+: transitive (fuchsia)
];

export function getCascadeColor(depth) {
  const idx = Math.max(0, Math.min(CASCADE_DEPTH_COLORS.length - 1, Math.floor(Number(depth) || 0)));
  return CASCADE_DEPTH_COLORS[idx];
}
