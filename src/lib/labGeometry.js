/**
 * Pure geometry calculation helpers for the 3D Hologram Lab
 * (no Three.js or DOM imports so they run directly in Node tests).
 */

export const DEFAULT_BUILD_VOLUME = Object.freeze({ x: 256, y: 256, z: 256 });

const round2 = (n) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

/**
 * Checks whether a model's dimensions (mm) fit within the printer build envelope (mm).
 */
export function checkBuildEnvelope(dimensions, envelope = DEFAULT_BUILD_VOLUME) {
  const dims = dimensions && typeof dimensions === 'object' ? dimensions : { x: 0, y: 0, z: 0 };
  const env = envelope && typeof envelope === 'object' ? envelope : DEFAULT_BUILD_VOLUME;
  const ex = Math.max(1, Number(env.x) || DEFAULT_BUILD_VOLUME.x);
  const ey = Math.max(1, Number(env.y) || DEFAULT_BUILD_VOLUME.y);
  const ez = Math.max(1, Number(env.z) || DEFAULT_BUILD_VOLUME.z);

  const dx = Math.max(0, Number(dims.x) || 0);
  const dy = Math.max(0, Number(dims.y) || 0);
  const dz = Math.max(0, Number(dims.z) || 0);

  const overflow = {
    x: round2(Math.max(0, dx - ex)),
    y: round2(Math.max(0, dy - ey)),
    z: round2(Math.max(0, dz - ez)),
  };
  const exceededAxes = [];
  if (overflow.x > 0) exceededAxes.push('X');
  if (overflow.y > 0) exceededAxes.push('Y');
  if (overflow.z > 0) exceededAxes.push('Z');

  return {
    fits: exceededAxes.length === 0,
    exceededAxes,
    overflow,
  };
}

/**
 * Computes exact Euclidean distance and axis deltas between two 3D points (mm).
 */
export function measureDistanceMm(p1, p2) {
  if (!p1 || !p2) return { distanceMm: 0, dx: 0, dy: 0, dz: 0 };
  const dx = (Number(p2.x) || 0) - (Number(p1.x) || 0);
  const dy = (Number(p2.y) || 0) - (Number(p1.y) || 0);
  const dz = (Number(p2.z) || 0) - (Number(p1.z) || 0);
  const distanceMm = Math.hypot(dx, dy, dz);
  return {
    distanceMm: round2(distanceMm),
    dx: round2(Math.abs(dx)),
    dy: round2(Math.abs(dy)),
    dz: round2(Math.abs(dz)),
  };
}

/**
 * Maps a percentage slider (0..100) onto the world-space bounds along `axis`
 * with a small padding margin so 0% and 100% cleanly reveal/slice the full mesh.
 */
export function computeClipCoordinate(axis, percent, bounds) {
  const key = axis === 'x' || axis === 'z' ? axis : 'y';
  const clamped = Math.max(0, Math.min(100, Number.isFinite(Number(percent)) ? Number(percent) : 50));
  const minVal = Number(bounds?.min?.[key]);
  const maxVal = Number(bounds?.max?.[key]);
  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return 0;
  const span = Math.max(0.01, maxVal - minVal);
  const pad = Math.max(0.5, span * 0.02);
  const lo = minVal - pad;
  const hi = maxVal + pad;
  return round2(lo + (clamped / 100) * (hi - lo));
}
