import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  normalizeCurio,
  toFirestoreCurio,
  normalizeBackup,
  buildBackup,
} from '../src/lib/schema.js';
import {
  normalizeTier,
  normalizeStringList,
  normalizeSynapseType,
  importAndDedupeSynapses,
  normalizePathway,
  filterGraphByPathway,
  searchGraphCurios,
} from '../src/lib/synapseModel.js';
import { buildGraphData } from '../src/components/graph/graphBuilder.js';
import {
  GRAPH_VIEW_PREFS_KEY,
  DEFAULT_GRAPH_VIEW_PREFS,
  loadGraphViewPrefs,
  saveGraphViewPrefs,
  getGraphNodeRadius,
  applyRadialGravityStep,
  applyRightClickRepelStep,
  computeGraphBounds,
} from '../src/lib/graphConstellation.js';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function createMockStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    dump: () => Object.fromEntries(map.entries()),
  };
}

test('schema backwards compatibility for tier, mandatoryKeywords, examinerTraps, synapses, and pathways', () => {
  // Legacy Curio without new fields
  const legacy = normalizeCurio({ id: 'c_legacy', title: 'Diffusion', sectorId: 'bio', examSpec: 'Net movement' });
  assert.equal(legacy.tier, 2);
  assert.deepEqual(legacy.mandatoryKeywords, []);
  assert.deepEqual(legacy.examinerTraps, []);

  // Firestore omits default tier=2 and empty arrays
  const fsLegacy = toFirestoreCurio(legacy);
  assert.equal('tier' in fsLegacy, false);
  assert.equal('mandatoryKeywords' in fsLegacy, false);
  assert.equal('examinerTraps' in fsLegacy, false);

  // Rich Curio emits tier 1/3 and stripped keyword/trap arrays
  const rich = normalizeCurio({
    id: 'c_rich',
    title: 'Active Transport',
    sectorId: 'bio',
    tier: 'anchor',
    mandatoryKeywords: ['ATP', 'against concentration gradient', 'ATP', 'data:image/png;base64,' + 'A'.repeat(80)],
    examinerTraps: 'Confusing with osmosis\nForgetting carrier proteins',
  });
  assert.equal(normalizeTier('anchor'), 1);
  assert.equal(normalizeTier('T3'), 3);
  assert.equal(normalizeTier('unknown'), 2);
  assert.equal(rich.tier, 1);
  assert.deepEqual(rich.mandatoryKeywords, ['ATP', 'against concentration gradient', '[image omitted]']);
  assert.deepEqual(rich.examinerTraps, ['Confusing with osmosis', 'Forgetting carrier proteins']);

  const fsRich = toFirestoreCurio(rich);
  assert.equal(fsRich.tier, 1);
  assert.deepEqual(fsRich.mandatoryKeywords, ['ATP', 'against concentration gradient', '[image omitted]']);
  assert.deepEqual(fsRich.examinerTraps, ['Confusing with osmosis', 'Forgetting carrier proteins']);

  // normalizeStringList deduplicates case-insensitively
  assert.deepEqual(normalizeStringList('Osmosis, osmosis; Water Potential\nWater potential'), ['Osmosis', 'Water Potential']);

  // Legacy backup without synapses/pathways stays valid
  const oldBackup = normalizeBackup({
    version: 1,
    data: { sectors: [{ id: 'bio', name: 'Biology', color: 'emerald', icon: '🧬' }], curios: [legacy] },
  });
  assert.equal(oldBackup.format, 'legacy-v2');
  assert.equal(oldBackup.synapses, null);
  assert.equal(oldBackup.pathways, null);

  // Backup with `edges` alias and pathways round-trips cleanly
  const built = buildBackup({
    sectors: [{ id: 'bio', name: 'Biology', color: 'emerald', icon: '🧬' }],
    curios: [legacy, rich],
    chats: [],
    queue: [],
    countdowns: [],
    profile: {},
    synapses: [{ id: 's1', source: 'c_legacy', target: 'c_rich', type: 'cross', label: 'contrasts', explanation: 'Passive vs ATP' }],
    pathways: [{ id: 'pw1', name: 'Transport', subject: 'Biology', nodeIds: ['c_legacy', 'c_rich'], edgeIds: ['s1'] }],
  });
  assert.equal(built.data.synapses.length, 1);
  assert.equal(built.data.pathways.length, 1);

  const builtEmpty = buildBackup({
    sectors: [],
    curios: [legacy],
    chats: [],
    queue: [],
    countdowns: [],
    profile: {},
  });
  assert.equal('synapses' in builtEmpty.data, false);
  assert.equal('pathways' in builtEmpty.data, false);

  const normWithEdgesAlias = normalizeBackup({
    version: 1,
    data: {
      sectors: [],
      curios: [legacy, rich],
      edges: [
        { id: 'e1', from: 'c_legacy', to: 'c_rich', type: 'cross-syllabus', label: 'pairs with', explanation: 'Gradient comparison' },
        { id: 'e2', from: 'c_rich', to: 'c_legacy', type: 'intra', label: 'short' },
      ],
      pathways: [{ id: 'pw_1', name: 'Energetics & Transport', nodeIds: ['c_legacy', 'c_rich'], edgeIds: ['e1'] }],
    },
  });
  assert.equal(normWithEdgesAlias.format, 'legacy-v2');
  assert.equal(normWithEdgesAlias.synapses.length, 1);
  assert.equal(normWithEdgesAlias.synapses[0].type, 'synapse');
  assert.equal(normWithEdgesAlias.pathways.length, 1);
});

