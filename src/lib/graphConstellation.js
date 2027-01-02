/**
 * Pure physics, preset snapshot/restore, zoom-fade, and orbit helpers
 * for Curio Terminal's Obsidian-style circular constellation mode.
 * Zero external dependencies so all behaviors are directly unit-testable in Node.
 */

export const CIRCLE_MODE_STORAGE_KEY = 'curio_graph_circle_mode';
export const GRAPH_VIEW_PREFS_KEY = 'curio_graph_view_prefs_v1';

export const DEFAULT_GRAPH_VIEW_PREFS = Object.freeze({
  clockMode: false,
  orbitEnabled: false,
  orbitSpeed: 0.00015,
  breathingGlow: null, // null => ON in Dark/Amber, OFF in Daylight
  rightClickRepel: false,
});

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

export function loadGraphViewPrefs(storage) {
  const store = getSafeStorage(storage);
  if (!store || typeof store.getItem !== 'function') return { ...DEFAULT_GRAPH_VIEW_PREFS };
  try {
    const raw = store.getItem(GRAPH_VIEW_PREFS_KEY);
    if (!raw) return { ...DEFAULT_GRAPH_VIEW_PREFS };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_GRAPH_VIEW_PREFS };
    const rawSpeed = Number(parsed.orbitSpeed);
    return {
      clockMode: Boolean(parsed.clockMode),
      orbitEnabled: Boolean(parsed.orbitEnabled),
      orbitSpeed: Number.isFinite(rawSpeed) ? clamp(rawSpeed, 0, 0.001) : DEFAULT_GRAPH_VIEW_PREFS.orbitSpeed,
      breathingGlow: typeof parsed.breathingGlow === 'boolean' ? parsed.breathingGlow : null,
      rightClickRepel: Boolean(parsed.rightClickRepel),
    };
  } catch {
    return { ...DEFAULT_GRAPH_VIEW_PREFS };
  }
}

export function saveGraphViewPrefs(prefs, storage) {
  const store = getSafeStorage(storage);
  if (!store || typeof store.setItem !== 'function') return false;
  try {
    const safePrefs = {
      clockMode: Boolean(prefs?.clockMode),
      orbitEnabled: Boolean(prefs?.orbitEnabled),
      orbitSpeed: Number.isFinite(Number(prefs?.orbitSpeed)) ? clamp(Number(prefs.orbitSpeed), 0, 0.001) : DEFAULT_GRAPH_VIEW_PREFS.orbitSpeed,
      breathingGlow: typeof prefs?.breathingGlow === 'boolean' ? prefs.breathingGlow : null,
      rightClickRepel: Boolean(prefs?.rightClickRepel),
    };
    store.setItem(GRAPH_VIEW_PREFS_KEY, JSON.stringify(safePrefs));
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
  const tier = Number(node?.tier);
  if (compactDots) {
    if (node?.type === 'sector') return 7.5 + Math.min(Math.sqrt(deg) * 2.6, 8.5);
    if (node?.type === 'model') return 6;
    if (node?.type === 'tag') return 3.5;
    if (node?.type === 'ghost') return 3.5;
    const tierAdj = tier === 1 ? 2.2 : tier === 3 ? -1.0 : 0;
    return Math.max(3.2, 4.0 + Math.min(Math.sqrt(deg) * 1.9, 6.5) + tierAdj);
  }
  if (node?.type === 'sector') return 11 + Math.min(deg * 1.0, 9);
  if (node?.type === 'model') return 9;
  if (node?.type === 'tag') return 5.5;
  if (node?.type === 'ghost') return 6;
  const tierAdj = tier === 1 ? 1.5 : tier === 3 ? -0.8 : 0;
  return Math.max(5.5, 7 + Math.min(deg * 1.0, 8) + tierAdj);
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

/**
 * Computes world-space bounding box, centroid, span, and analog clock diameter
 * sized cleanly over the visible graph (`Math.max(180, span * 1.12 + 28)`).
 */
export function computeGraphBounds(nodes = []) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let count = 0;

  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i];
    if (!n || !Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
    if (n.x < minX) minX = n.x;
    if (n.x > maxX) maxX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.y > maxY) maxY = n.y;
    count += 1;
  }

  if (count === 0) {
    return { cx: 0, cy: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, span: 0, clockDiameter: 180 };
  }

  const width = maxX - minX;
  const height = maxY - minY;
  const span = Math.max(width, height);
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  return {
    cx,
    cy,
    minX,
    maxX,
    minY,
    maxY,
    span,
    clockDiameter: Math.max(180, span * 1.12 + 28),
  };
}

