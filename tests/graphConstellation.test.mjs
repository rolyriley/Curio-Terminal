import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  CIRCLE_MODE_STORAGE_KEY,
  CIRCLE_PRESET_FORCES,
  DEFAULT_GRAPH_OPTS,
  GENTLE_ORBIT_RAD_PER_FRAME,
  loadCircleMode,
  saveCircleMode,
  snapshotForces,
  enableCirclePreset,
  disableCirclePreset,
  getGraphNodeRadius,
  applyRadialGravityStep,
  createRadialGravityForce,
  applyOverlapAvoidanceStep,
  createCollisionForce,
  computeConstellationLabelAlpha,
  applyGentleOrbitStep,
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

/**
 * Lightweight deterministic multi-tick force simulation mirroring ForceGraph2D's
 * charge repulsion, link spring attraction, radial central gravity, overlap avoidance,
 * and velocity damping (~0.70 retention).
 */
function runDiskSimulation(nodes, links, {
  ticks = 220,
  repel = CIRCLE_PRESET_FORCES.repel,
  distance = CIRCLE_PRESET_FORCES.distance,
  centralGravity = CIRCLE_PRESET_FORCES.centralGravity,
  velocityDecay = 0.30,
  padding = 9,
} = {}) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const gravityForce = createRadialGravityForce(centralGravity);
  gravityForce.initialize(nodes);
  const collideForce = createCollisionForce({
    radiusAccessor: (n) => getGraphNodeRadius(n, { compactDots: true }),
    padding,
    strength: 0.85,
    enabled: true,
  });
  collideForce.initialize(nodes);

  const retain = 1 - velocityDecay;
  let alpha = 1;
  const alphaDecay = 1 - Math.pow(0.001, 1 / ticks);

  for (let t = 0; t < ticks; t += 1) {
    // 1. Pairwise charge repulsion (many-body approximation)
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        const a = nodes[i];
        const b = nodes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 1) {
          dx = 0.7;
          dy = 0.7;
          d2 = 1;
        }
        const w = (repel * alpha) / d2;
        const fx = dx * w;
        const fy = dy * w;
        a.vx -= fx;
        a.vy -= fy;
        b.vx += fx;
        b.vy += fy;
      }
    }

    // 2. Link springs
    for (const l of links) {
      const a = byId.get(l.source);
      const b = byId.get(l.target);
      if (!a || !b) continue;
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      const pull = ((d - distance) / d) * 0.25 * alpha;
      a.vx += dx * pull;
      a.vy += dy * pull;
      b.vx -= dx * pull;
      b.vy -= dy * pull;
    }

    // 3. Radial central gravity toward (0, 0)
    gravityForce(alpha);

    // 4. Integrate velocity with damping
    for (const n of nodes) {
      n.vx *= retain;
      n.vy *= retain;
      n.x += n.vx;
      n.y += n.vy;
    }

    // 5. Overlap avoidance
    collideForce();

    alpha += (0 - alpha) * alphaDecay;
  }
}

function buildDisconnectedMultiSubjectGraph(subjects, curiosPerSubject) {
  const nodes = [];
  const links = [];
  for (let s = 0; s < subjects; s += 1) {
    const angle = (Math.PI * 2 * s) / subjects;
    // Deliberately spawn each disconnected island far apart
    const ox = Math.cos(angle) * 650;
    const oy = Math.sin(angle) * 650;
    const sid = `sector:s${s}`;
    nodes.push({ id: sid, type: 'sector', degree: curiosPerSubject, x: ox, y: oy, vx: 0, vy: 0 });
    for (let c = 0; c < curiosPerSubject; c += 1) {
      const a2 = (Math.PI * 2 * c) / curiosPerSubject;
      const cid = `c_${s}_${c}`;
      nodes.push({
        id: cid,
        type: 'curio',
        degree: c === 0 ? 3 : 1,
        x: ox + Math.cos(a2) * 35,
        y: oy + Math.sin(a2) * 35,
        vx: 0,
        vy: 0,
      });
      links.push({ source: sid, target: cid, kind: 'sector' });
      if (c > 0 && c <= 2) {
        links.push({ source: `c_${s}_0`, target: cid, kind: 'curio' });
      }
    }
  }
  return { nodes, links };
}

test('curio_graph_circle_mode persists cleanly in localStorage', () => {
  assert.equal(CIRCLE_MODE_STORAGE_KEY, 'curio_graph_circle_mode');
  const storage = createMockStorage();
  assert.equal(loadCircleMode(storage), false);
  assert.equal(saveCircleMode(true, storage), true);
  assert.equal(storage.dump()[CIRCLE_MODE_STORAGE_KEY], '1');
  assert.equal(loadCircleMode(storage), true);
  assert.equal(saveCircleMode(false, storage), true);
  assert.equal(storage.dump()[CIRCLE_MODE_STORAGE_KEY], '0');
  assert.equal(loadCircleMode(storage), false);
});

