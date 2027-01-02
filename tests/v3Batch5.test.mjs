import test from 'node:test';
import assert from 'node:assert/strict';
import { detectOpenEdges } from '../src/lib/stlTopology.js';
import {
  FASTENER_POCKET_CHART,
  BEARING_POCKET_CHART,
  DEFAULT_NOZZLE_PRESETS,
  toFirestoreDfmLog,
  normalizeSpatialPin,
} from '../src/lib/dfmData.js';

function buildBoxPositions(skipLastFace = false) {
  const v = [
    [0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0],
    [0, 0, 10], [10, 0, 10], [10, 10, 10], [0, 10, 10],
  ];
  const faces = [
    [0, 2, 1], [0, 3, 2],
    [4, 5, 6], [4, 6, 7],
    [0, 1, 5], [0, 5, 4],
    [2, 3, 7], [2, 7, 6],
    [0, 4, 7], [0, 7, 3],
    [1, 2, 6], [1, 6, 5],
  ];
  const used = skipLastFace ? faces.slice(0, 10) : faces;
  const arr = [];
  for (const [a, b, c] of used) {
    arr.push(...v[a], ...v[b], ...v[c]);
  }
  return new Float32Array(arr);
}

test('Batch 5: detectOpenEdges identifies watertight vs open STL meshes', () => {
  const closed = detectOpenEdges(buildBoxPositions(false));
  assert.equal(closed.isWatertight, true);
  assert.equal(closed.openEdgeCount, 0);
  assert.equal(closed.segmentPositions.length, 0);

  const open = detectOpenEdges(buildBoxPositions(true));
  assert.equal(open.isWatertight, false);
  assert.equal(open.boundaryEdgeCount, 4);
  assert.equal(open.openEdgeCount, 4);
  assert.equal(open.segmentPositions.length, 4 * 6);
});

test('Batch 5: DFM helpers strip base64/binary fields and expose fastener/bearing charts', () => {
  const fsDoc = toFirestoreDfmLog({
    id: 'dfm1',
    project: 'Cycloidal Housing',
    filament: 'PETG-CF',
    nozzleMm: 0.6,
    clearanceMm: 0.25,
    fitVerdict: 'Clean Slip',
    notes: 'data:image/png;base64,ABCDEF',
    snapshotDataUrl: 'data:image/png;base64,XYZ',
  });
  assert.equal(fsDoc.notes, '');
  assert.equal('snapshotDataUrl' in fsDoc, false);

  assert.ok(FASTENER_POCKET_CHART.some((r) => r.size === 'M3' && r.heatSetBore > 3));
  assert.ok(BEARING_POCKET_CHART.some((b) => b.bearing === '608' && b.od === 22));
  assert.ok(BEARING_POCKET_CHART.some((b) => b.bearing === '6805' && b.od === 37));
  assert.ok(DEFAULT_NOZZLE_PRESETS.every((p) => p.nozzleMm === 0.6));

  const pin = normalizeSpatialPin({ id: 'p1', modelName: 'arm.stl', x: 1.234, y: 5.678, z: 9.1, note: '0.35mm slip' });
  assert.equal(pin.x, 1.23);
  assert.equal(pin.y, 5.68);
});