/**
 * Pushes nearby unpinned nodes smoothly outward from a world-space cursor point
 * using quadratic distance falloff inside `radius` (default 360px).
 */
export function applyRightClickRepelStep(
  nodes = [],
  {
    worldX = 0,
    worldY = 0,
    radius = 360,
    strength = 18,
    dtScale = 1,
  } = {},
) {
  if (!Array.isArray(nodes) || nodes.length === 0 || radius <= 0 || strength <= 0) return;
  const scale = clamp(Number.isFinite(dtScale) ? dtScale : 1, 0.2, 3);

  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i];
    if (!n || n.fx != null || n.fy != null) continue;
    if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;

    let dx = n.x - worldX;
    let dy = n.y - worldY;
    let dist = Math.hypot(dx, dy);
    if (dist >= radius) continue;

    if (dist < 1e-4) {
      const a = i * 2.39996;
      dx = Math.cos(a);
      dy = Math.sin(a);
      dist = 1;
    } else {
      dx /= dist;
      dy /= dist;
    }

    const t = 1 - Math.min(1, dist / radius);
    const push = strength * t * t * scale;
    n.x += dx * push;
    n.y += dy * push;
    n.vx = (Number.isFinite(n.vx) ? n.vx : 0) + dx * push * 0.25;
    n.vy = (Number.isFinite(n.vy) ? n.vy : 0) + dy * push * 0.25;
  }
}

const ROMAN_NUMERALS = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];

/**
 * Draws a live analog Roman-numeral clock (`I`–`XII`) with hour, minute, and
 * millisecond-smooth second hands centered over the graph bounding box.
 * Zero React state churn — called purely from ForceGraph2D's `onRenderFramePost`.
 */
