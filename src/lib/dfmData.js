/**
 * 0.6 mm DFM Print-Test Log schema, Fastener/Bearing pocket charts,
 * editable nozzle XY-compensation presets, and 3D Spatial Pin normalization.
 * Never allows base64 images or STL/GLB binaries into Firestore payloads.
 */

export const DFM_FILAMENTS = ['PLA', 'PETG', 'PETG-CF', 'ABS', 'ASA', 'TPU', 'Custom'];
export const DFM_FIT_VERDICTS = ['Too Tight', 'Press Fit', 'Clean Slip', 'Too Loose'];

export const FASTENER_POCKET_CHART = Object.freeze([
  { size: 'M2', closeClearance: 2.2, freeClearance: 2.4, tapHole: 1.6, counterboreDia: 4.4, counterboreDepth: 2.2, heatSetBore: 3.2 },
  { size: 'M2.5', closeClearance: 2.7, freeClearance: 2.9, tapHole: 2.05, counterboreDia: 5.4, counterboreDepth: 2.7, heatSetBore: 3.6 },
  { size: 'M3', closeClearance: 3.2, freeClearance: 3.4, tapHole: 2.5, counterboreDia: 6.2, counterboreDepth: 3.2, heatSetBore: 4.0 },
  { size: 'M4', closeClearance: 4.3, freeClearance: 4.5, tapHole: 3.3, counterboreDia: 8.0, counterboreDepth: 4.2, heatSetBore: 5.6 },
  { size: 'M5', closeClearance: 5.3, freeClearance: 5.5, tapHole: 4.2, counterboreDia: 9.5, counterboreDepth: 5.2, heatSetBore: 6.4 },
  { size: 'M6', closeClearance: 6.4, freeClearance: 6.6, tapHole: 5.0, counterboreDia: 11.0, counterboreDepth: 6.2, heatSetBore: 8.0 },
]);

export const BEARING_POCKET_CHART = Object.freeze([
  { bearing: '684ZZ', id: 4, od: 9, width: 4, pressOd: 8.95, slipOd: 9.25 },
  { bearing: 'MR105', id: 5, od: 10, width: 4, pressOd: 9.95, slipOd: 10.25 },
  { bearing: '625ZZ', id: 5, od: 16, width: 5, pressOd: 15.95, slipOd: 16.25 },
  { bearing: '608', id: 8, od: 22, width: 7, pressOd: 21.95, slipOd: 22.30 },
  { bearing: '6700ZZ', id: 10, od: 15, width: 4, pressOd: 14.95, slipOd: 15.25 },
  { bearing: '6805', id: 25, od: 37, width: 7, pressOd: 36.95, slipOd: 37.35 },
]);

export const DEFAULT_NOZZLE_PRESETS = Object.freeze([
  { id: 'n06-pla', label: '0.6mm PLA Standard', nozzleMm: 0.6, layerHeightMm: 0.28, xyHoleCompMm: 0.15, xyContourCompMm: -0.05 },
  { id: 'n06-petg', label: '0.6mm PETG Structural', nozzleMm: 0.6, layerHeightMm: 0.24, xyHoleCompMm: 0.20, xyContourCompMm: -0.06 },
  { id: 'n06-petgcf', label: '0.6mm PETG-CF Stiff', nozzleMm: 0.6, layerHeightMm: 0.24, xyHoleCompMm: 0.12, xyContourCompMm: -0.04 },
]);

function stripDataUrl(val) {
  const s = String(val || '');
  return /^data:/i.test(s) ? '' : s;
}

export function normalizeDfmLog(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  if (!id) return null;
  return {
    id,
    project: String(raw.project || 'Untitled Part').trim().slice(0, 80) || 'Untitled Part',
    revision: String(raw.revision || 'Rev 1').trim().slice(0, 24) || 'Rev 1',
    filament: String(raw.filament || 'PETG').trim().slice(0, 32) || 'PETG',
    nozzleMm: Number.isFinite(Number(raw.nozzleMm)) && Number(raw.nozzleMm) > 0 ? Number(raw.nozzleMm) : 0.6,
    layerHeightMm: Number.isFinite(Number(raw.layerHeightMm)) && Number(raw.layerHeightMm) > 0 ? Number(raw.layerHeightMm) : 0.24,
    clearanceMm: Number.isFinite(Number(raw.clearanceMm)) ? Number(raw.clearanceMm) : 0.3,
    wallsInfill: String(raw.wallsInfill || '4 walls / 30% gyroid').trim().slice(0, 64),
    orientation: String(raw.orientation || 'Flat on Z').trim().slice(0, 64),
    fitVerdict: DFM_FIT_VERDICTS.includes(raw.fitVerdict) ? raw.fitVerdict : 'Clean Slip',
    notes: stripDataUrl(raw.notes).trim().slice(0, 1200),
    modelName: String(raw.modelName || '').trim().slice(0, 120),
    createdAt: Number(raw.createdAt) || Date.now(),
  };
}

export function toFirestoreDfmLog(item) {
  const n = normalizeDfmLog(item);
  if (!n) return {};
  // Explicitly omit any snapshot/image/binary properties.
  return {
    project: n.project,
    revision: n.revision,
    filament: n.filament,
    nozzleMm: n.nozzleMm,
    layerHeightMm: n.layerHeightMm,
    clearanceMm: n.clearanceMm,
    wallsInfill: n.wallsInfill,
    orientation: n.orientation,
    fitVerdict: n.fitVerdict,
    notes: n.notes,
    modelName: n.modelName,
    createdAt: n.createdAt,
  };
}

export function normalizeSpatialPin(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  if (!id) return null;
  const round2 = (n) => Math.round((Number.isFinite(Number(n)) ? Number(n) : 0) * 100) / 100;
  return {
    id,
    modelName: String(raw.modelName || '').trim().slice(0, 120),
    number: Math.max(1, Math.round(Number(raw.number) || 1)),
    x: round2(raw.x),
    y: round2(raw.y),
    z: round2(raw.z),
    note: stripDataUrl(raw.note).trim().slice(0, 280) || 'Annotation pin',
    dfmLogId: raw.dfmLogId ? String(raw.dfmLogId) : null,
    createdAt: Number(raw.createdAt) || Date.now(),
  };
}

export function toFirestoreSpatialPin(item) {
  const n = normalizeSpatialPin(item);
  if (!n) return {};
  return {
    modelName: n.modelName,
    number: n.number,
    x: n.x,
    y: n.y,
    z: n.z,
    note: n.note,
    dfmLogId: n.dfmLogId,
    createdAt: n.createdAt,
  };
}
