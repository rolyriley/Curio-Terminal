/**
 * Pure physics, preset snapshot/restore, zoom-fade, and orbit helpers
 * for Curio Terminal's Obsidian-style circular constellation mode.
 * Zero external dependencies so all behaviors are directly unit-testable in Node.
 */

export const CIRCLE_MODE_STORAGE_KEY = 'curio_graph_circle_mode';

export const DEFAULT_GRAPH_OPTS = {
  showSectors: true,
  showTags: true,
  showGhosts: true,
  showModels: true,
  showOrphans: true,
  showArrows: false,
  showLabels: true,
  repel: 380,
  distance: 125,
  centralGravity: 0,
  colorMode: 'sm2',
  compactDots: true,
  gentleOrbit: false,
};

export const CIRCLE_PRESET_FORCES = {
  repel: 190,
  distance: 52,
  centralGravity: 0.16,
};

export const CIRCLE_VELOCITY_DECAY = 0.30; // ~0.70 velocity retention per tick
export const DEFAULT_VELOCITY_DECAY = 0.40;
export const GENTLE_ORBIT_RAD_PER_FRAME = 0.00005;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function getSafeStorage(explicitStorage) {
  if (explicitStorage !== undefined) return explicitStorage;
  try {
    return globalThis?.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadCircleMode(storage) {
  const store = getSafeStorage(storage);
  if (!store || typeof store.getItem !== 'function') return false;
  try {
    const raw = store.getItem(CIRCLE_MODE_STORAGE_KEY);
    return raw === '1' || raw === 'true';
  } catch {
    return false;
  }
}

export function saveCircleMode(enabled, storage) {
  const store = getSafeStorage(storage);
  if (!store || typeof store.setItem !== 'function') return false;
  try {
    store.setItem(CIRCLE_MODE_STORAGE_KEY, enabled ? '1' : '0');
    return true;
  } catch {
    return false;
  }
}

export function snapshotForces(opts = {}) {
  const rawRepel = Number(opts.repel);
  const rawDistance = Number(opts.distance);
  const rawGravity = Number(opts.centralGravity);
  return {
    repel: Number.isFinite(rawRepel) ? clamp(rawRepel, 80, 900) : DEFAULT_GRAPH_OPTS.repel,
    distance: Number.isFinite(rawDistance) ? clamp(rawDistance, 30, 260) : DEFAULT_GRAPH_OPTS.distance,
    centralGravity: Number.isFinite(rawGravity) ? clamp(rawGravity, 0, 0.40) : DEFAULT_GRAPH_OPTS.centralGravity,
  };
}

export function enableCirclePreset(currentOpts = DEFAULT_GRAPH_OPTS) {
  const savedForces = snapshotForces(currentOpts);
  const nextOpts = {
    ...currentOpts,
    ...CIRCLE_PRESET_FORCES,
    compactDots: true,
  };
  return { nextOpts, savedForces };
}

export function disableCirclePreset(currentOpts = DEFAULT_GRAPH_OPTS, savedForces = null) {
  const restore = savedForces
    ? snapshotForces(savedForces)
    : {
      repel: DEFAULT_GRAPH_OPTS.repel,
      distance: DEFAULT_GRAPH_OPTS.distance,
      centralGravity: DEFAULT_GRAPH_OPTS.centralGravity,
    };
  return {
    ...currentOpts,
    ...restore,
  };
}

export function getGraphNodeRadius(node, { compactDots = false } = {}) {
  const deg = Math.max(0, Number(node?.degree) || 0);
  if (compactDots) {
    if (node?.type === 'sector') return 7.5 + Math.min(Math.sqrt(deg) * 2.6, 8.5);
    if (node?.type === 'model') return 6;
    if (node?.type === 'tag') return 3.5;
    if (node?.type === 'ghost') return 3.5;
    return 4.0 + Math.min(Math.sqrt(deg) * 1.9, 6.5);
  }
  if (node?.type === 'sector') return 11 + Math.min(deg * 1.0, 9);
  if (node?.type === 'model') return 9;
  if (node?.type === 'tag') return 5.5;
  if (node?.type === 'ghost') return 6;
  return 7 + Math.min(deg * 1.0, 8);
}

/**
 * Applies real per-node inward radial acceleration toward (centerX, centerY)
 * with a subtle extra pull for high-degree hubs and sector hubs so they naturally
 * anchor the center while leaf Curios settle around the outer circular disk.
 */
export function applyRadialGravityStep(
  nodes = [],
  {
    centralGravity = 0,
    alpha = 1,
    hubBoost = 0.55,
    centerX = 0,
    centerY = 0,
  } = {},
) {
  const g = Number(centralGravity) || 0;
  const a = Number(alpha);
  if (!Array.isArray(nodes) || nodes.length === 0 || g <= 0 || !Number.isFinite(a) || a <= 0) {
    return;
  }

  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i];
    if (!n || n.fx != null || n.fy != null) continue;
    const x = Number.isFinite(n.x) ? n.x : 0;
    const y = Number.isFinite(n.y) ? n.y : 0;
    const dx = x - centerX;
    const dy = y - centerY;
    const deg = Math.max(0, Number(n.degree) || 0);
    const hubFactor = 1
      + hubBoost * Math.min(1.5, Math.log1p(deg) / 2.2)
      + (n.type === 'sector' ? 0.18 : 0);
    const pull = g * hubFactor * a;
    n.vx = (Number.isFinite(n.vx) ? n.vx : 0) - dx * pull;
    n.vy = (Number.isFinite(n.vy) ? n.vy : 0) - dy * pull;
  }
}