export function drawAnalogClockOverlay(
  ctx,
  {
    cx = 0,
    cy = 0,
    radius = 120,
    globalScale = 1,
    date = new Date(),
    theme = 'default',
  } = {},
) {
  if (!ctx || !Number.isFinite(radius) || radius <= 0) return;

  const isDaylight = theme === 'daylight';
  const isAmber = theme === 'amber';
  const palette = isDaylight
    ? {
      face: 'rgba(255, 255, 255, 0.22)',
      outerRing: 'rgba(15, 23, 42, 0.72)',
      innerRing: 'rgba(79, 70, 229, 0.42)',
      tickMajor: 'rgba(15, 23, 42, 0.85)',
      tickMinor: 'rgba(51, 65, 85, 0.42)',
      numeral: '#0f172a',
      hourHand: '#0f172a',
      minuteHand: '#334155',
      secondHand: '#4f46e5',
      pin: '#4f46e5',
      pinRing: '#ffffff',
    }
    : isAmber
      ? {
        face: 'rgba(24, 16, 10, 0.18)',
        outerRing: 'rgba(251, 191, 36, 0.65)',
        innerRing: 'rgba(245, 158, 11, 0.35)',
        tickMajor: 'rgba(253, 230, 138, 0.90)',
        tickMinor: 'rgba(217, 119, 6, 0.42)',
        numeral: '#fde68a',
        hourHand: '#fef3c7',
        minuteHand: '#fbbf24',
        secondHand: '#f97316',
        pin: '#fbbf24',
        pinRing: '#120d08',
      }
      : {
        face: 'rgba(14, 14, 24, 0.22)',
        outerRing: 'rgba(34, 211, 238, 0.60)',
        innerRing: 'rgba(139, 92, 246, 0.42)',
        tickMajor: 'rgba(226, 232, 240, 0.88)',
        tickMinor: 'rgba(148, 163, 184, 0.40)',
        numeral: '#e2e8f0',
        hourHand: '#f8fafc',
        minuteHand: '#67e8f9',
        secondHand: '#eab308',
        pin: '#22d3ee',
        pinRing: '#09090f',
      };

  const s = Math.max(0.35, globalScale || 1);
  const strokeUnit = Math.max(0.6, 1.4 / s);

  ctx.save();
  ctx.translate(cx, cy);

  // Subtle translucent dial backing
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = palette.face;
  ctx.fill();

  // Double bezel rings
  ctx.lineWidth = strokeUnit * 1.8;
  ctx.strokeStyle = palette.outerRing;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.93, 0, Math.PI * 2);
  ctx.lineWidth = strokeUnit * 0.85;
  ctx.strokeStyle = palette.innerRing;
  ctx.stroke();

  // 60 dial ticks
  for (let i = 0; i < 60; i += 1) {
    const a = (i * Math.PI) / 30 - Math.PI / 2;
    const isMajor = i % 5 === 0;
    const r0 = radius * (isMajor ? 0.85 : 0.89);
    const r1 = radius * 0.93;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    ctx.strokeStyle = isMajor ? palette.tickMajor : palette.tickMinor;
    ctx.lineWidth = strokeUnit * (isMajor ? 1.5 : 0.7);
    ctx.stroke();
  }

  // Roman numerals I–XII
  const fontPx = Math.max(8, Math.min(26, radius * 0.115));
  ctx.font = `700 ${fontPx}px Georgia, "Times New Roman", serif`;
  ctx.fillStyle = palette.numeral;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const numR = radius * 0.75;
  for (let i = 0; i < 12; i += 1) {
    const a = (i * Math.PI) / 6 - Math.PI / 2;
    ctx.fillText(ROMAN_NUMERALS[i], Math.cos(a) * numR, Math.sin(a) * numR);
  }

  // Time angles (millisecond-smooth second hand)
  const ms = date.getMilliseconds();
  const sec = date.getSeconds() + ms / 1000;
  const min = date.getMinutes() + sec / 60;
  const hr = (date.getHours() % 12) + min / 60;

  const drawHand = (angle, length, width, color, tail = 0) => {
    ctx.save();
    ctx.rotate(angle - Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(-tail, 0);
    ctx.lineTo(length, 0);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
  };

  drawHand((hr * Math.PI) / 6, radius * 0.46, strokeUnit * 3.4, palette.hourHand, radius * 0.08);
  drawHand((min * Math.PI) / 30, radius * 0.66, strokeUnit * 2.3, palette.minuteHand, radius * 0.10);
  drawHand((sec * Math.PI) / 30, radius * 0.78, strokeUnit * 1.2, palette.secondHand, radius * 0.16);

  // Center jewel pin
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(3, strokeUnit * 3.2), 0, Math.PI * 2);
  ctx.fillStyle = palette.pin;
  ctx.fill();
  ctx.lineWidth = strokeUnit * 1.1;
  ctx.strokeStyle = palette.pinRing;
  ctx.stroke();

  ctx.restore();
}

export const GRAPH_PREFS_STORAGE_KEY = 'curio_graph_prefs_v1';
export const GRAPH_COLOR_MODES = Object.freeze(['subject', 'sm2', 'recency']);

