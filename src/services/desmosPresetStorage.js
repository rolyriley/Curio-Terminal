/**
 * Local-only Desmos graph preset storage (IndexedDB with localStorage & memory fallback).
 * SECURITY INVARIANT: Opaque Desmos getState() snapshots stay strictly local
 * and are never uploaded to Firestore.
 */
const DB_NAME = 'curio-terminal-desmos-presets-v1';
const STORE_NAME = 'presets';
const FALLBACK_KEY = 'curio.desmos.presets.v1';

let memoryPresets = [];

function openDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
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
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

function readLocalFallback() {
  try {
    if (typeof localStorage === 'undefined') return memoryPresets;
    const raw = localStorage.getItem(FALLBACK_KEY);
    if (!raw) return memoryPresets;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : memoryPresets;
  } catch {
    return memoryPresets;
  }
}

function writeLocalFallback(list) {
  memoryPresets = list;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FALLBACK_KEY, JSON.stringify(list));
    }
  } catch { /* ignore quota errors */ }
}

function sortPresets(list) {
  return [...(Array.isArray(list) ? list : [])]
    .filter((p) => p && p.id && p.label && p.state)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function listDesmosPresets() {
  try {
    const db = await openDB();
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
    const sorted = sortPresets(rows);
    memoryPresets = sorted;
    return sorted;
  } catch {
    return sortPresets(readLocalFallback());
  }
}

export async function saveDesmosPreset({ id, label, mode = '2d', state }) {
  const cleanLabel = String(label || '').trim();
  if (!cleanLabel) throw new Error('Preset label is required.');
  if (!state || typeof state !== 'object') throw new Error('Graph state is missing.');

  const record = {
    id: id || `desmos_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    label: cleanLabel.slice(0, 80),
    mode: mode === '3d' || mode === 'geometry' ? mode : '2d',
    state,
    updatedAt: Date.now(),
  };

  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
    memoryPresets = sortPresets([record, ...memoryPresets.filter((p) => p.id !== record.id)]);
  } catch {
    const next = sortPresets([record, ...readLocalFallback().filter((p) => p.id !== record.id)]);
    writeLocalFallback(next);
  }

  return record;
}

export async function deleteDesmosPreset(id) {
  if (!id) return false;
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
    memoryPresets = memoryPresets.filter((p) => p.id !== id);
  } catch {
    writeLocalFallback(readLocalFallback().filter((p) => p.id !== id));
  }
  return true;
}