test('importAndDedupeSynapses merges mixed shapes, upgrades intra->synapse, and skips self-loops/invalid rows', () => {
  assert.equal(normalizeSynapseType('cross'), 'synapse');
  assert.equal(normalizeSynapseType('cross-syllabus'), 'synapse');
  assert.equal(normalizeSynapseType('intra'), 'intra');

  const existing = [
    { id: 's_orig', source: 'a', target: 'b', type: 'intra', label: 'links', mechanism: '' },
  ];
  const incoming = [
    // Reverse duplicate with richer metadata upgrades type & mechanism
    { from: 'b', to: 'a', type: 'cross', label: 'drives ATP pump', explanation: 'Hydrolysis of ATP releases energy.' },
    // Exact duplicate no-op -> skipped
    { source: 'a', target: 'b', type: 'intra', label: 'links', mechanism: 'short' },
    // New valid synapse
    { from: 'b', to: 'c', type: 'synapse', label: 'powers', explanation: 'Active ion uptake' },
    // Invalid rows -> skipped
    { source: 'a', target: 'a', type: 'synapse', label: 'self loop' },
    { source: '', target: 'c', type: 'intra', label: 'missing source' },
    null,
  ];

  const res = importAndDedupeSynapses(existing, incoming, { strictId: true });
  assert.equal(res.addedCount, 1);
  assert.equal(res.updatedCount, 1);
  assert.equal(res.skippedCount, 4);
  assert.equal(res.merged.length, 2);

  const ab = res.merged.find((s) => s.id === 's_orig');
  assert.equal(ab.type, 'synapse');
  assert.equal(ab.label, 'drives ATP pump');
  assert.equal(ab.mechanism, 'Hydrolysis of ATP releases energy.');

  const bc = res.merged.find((s) => s.source === 'b' && s.target === 'c');
  assert.equal(bc.type, 'synapse');
  assert.equal(bc.mechanism, 'Active ion uptake');
});

test('searchGraphCurios performs weighted multi-field ranking and caps results at limit=10', () => {
  const sectors = [
    { id: 'bio', name: 'Biology', color: 'emerald', icon: '🧬' },
    { id: 'chem', name: 'Chemistry', color: 'amber', icon: '⚗️' },
  ];
  const curios = [
    { id: 'c1', title: 'Cell Respiration', sectorId: 'bio', mandatoryKeywords: ['ATP synthesis', 'mitochondria'], examinerTraps: ['Do not say energy is created'], tags: ['energetics'], examSpec: 'Releases ATP from glucose', lore: 'Core metabolic pathway' },
    { id: 'c2', title: 'ATP Pump', sectorId: 'bio', mandatoryKeywords: ['carrier protein'], tags: ['transport'] },
    { id: 'c3', title: 'Photosynthesis', sectorId: 'bio', mandatoryKeywords: ['chlorophyll'], examinerTraps: ['Avoid saying ATP is stored long-term'], tags: ['plant'] },
    { id: 'c4', title: 'Exothermic Bond', sectorId: 'chem', tags: ['atp-analogy'], examSpec: 'Releases thermal energy' },
    { id: 'c5', title: 'Bond Enthalpy', sectorId: 'chem', examSpec: 'ATP analogy for enthalpy delta', lore: 'Thermochemistry' },
    { id: 'c6', title: 'Enzyme Kinetics', sectorId: 'bio', lore: 'ATP binds allosteric site' },
    ...Array.from({ length: 8 }, (_, idx) => ({
      id: `c_extra_${idx}`,
      title: `ATP Variant ${idx}`,
      sectorId: 'bio',
    })),
  ];

  const hits = searchGraphCurios('ATP', curios, sectors, { limit: 10 });
  assert.equal(hits.length, 10);
  // Title prefix "ATP ..." ranks above keyword/trap/tag/spec/lore
  assert.equal(hits[0].matchedField, 'title');
  assert.ok(hits[0].title.startsWith('ATP'));

  const trapHits = searchGraphCurios('energy is created', curios, sectors, { limit: 10 });
  assert.equal(trapHits.length, 1);
  assert.equal(trapHits[0].id, 'c1');
  assert.equal(trapHits[0].matchedField, 'trap');

  const kwHits = searchGraphCurios('mitochondria', curios, sectors, { limit: 10 });
  assert.equal(kwHits.length, 1);
  assert.equal(kwHits[0].id, 'c1');
  assert.equal(kwHits[0].matchedField, 'keyword');
  assert.equal(kwHits[0].matchedSnippet, 'mitochondria');

  assert.deepEqual(searchGraphCurios('   ', curios, sectors), []);
});