test('applyRadialGravityStep pulls inward toward (0,0) with hub boost and skips pinned nodes', () => {
  const nodes = [
    { id: 'leaf', type: 'curio', degree: 0, x: 100, y: 100, vx: 0, vy: 0 },
    { id: 'hub', type: 'sector', degree: 12, x: 100, y: 100, vx: 0, vy: 0 },
    { id: 'q3', type: 'curio', degree: 1, x: -120, y: -60, vx: 0, vy: 0 },
    { id: 'pinned', type: 'curio', degree: 5, x: 200, y: 200, fx: 200, fy: 200, vx: 0, vy: 0 },
  ];

  // Zero gravity is a no-op
  applyRadialGravityStep(nodes, { centralGravity: 0, alpha: 1 });
  assert.equal(nodes[0].vx, 0);
  assert.equal(nodes[1].vx, 0);

  applyRadialGravityStep(nodes, { centralGravity: 0.16, alpha: 1 });
  assert.ok(nodes[0].vx < 0 && nodes[0].vy < 0, 'Q1 node must accelerate toward origin');
  assert.ok(nodes[2].vx > 0 && nodes[2].vy > 0, 'Q3 node must accelerate toward origin');
  assert.ok(Math.abs(nodes[1].vx) > Math.abs(nodes[0].vx), 'Hub/sector must receive stronger central pull than leaf');
  assert.equal(nodes[3].vx, 0, 'Pinned node must not move');
  assert.equal(nodes[3].vy, 0, 'Pinned node must not move');

  const force = createRadialGravityForce(0.12);
  assert.equal(force.strength(), 0.12);
  force.strength(0.22);
  assert.equal(force.strength(), 0.22);
});

test('applyOverlapAvoidanceStep separates overlapping and coincident nodes cleanly', () => {
  const nodes = [
    { id: 'a', type: 'curio', degree: 2, x: 10, y: 10 },
    { id: 'b', type: 'curio', degree: 2, x: 10, y: 10 },
    { id: 'c', type: 'sector', degree: 6, x: 12, y: 11 },
  ];
  const radiusAccessor = (n) => getGraphNodeRadius(n, { compactDots: true });
  // Run multiple passes as during simulation settlement
  for (let i = 0; i < 12; i += 1) {
    applyOverlapAvoidanceStep(nodes, { radiusAccessor, padding: 8, strength: 0.85 });
  }
  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      const dist = Math.hypot(nodes[j].x - nodes[i].x, nodes[j].y - nodes[i].y);
      const minR = radiusAccessor(nodes[i]) + radiusAccessor(nodes[j]);
      assert.ok(dist >= minR + 7.5, `Nodes ${nodes[i].id} & ${nodes[j].id} still overlap: ${dist} < ${minR + 7.5}`);
    }
  }
});

test('sparse 12-node disconnected 3-subject graph converges into a cohesive non-overlapping disk', () => {
  const { nodes, links } = buildDisconnectedMultiSubjectGraph(3, 3); // 12 nodes
  runDiskSimulation(nodes, links, { ticks: 220 });

  const xs = nodes.map((n) => n.x);
  const ys = nodes.map((n) => n.y);
  const width = Math.max(...xs) - Math.min(...xs);
  const height = Math.max(...ys) - Math.min(...ys);
  const aspect = Math.max(width, height) / Math.max(1, Math.min(width, height));

  assert.ok(width < 420 && height < 420, `Disconnected islands should clump tightly (got ${width.toFixed(1)}x${height.toFixed(1)})`);
  assert.ok(aspect < 1.85, `Cluster should stay roughly circular (aspect ${aspect.toFixed(2)})`);

  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      const d = Math.hypot(nodes[j].x - nodes[i].x, nodes[j].y - nodes[i].y);
      const minSum = getGraphNodeRadius(nodes[i], { compactDots: true }) + getGraphNodeRadius(nodes[j], { compactDots: true });
      assert.ok(d >= minSum, `Sparse pair ${nodes[i].id}/${nodes[j].id} overlaps: ${d.toFixed(2)} < ${minSum.toFixed(2)}`);
    }
  }
});

test('dense 60-node disconnected 5-subject graph forms one balanced constellation with hubs closer to center', () => {
  const { nodes, links } = buildDisconnectedMultiSubjectGraph(5, 11); // 60 nodes
  runDiskSimulation(nodes, links, { ticks: 260 });

  const hubR = nodes.filter((n) => n.type === 'sector').map((n) => Math.hypot(n.x, n.y));
  const leafR = nodes.filter((n) => n.type === 'curio' && n.degree <= 1).map((n) => Math.hypot(n.x, n.y));
  const avg = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;

  assert.ok(avg(hubR) < avg(leafR), `Sector hubs (${avg(hubR).toFixed(1)}) should anchor closer to (0,0) than leaves (${avg(leafR).toFixed(1)})`);

  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      const d = Math.hypot(nodes[j].x - nodes[i].x, nodes[j].y - nodes[i].y);
      const minSum = getGraphNodeRadius(nodes[i], { compactDots: true }) + getGraphNodeRadius(nodes[j], { compactDots: true });
      assert.ok(d >= minSum - 0.1, `Dense pair ${nodes[i].id}/${nodes[j].id} overlaps: ${d.toFixed(2)} < ${minSum.toFixed(2)}`);
    }
  }
});