export function createRadialGravityForce(initialGravity = 0, { hubBoost = 0.55 } = {}) {
  let nodes = [];
  let gravity = Math.max(0, Number(initialGravity) || 0);

  function force(alpha) {
    applyRadialGravityStep(nodes, { centralGravity: gravity, alpha, hubBoost });
  }

  force.initialize = (nextNodes) => {
    nodes = Array.isArray(nextNodes) ? nextNodes : [];
  };

  force.strength = (nextGravity) => {
    if (nextGravity === undefined) return gravity;
    gravity = Math.max(0, Number(nextGravity) || 0);
    return force;
  };

  return force;
}

/**
 * Separates overlapping or coincident nodes symmetrically while honoring pinned fx/fy nodes.
 * Uses deterministic golden-angle separation when two nodes share exact coordinates.
 */
export function applyOverlapAvoidanceStep(
  nodes = [],
  {
    radiusAccessor = (n) => getGraphNodeRadius(n, { compactDots: true }),
    padding = 8,
    strength = 0.85,
    iterations = 2,
  } = {},
) {
  if (!Array.isArray(nodes) || nodes.length < 2) return;
  const passes = nodes.length > 250 ? 1 : Math.max(1, Math.floor(iterations) || 1);
  const s = clamp(Number.isFinite(strength) ? strength : 0.85, 0, 1);
  const pad = Math.max(0, Number(padding) || 0);

  for (let pass = 0; pass < passes; pass += 1) {
    for (let i = 0; i < nodes.length; i += 1) {
      const a = nodes[i];
      if (!a) continue;
      const ax = Number.isFinite(a.x) ? a.x : 0;
      const ay = Number.isFinite(a.y) ? a.y : 0;
      const rA = Math.max(0, Number(radiusAccessor(a)) || 0);
      const aPinned = a.fx != null || a.fy != null;

      for (let j = i + 1; j < nodes.length; j += 1) {
        const b = nodes[j];
        if (!b) continue;
        const bPinned = b.fx != null || b.fy != null;
        if (aPinned && bPinned) continue;

        const bx = Number.isFinite(b.x) ? b.x : 0;
        const by = Number.isFinite(b.y) ? b.y : 0;
        const rB = Math.max(0, Number(radiusAccessor(b)) || 0);
        const minDist = rA + rB + pad;

        let dx = bx - ax;
        let dy = by - ay;
        let dist = Math.hypot(dx, dy);

        if (dist >= minDist) continue;

        const wasCoincident = dist < 1e-6;
        if (wasCoincident) {
          const angle = i * 2.39996 + j * 1.1;
          dx = Math.cos(angle);
          dy = Math.sin(angle);
          dist = 1;
        } else {
          dx /= dist;
          dy /= dist;
        }

        const overlap = (minDist - (wasCoincident ? 0 : dist)) * s;
        if (aPinned) {
          b.x = bx + dx * overlap;
          b.y = by + dy * overlap;
        } else if (bPinned) {
          a.x = ax - dx * overlap;
          a.y = ay - dy * overlap;
        } else {
          const half = overlap * 0.5;
          a.x = (Number.isFinite(a.x) ? a.x : ax) - dx * half;
          a.y = (Number.isFinite(a.y) ? a.y : ay) - dy * half;
          b.x = bx + dx * half;
          b.y = by + dy * half;
        }
      }
    }
  }
}