export const DEFAULT_GRAPH_PREFS = Object.freeze({
  showSectors: true,
  showTags: true,
  showGhosts: true,
  showModels: true,
  showOrphans: true,
  showArrows: false,
  showLabels: true,
  colorMode: 'sm2',
  repel: 380,
  distance: 125,
  centralGravity: 0,
  circleMode: false,
  compactDots: true,
  clockMode: false,
  orbitEnabled: false,
  orbitSpeed: 0.00015,
  breathingGlow: null,
  rightClickRepel: false,
  preCircleSnapshot: null,
  updatedAt: 0,
});

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeSnapshot(rawSnap) {
  if (!isPlainObject(rawSnap)) return null;
  const normalized = snapshotForces({
    repel: rawSnap.repel ?? rawSnap.repulsion,
    distance: rawSnap.distance ?? rawSnap.linkDistance,
    centralGravity: rawSnap.centralGravity,
  });
  return normalized;
}

/**
 * Normalizes any partial, legacy, or cloud graph preferences object into a
 * complete, clamped, JSON-safe object matching DEFAULT_GRAPH_PREFS.
 */
export function normalizeGraphPrefs(raw) {
  const src = isPlainObject(raw) ? raw : {};
  const boolOrDefault = (key, fallback) => (typeof src[key] === 'boolean' ? src[key] : fallback);
  const rawRepel = src.repel ?? src.repulsion;
  const rawDistance = src.distance ?? src.linkDistance;
  const rawGravity = src.centralGravity;
  const rawOrbitSpeed = src.orbitSpeed;
  const rawUpdatedAt = Number(src.updatedAt);

  const repelNum = Number(rawRepel);
  const distanceNum = Number(rawDistance);
  const gravityNum = Number(rawGravity);
  const speedNum = Number(rawOrbitSpeed);

  const orbitEnabled = typeof src.orbitEnabled === 'boolean'
    ? src.orbitEnabled
    : (typeof src.gentleOrbit === 'boolean' ? src.gentleOrbit : DEFAULT_GRAPH_PREFS.orbitEnabled);

  return {
    showSectors: boolOrDefault('showSectors', DEFAULT_GRAPH_PREFS.showSectors),
    showTags: boolOrDefault('showTags', DEFAULT_GRAPH_PREFS.showTags),
    showGhosts: boolOrDefault('showGhosts', DEFAULT_GRAPH_PREFS.showGhosts),
    showModels: boolOrDefault('showModels', DEFAULT_GRAPH_PREFS.showModels),
    showOrphans: boolOrDefault('showOrphans', DEFAULT_GRAPH_PREFS.showOrphans),
    showArrows: boolOrDefault('showArrows', DEFAULT_GRAPH_PREFS.showArrows),
    showLabels: boolOrDefault('showLabels', DEFAULT_GRAPH_PREFS.showLabels),
    colorMode: GRAPH_COLOR_MODES.includes(src.colorMode) ? src.colorMode : DEFAULT_GRAPH_PREFS.colorMode,
    repel: Number.isFinite(repelNum) ? clamp(repelNum, 80, 900) : DEFAULT_GRAPH_PREFS.repel,
    distance: Number.isFinite(distanceNum) ? clamp(distanceNum, 30, 260) : DEFAULT_GRAPH_PREFS.distance,
    centralGravity: Number.isFinite(gravityNum) ? clamp(gravityNum, 0, 0.40) : DEFAULT_GRAPH_PREFS.centralGravity,
    circleMode: boolOrDefault('circleMode', DEFAULT_GRAPH_PREFS.circleMode),
    compactDots: boolOrDefault('compactDots', DEFAULT_GRAPH_PREFS.compactDots),
    clockMode: boolOrDefault('clockMode', DEFAULT_GRAPH_PREFS.clockMode),
    orbitEnabled,
    orbitSpeed: Number.isFinite(speedNum) ? clamp(speedNum, 0, 0.001) : DEFAULT_GRAPH_PREFS.orbitSpeed,
    breathingGlow: typeof src.breathingGlow === 'boolean' ? src.breathingGlow : null,
    rightClickRepel: boolOrDefault('rightClickRepel', DEFAULT_GRAPH_PREFS.rightClickRepel),
    preCircleSnapshot: normalizeSnapshot(src.preCircleSnapshot ?? src.savedForces),
    updatedAt: Number.isFinite(rawUpdatedAt) && rawUpdatedAt >= 0 ? Math.floor(rawUpdatedAt) : 0,
  };
}