test('filterGraphByPathway and buildGraphData deduplicate synapses vs linkedIds/wiki-links and filter cleanly', () => {
  const sectors = [
    { id: 'bio', name: 'Biology', color: 'emerald', icon: '🧬' },
    { id: 'chem', name: 'Chemistry', color: 'amber', icon: '⚗️' },
  ];
  const curios = [
    { id: 'a', title: 'Respiration', sectorId: 'bio', tier: 1, linkedIds: ['b'], examSpec: 'Links to [[Active Transport]]', mandatoryKeywords: ['ATP'], examinerTraps: ['energy made'] },
    { id: 'b', title: 'Active Transport', sectorId: 'bio', tier: 2, linkedIds: ['a', 'c'], tags: ['membranes'] },
    { id: 'c', title: 'Combustion', sectorId: 'chem', tier: 3, linkedIds: ['b'] },
  ];
  const synapses = [
    { id: 'syn_ab', source: 'a', target: 'b', type: 'synapse', label: 'supplies ATP', mechanism: 'Mitochondrial ATP fuels pumps' },
    { id: 'syn_bc', source: 'b', target: 'c', type: 'intra', label: 'redox parallel', mechanism: 'Exothermic comparison' },
  ];

  const full = buildGraphData({
    sectors,
    curios,
    synapses,
    opts: { showSectors: false, showTags: false, showModels: false, showGhosts: false },
  });
  // Exactly 2 curio-to-curio edges (no duplicate parallel lines from linkedIds or [[Wiki-Link]])
  assert.equal(full.links.length, 2);
  assert.equal(full.synapseCount, 1);
  assert.equal(full.nodes.find((n) => n.id === 'a').tier, 1);
  assert.deepEqual(full.nodes.find((n) => n.id === 'a').mandatoryKeywords, ['ATP']);

  const synOnly = buildGraphData({
    sectors,
    curios,
    synapses,
    connectionFilter: 'synapse',
    opts: { showSectors: false, showTags: false, showModels: false, showGhosts: false },
  });
  assert.equal(synOnly.links.length, 1);
  assert.equal(synOnly.links[0].id, 'syn_ab');
  assert.equal(synOnly.synapseCount, 1);

  const intraOnly = filterGraphByPathway({ nodes: full.nodes, links: full.links, connectionFilter: 'intra' });
  assert.equal(intraOnly.links.length, 1);
  assert.equal(intraOnly.links[0].id, 'syn_bc');

  const pathway = normalizePathway({
    id: 'pw1',
    name: 'Energetics & Transport',
    subject: 'Biology',
    nodeIds: ['a', 'b'],
    edgeIds: ['syn_ab'],
  });
  const pwGraph = buildGraphData({
    sectors,
    curios,
    synapses,
    pathway,
    opts: { showSectors: false, showTags: false, showModels: false, showGhosts: false },
  });
  assert.deepEqual(pwGraph.nodes.map((n) => n.id).sort(), ['a', 'b']);
  assert.equal(pwGraph.links.length, 1);
  assert.equal(pwGraph.links[0].id, 'syn_ab');
});