export function createCollisionForce({
  radiusAccessor = (n) => getGraphNodeRadius(n, { compactDots: true }),
  padding = 8,
  strength = 0.85,
  enabled = true,
} = {}) {
  let nodes = [];
  let isEnabled = Boolean(enabled);
  let pad = Math.max(0, Number(padding) || 0);
  let getR = radiusAccessor;

  function force() {
    if (!isEnabled) return;
    applyOverlapAvoidanceStep(nodes, { radiusAccessor: getR, padding: pad, strength });
  }

  force.initialize = (nextNodes) => {
    nodes = Array.isArray(nextNodes) ? nextNodes : [];
  };

  force.enabled = (next) => {
    if (next === undefined) return isEnabled;
    isEnabled = Boolean(next);
    return force;
  };

  force.padding = (nextPad) => {
    if (nextPad === undefined) return pad;
    pad = Math.max(0, Number(nextPad) || 0);
    return force;
  };

  force.radiusAccessor = (nextFn) => {
    if (nextFn === undefined) return getR;
    if (typeof nextFn === 'function') getR = nextFn;
    return force;
  };

  return force;
}

/**
 * Smoothly fades non-focused labels out when zoomed out in Compact Constellation mode
 * (fading out below ~0.85 scale for leaf Curios and revealing cleanly when zooming in).
 */
export function computeConstellationLabelAlpha({
  globalScale = 1,
  compactConstellation = false,
  forceVisible = false,
  isSector = false,
} = {}) {
  if (!compactConstellation || forceVisible) return 1;
  const s = Number.isFinite(globalScale) ? globalScale : 1;
  const fadeMin = isSector ? 0.55 : 0.85;
  const fadeMax = isSector ? 0.85 : 1.20;
  return clamp((s - fadeMin) / (fadeMax - fadeMin), 0, 1);
}

/**
 * Slowly rotates unpinned, non-dragged nodes around the current cluster centroid.
 */
export function applyGentleOrbitStep(
  nodes = [],
  { angleRad = GENTLE_ORBIT_RAD_PER_FRAME, draggingNodeId = null } = {},
) {
  if (!Array.isArray(nodes) || nodes.length === 0) return;
  const theta = Number(angleRad) || 0;
  if (theta === 0) return;

  let sumX = 0;
  let sumY = 0;
  let count = 0;
  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i];
    if (!n || !Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
    sumX += n.x;
    sumY += n.y;
    count += 1;
  }
  if (count === 0) return;

  const cx = sumX / count;
  const cy = sumY / count;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);

  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i];
    if (!n || n.fx != null || n.fy != null || n.id === draggingNodeId) continue;
    if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
    const dx = n.x - cx;
    const dy = n.y - cy;
    n.x = cx + dx * cos - dy * sin;
    n.y = cy + dx * sin + dy * cos;
  }
}
