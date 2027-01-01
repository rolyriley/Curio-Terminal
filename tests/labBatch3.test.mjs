import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BUILD_VOLUME,
  checkBuildEnvelope,
  measureDistanceMm,
  computeClipCoordinate,
} from '../src/lib/labGeometry.js';

test('DEFAULT_BUILD_VOLUME is 256 x 256 x 256 mm', () => {
  assert.deepEqual(DEFAULT_BUILD_VOLUME, { x: 256, y: 256, z: 256 });
});

test('checkBuildEnvelope detects fits and overflow per axis', () => {
  const fit = checkBuildEnvelope({ x: 40, y: 22, z: 24 });
  assert.deepEqual(fit, { fits: true, exceededAxes: [], overflow: { x: 0, y: 0, z: 0 } });

  const exact = checkBuildEnvelope({ x: 256, y: 256, z: 256 }, DEFAULT_BUILD_VOLUME);
  assert.equal(exact.fits, true);

  const over = checkBuildEnvelope({ x: 300, y: 200, z: 260.5 }, { x: 256, y: 256, z: 256 });
  assert.equal(over.fits, false);
  assert.deepEqual(over.exceededAxes, ['X', 'Z']);
  assert.deepEqual(over.overflow, { x: 44, y: 0, z: 4.5 });
});

test('measureDistanceMm computes exact 3D Euclidean distance and axis deltas', () => {
  const res = measureDistanceMm({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 12 });
  assert.deepEqual(res, { distanceMm: 13, dx: 3, dy: 4, dz: 12 });

  const neg = measureDistanceMm({ x: 10.5, y: 5, z: -2 }, { x: 7.5, y: 1, z: -2 });
  assert.deepEqual(neg, { distanceMm: 5, dx: 3, dy: 4, dz: 0 });
});

test('computeClipCoordinate maps 0..100 percent across padded bounds', () => {
  const bounds = { min: { x: -20, y: 0, z: -12 }, max: { x: 20, y: 50, z: 12 } };
  const midY = computeClipCoordinate('y', 50, bounds);
  const lowY = computeClipCoordinate('y', 0, bounds);
  const highY = computeClipCoordinate('y', 100, bounds);
  assert.equal(midY, 25);
  assert.ok(lowY < 0);
  assert.ok(highY > 50);

  // Clamps out-of-range inputs
  assert.equal(computeClipCoordinate('x', -20, bounds), computeClipCoordinate('x', 0, bounds));
  assert.equal(computeClipCoordinate('x', 150, bounds), computeClipCoordinate('x', 100, bounds));
});