export function toFirestoreGraphPrefs(prefs) {
  return normalizeGraphPrefs(prefs);
}

/**
 * Loads unified Knowledge Graph prefs synchronously from `curio_graph_prefs_v1`.
 * Performs a safe one-time read from legacy `curio_graph_circle_mode` and
 * `curio_graph_view_prefs_v1` only when the unified key is absent.
 */
export function loadGraphPrefs(storage) {
  const store = getSafeStorage(storage);
  if (!store || typeof store.getItem !== 'function') return { ...DEFAULT_GRAPH_PREFS };

  try {
    const raw = store.getItem(GRAPH_PREFS_STORAGE_KEY);
    if (raw !== null && raw !== undefined) {
      const parsed = JSON.parse(raw);
      if (!isPlainObject(parsed)) return { ...DEFAULT_GRAPH_PREFS };
      return normalizeGraphPrefs(parsed);
    }
  } catch {
    return { ...DEFAULT_GRAPH_PREFS };
  }

  // One-time fallback migration from legacy keys (keeps updatedAt: 0 so newer cloud prefs win)
  const legacyCircle = loadCircleMode(store);
  const legacyView = loadGraphViewPrefs(store);
  if (!legacyCircle) {
    return normalizeGraphPrefs({
      ...DEFAULT_GRAPH_PREFS,
      ...legacyView,
      updatedAt: 0,
    });
  }
  return normalizeGraphPrefs({
    ...DEFAULT_GRAPH_PREFS,
    ...legacyView,
    ...CIRCLE_PRESET_FORCES,
    circleMode: true,
    compactDots: true,
    preCircleSnapshot: snapshotForces(DEFAULT_GRAPH_PREFS),
    updatedAt: 0,
  });
}

export function saveGraphPrefs(prefs, storage) {
  const store = getSafeStorage(storage);
  if (!store || typeof store.setItem !== 'function') return false;
  try {
    store.setItem(GRAPH_PREFS_STORAGE_KEY, JSON.stringify(toFirestoreGraphPrefs(prefs)));
    return true;
  } catch {
    return false;
  }
}

export function shouldApplyCloudGraphPrefs(localPrefs, cloudPrefs) {
  if (!isPlainObject(cloudPrefs)) return false;
  const cloudTs = Number(cloudPrefs.updatedAt);
  const localTs = Number(localPrefs?.updatedAt || 0);
  return Number.isFinite(cloudTs) && cloudTs > (Number.isFinite(localTs) ? localTs : 0);
}

/**
 * Explicit Circle Mode toggle transition (ONLY invoked by user click handler,
 * never inside mount-time effects). Snapshots & restores custom slider values.
 */
export function toggleCircleModePrefs(currentPrefs, nowMs = Date.now()) {
  const cur = normalizeGraphPrefs(currentPrefs);
  const ts = Number.isFinite(Number(nowMs)) && Number(nowMs) >= 0 ? Math.floor(Number(nowMs)) : Date.now();
  if (!cur.circleMode) {
    return normalizeGraphPrefs({
      ...cur,
      ...CIRCLE_PRESET_FORCES,
      circleMode: true,
      compactDots: true,
      preCircleSnapshot: snapshotForces(cur),
      updatedAt: ts,
    });
  }
  const restore = cur.preCircleSnapshot
    ? snapshotForces(cur.preCircleSnapshot)
    : {
      repel: DEFAULT_GRAPH_PREFS.repel,
      distance: DEFAULT_GRAPH_PREFS.distance,
      centralGravity: DEFAULT_GRAPH_PREFS.centralGravity,
    };
  return normalizeGraphPrefs({
    ...cur,
    ...restore,
    circleMode: false,
    preCircleSnapshot: null,
    updatedAt: ts,
  });
}