test('graphConstellation helpers cover repel falloff, clock bounds, tier radius scaling, and view prefs persistence', () => {
  // Tier radius scaling (both compactDots and standard modes)
  assert.ok(getGraphNodeRadius({ type: 'curio', degree: 2, tier: 1 }, { compactDots: true }) > getGraphNodeRadius({ type: 'curio', degree: 2, tier: 2 }, { compactDots: true }));
  assert.ok(getGraphNodeRadius({ type: 'curio', degree: 2, tier: 2 }, { compactDots: true }) > getGraphNodeRadius({ type: 'curio', degree: 2, tier: 3 }, { compactDots: true }));
  assert.ok(getGraphNodeRadius({ type: 'curio', degree: 0, tier: 3 }, { compactDots: true }) >= 3.2);
  assert.ok(getGraphNodeRadius({ type: 'curio', degree: 0, tier: 3 }, { compactDots: false }) >= 5.5);

  // Clock bounds sizing: Math.max(180, span * 1.12 + 28)
  assert.equal(computeGraphBounds([]).clockDiameter, 180);
  const tight = computeGraphBounds([{ x: -10, y: 0 }, { x: 10, y: 0 }]);
  assert.equal(tight.clockDiameter, 180);
  const wide = computeGraphBounds([{ x: -100, y: -50 }, { x: 100, y: 50 }]);
  assert.equal(wide.cx, 0);
  assert.equal(wide.cy, 0);
  assert.equal(wide.span, 200);
  assert.equal(wide.clockDiameter, 200 * 1.12 + 28);

  // Radial gravity sanity check
  const gNodes = [{ id: 'n1', degree: 1, x: 80, y: 0, vx: 0, vy: 0 }];
  applyRadialGravityStep(gNodes, { centralGravity: 0.15, alpha: 1 });
  assert.ok(gNodes[0].vx < 0);

  // Right-click repel quadratic falloff inside 360px, no-op outside 360px, skips pinned
  const repelNodes = [
    { id: 'near', x: 60, y: 0, vx: 0, vy: 0 },
    { id: 'mid', x: 180, y: 0, vx: 0, vy: 0 },
    { id: 'far', x: 380, y: 0, vx: 0, vy: 0 },
    { id: 'pinned', x: 40, y: 0, fx: 40, fy: 0, vx: 0, vy: 0 },
  ];
  applyRightClickRepelStep(repelNodes, { worldX: 0, worldY: 0, radius: 360, strength: 18, dtScale: 1 });
  const nearDelta = repelNodes[0].x - 60;
  const midDelta = repelNodes[1].x - 180;
  assert.ok(nearDelta > midDelta && midDelta > 0, 'Quadratic falloff must push near nodes stronger than mid nodes');
  assert.equal(repelNodes[2].x, 380, 'Node outside 360px radius must not move');
  assert.equal(repelNodes[3].x, 40, 'Pinned node must remain fixed');

  // View prefs persistence & clamping
  const storage = createMockStorage();
  assert.deepEqual(loadGraphViewPrefs(storage), DEFAULT_GRAPH_VIEW_PREFS);
  assert.equal(
    saveGraphViewPrefs({ clockMode: true, orbitEnabled: true, orbitSpeed: 0.02, breathingGlow: false, rightClickRepel: true }, storage),
    true,
  );
  const loaded = loadGraphViewPrefs(storage);
  assert.equal(loaded.clockMode, true);
  assert.equal(loaded.orbitEnabled, true);
  assert.equal(loaded.orbitSpeed, 0.001, 'orbitSpeed must clamp to max 0.001 rad/ms');
  assert.equal(loaded.breathingGlow, false);
  assert.equal(loaded.rightClickRepel, true);
  assert.ok(GRAPH_VIEW_PREFS_KEY in storage.dump());
});

test('Synapse Inspector Drawer, KnowledgeGraphView, Daylight CSS, and package guardrails', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(Boolean(pkg.dependencies?.['vis-network']), false);
  assert.equal(Boolean(pkg.devDependencies?.['vis-network']), false);

  const drawer = read('src/components/graph/GraphInspectorDrawer.jsx');
  for (const marker of ['rounded-t-2xl', 'max-h-[72dvh]', 'data-inspector-drawer="true"', 'data-keyword-card="true"', 'data-trap-card="true"', 'data-synapse-badge=']) {
    assert.ok(drawer.includes(marker), `GraphInspectorDrawer missing ${marker}`);
  }

  const view = read('src/components/graph/KnowledgeGraphView.jsx');
  for (const marker of [
    '◷ Clock Mode',
    'Graph Orbit',
    'Orbit Speed',
    'Breathing Glow',
    'Right-Click Repel',
    '⚡ Physics',
    '❄ Frozen',
    'synapses',
    'onRenderFramePost',
    'data-wire-composer="true"',
    'data-search-dropdown="true"',
    'data-forces-popover="true"',
  ]) {
    assert.ok(view.includes(marker), `KnowledgeGraphView missing ${marker}`);
  }

  const css = read('src/index.css');
  for (const selector of [
    'html.theme-daylight [data-inspector-drawer="true"]',
    'html.theme-daylight [data-keyword-card="true"]',
    'html.theme-daylight [data-trap-card="true"]',
    'html.theme-daylight [data-synapse-badge="synapse"]',
    'html.theme-daylight [data-synapse-badge="intra"]',
    'html.theme-daylight [data-search-dropdown="true"]',
    'html.theme-daylight [data-wire-composer="true"]',
    'html.theme-daylight [data-forces-popover="true"]',
  ]) {
    assert.ok(css.includes(selector), `src/index.css missing ${selector}`);
  }
});