test('non-destructive Forces preset snapshot/restore preserves custom values and visibility toggles', () => {
  const custom = {
    ...DEFAULT_GRAPH_OPTS,
    showTags: false,
    colorMode: 'subject',
    repel: 540,
    distance: 180,
    centralGravity: 0.04,
  };
  const { nextOpts, savedForces } = enableCirclePreset(custom);
  assert.deepEqual(savedForces, { repel: 540, distance: 180, centralGravity: 0.04 });
  assert.equal(nextOpts.repel, CIRCLE_PRESET_FORCES.repel);
  assert.equal(nextOpts.distance, CIRCLE_PRESET_FORCES.distance);
  assert.equal(nextOpts.centralGravity, CIRCLE_PRESET_FORCES.centralGravity);
  assert.equal(nextOpts.showTags, false);
  assert.equal(nextOpts.colorMode, 'subject');
  assert.equal(nextOpts.compactDots, true);

  // User adjusts a slider while Circle mode stays ON
  const tweaked = { ...nextOpts, centralGravity: 0.28, showGhosts: false };
  const restored = disableCirclePreset(tweaked, savedForces);
  assert.deepEqual(snapshotForces(restored), { repel: 540, distance: 180, centralGravity: 0.04 });
  assert.equal(restored.showTags, false);
  assert.equal(restored.showGhosts, false);
  assert.equal(restored.colorMode, 'subject');

  // Fallback when booting directly in Circle mode (savedForces = null)
  const fallback = disableCirclePreset(nextOpts, null);
  assert.deepEqual(snapshotForces(fallback), {
    repel: DEFAULT_GRAPH_OPTS.repel,
    distance: DEFAULT_GRAPH_OPTS.distance,
    centralGravity: DEFAULT_GRAPH_OPTS.centralGravity,
  });
});

test('computeConstellationLabelAlpha fades zoomed-out labels and reveals focused nodes', () => {
  assert.equal(computeConstellationLabelAlpha({ globalScale: 0.4, compactConstellation: false }), 1);
  assert.equal(computeConstellationLabelAlpha({ globalScale: 0.4, compactConstellation: true, forceVisible: true }), 1);
  assert.equal(computeConstellationLabelAlpha({ globalScale: 0.80, compactConstellation: true, isSector: false }), 0);
  const mid = computeConstellationLabelAlpha({ globalScale: 1.02, compactConstellation: true, isSector: false });
  assert.ok(mid > 0 && mid < 1, `Mid-zoom leaf alpha should ramp smoothly (got ${mid})`);
  assert.equal(computeConstellationLabelAlpha({ globalScale: 1.25, compactConstellation: true, isSector: false }), 1);
});

test('applyGentleOrbitStep rotates around centroid preserving radii and skips dragged/pinned nodes', () => {
  const nodes = [
    { id: 'a', x: 100, y: 0 },
    { id: 'b', x: -100, y: 0 },
    { id: 'drag', x: 0, y: 50 },
    { id: 'pin', x: 0, y: -50, fx: 0, fy: -50 },
  ];
  const rA0 = Math.hypot(nodes[0].x, nodes[0].y);
  applyGentleOrbitStep(nodes, { angleRad: GENTLE_ORBIT_RAD_PER_FRAME * 1000, draggingNodeId: 'drag' });
  const rA1 = Math.hypot(nodes[0].x, nodes[0].y);
  assert.ok(Math.abs(rA1 - rA0) < 1e-6, 'Orbit must preserve distance from centroid');
  assert.ok(nodes[0].y > 0, 'Unpinned node should advance in rotation');
  assert.equal(nodes[2].x, 0, 'Dragged node must stay paused');
  assert.equal(nodes[2].y, 50, 'Dragged node must stay paused');
  assert.equal(nodes[3].x, 0, 'Pinned node must stay fixed');
  assert.equal(nodes[3].y, -50, 'Pinned node must stay fixed');
});

test('KnowledgeGraphView exposes Circle toggle, Forces controls, persistence, and zero vis-network dependency', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(Boolean(pkg.dependencies?.['vis-network']), false, 'Must NOT install vis-network');
  assert.equal(Boolean(pkg.devDependencies?.['vis-network']), false, 'Must NOT install vis-network');

  const view = read('src/components/graph/KnowledgeGraphView.jsx');
  assert.ok(view.includes('◎ Circle'), 'Missing ◎ Circle button');
  assert.ok(view.includes('Toggle Obsidian-style circular cluster physics'), 'Missing exact tooltip');
  assert.ok(view.includes('Central Gravity'), 'Missing Central Gravity slider label');
  assert.ok(view.includes('Compact Constellation Dots'), 'Missing Compact Constellation Dots toggle');
  assert.ok(view.includes('Gentle Orbit'), 'Missing Gentle Orbit toggle');
  assert.ok(view.includes("fg.d3Force('radialGravity'"), 'Missing radialGravity force registration');
  assert.ok(view.includes("fg.d3Force('collide'"), 'Missing collide force registration');
});
