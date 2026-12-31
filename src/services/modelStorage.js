/**
 * Local per-device IndexedDB storage for 3D CAD binaries (.stl, .glb, .gltf).
 * Only lightweight `modelRef` metadata syncs to Firestore inside the Curio doc.
 */
import { uid } from '../lib/schema.js';

const DB_NAME = 'curio-terminal-models-v1';
const STORE_NAME = 'models';
const VALID_FORMATS = ['stl', 'glb', 'gltf'];

function openDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB.'));
  });
}

function txRun(mode, fn) {
  return openDB().then(
    (db) => new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const store = tx.objectStore(STORE_NAME);
      const req = fn(store);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB request failed.'));
      tx.oncomplete = () => db.close();
      tx.onerror = () => { db.close(); reject(tx.error || new Error('IndexedDB tx failed.')); };
    }),
  );
}

export function detectModelFormat(fileName) {
  const ext = String(fileName || '').split('.').pop().toLowerCase();
  return VALID_FORMATS.includes(ext) ? ext : null;
}

export function toModelRef(record) {
  if (!record) return null;
  return {
    id: record.id,
    name: record.name,
    format: record.format,
    sizeBytes: record.sizeBytes || 0,
    storage: 'local',
    addedAt: record.addedAt || Date.now(),
    ...(record.meta ? { meta: record.meta } : {}),
  };
}

export async function saveModelBuffer({ id, name, format, buffer, meta = null }) {
  const cleanFmt = String(format || '').toLowerCase();
  if (!VALID_FORMATS.includes(cleanFmt)) {
    throw new Error('Unsupported format. Use .stl, .glb, or .gltf.');
  }
  const record = {
    id: id || uid('mdl'),
    name: String(name || `model.${cleanFmt}`),
    format: cleanFmt,
    sizeBytes: buffer?.byteLength || 0,
    buffer,
    meta,
    addedAt: Date.now(),
  };
  await txRun('readwrite', (store) => store.put(record));
  return record;
}

export async function saveModelFile(file, targetId = null) {
  const format = detectModelFormat(file?.name);
  if (!format) {
    throw new Error('Unsupported 3D file. Drop a .stl, .glb, or .gltf export.');
  }
  const buffer = await file.arrayBuffer();
  return saveModelBuffer({ id: targetId, name: file.name, format, buffer });
}

export async function loadModelRecord(id) {
  if (!id) return null;
  return (await txRun('readonly', (store) => store.get(id))) || null;
}

export async function listModelRecords() {
  const rows = await txRun('readonly', (store) => store.getAll());
  return (rows || [])
    .map(({ id, name, format, sizeBytes, addedAt, meta }) => ({ id, name, format, sizeBytes, addedAt, meta }))
    .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
}

export async function updateModelMeta(id, meta) {
  const rec = await loadModelRecord(id);
  if (!rec) return null;
  const updated = { ...rec, meta };
  await txRun('readwrite', (store) => store.put(updated));
  return toModelRef(updated);
}

export async function deleteModelRecord(id) {
  if (!id) return;
  await txRun('readwrite', (store) => store.delete(id));
}
