/**
 * Pure DOM-free triangle mesh open-edge / non-manifold detector for STL & GLB geometries.
 * Welds vertices by quantized grid key and counts undirected edge incidence:
 *   count === 1 -> open boundary edge (hole)
 *   count > 2   -> non-manifold edge
 */

function quantize(v, invTol) {
  return Math.round((Number.isFinite(v) ? v : 0) * invTol);
}

function vertexKey(x, y, z, invTol) {
  return `${quantize(x, invTol)},${quantize(y, invTol)},${quantize(z, invTol)}`;
}

export function detectOpenEdges(positionArray, indexArray = null, tolerance = 1e-4) {
  if (!positionArray || positionArray.length < 9) {
    return {
      openEdgeCount: 0,
      boundaryEdgeCount: 0,
      nonManifoldEdgeCount: 0,
      isWatertight: true,
      segmentPositions: new Float32Array(0),
    };
  }

  const invTol = 1 / Math.max(1e-7, Number(tolerance) || 1e-4);
  const edgeMap = new Map();

  const readVert = (idx) => {
    const o = idx * 3;
    return [positionArray[o], positionArray[o + 1], positionArray[o + 2]];
  };

  const addEdge = (aIdx, bIdx) => {
    const a = readVert(aIdx);
    const b = readVert(bIdx);
    const ka = vertexKey(a[0], a[1], a[2], invTol);
    const kb = vertexKey(b[0], b[1], b[2], invTol);
    if (ka === kb) return; // degenerate zero-length edge
    const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
    const existing = edgeMap.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      edgeMap.set(key, { count: 1, a, b });
    }
  };

  const triCount = indexArray
    ? Math.floor(indexArray.length / 3)
    : Math.floor(positionArray.length / 9);

  for (let t = 0; t < triCount; t += 1) {
    const i0 = indexArray ? indexArray[t * 3] : t * 3;
    const i1 = indexArray ? indexArray[t * 3 + 1] : t * 3 + 1;
    const i2 = indexArray ? indexArray[t * 3 + 2] : t * 3 + 2;
    addEdge(i0, i1);
    addEdge(i1, i2);
    addEdge(i2, i0);
  }

  let boundaryEdgeCount = 0;
  let nonManifoldEdgeCount = 0;
  const segments = [];

  for (const edge of edgeMap.values()) {
    if (edge.count === 1) {
      boundaryEdgeCount += 1;
      segments.push(edge.a[0], edge.a[1], edge.a[2], edge.b[0], edge.b[1], edge.b[2]);
    } else if (edge.count > 2) {
      nonManifoldEdgeCount += 1;
      segments.push(edge.a[0], edge.a[1], edge.a[2], edge.b[0], edge.b[1], edge.b[2]);
    }
  }

  const openEdgeCount = boundaryEdgeCount + nonManifoldEdgeCount;
  return {
    openEdgeCount,
    boundaryEdgeCount,
    nonManifoldEdgeCount,
    isWatertight: openEdgeCount === 0,
    segmentPositions: new Float32Array(segments),
  };
}
