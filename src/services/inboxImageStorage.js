/**
 * Local per-device IndexedDB storage for Scratch Inbox screenshots.
 * Keeps Firestore 100% Spark-plan safe: zero raw base64 ever leaves the device.
 */
const DB_NAME = 'curio-terminal-inbox-images-v1';
const STORE_NAME = 'images';
const memoryFallback = new Map();

function hasIdb() {
  return typeof indexedDB !== 'undefined';
}

function openDB() {
  return new Promise((resolve, reject) => {
    if (!hasIdb()) {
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
    req.onerror = () => reject(req.error || new Error('Failed to open Scratch Inbox IndexedDB.'));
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

export async function saveInboxImage(itemId, attachment) {
  if (!itemId || !attachment?.dataUrl) return;
  const record = {
    id: String(itemId),
    name: attachment.name || 'inbox-shot.png',
    mimeType: attachment.mimeType || 'image/png',
    dataUrl: attachment.dataUrl,
    width: attachment.width || null,
    height: attachment.height || null,
    sizeBytes: attachment.sizeBytes || 0,
    savedAt: Date.now(),
  };
  memoryFallback.set(record.id, record);
  if (!hasIdb()) return;
  try {
    await txRun('readwrite', (store) => store.put(record));
  } catch {
    /* keep session memory fallback */
  }
}

export async function loadInboxImage(itemId) {
  if (!itemId) return null;
  const key = String(itemId);
  if (memoryFallback.has(key)) return memoryFallback.get(key);
  if (!hasIdb()) return null;
  try {
    const rec = await txRun('readonly', (store) => store.get(key));
    if (rec?.dataUrl) {
      memoryFallback.set(key, rec);
      return rec;
    }
  } catch {
    /* noop */
  }
  return null;
}

export async function loadInboxImages(itemIds = []) {
  const map = new Map();
  await Promise.all(
    (Array.isArray(itemIds) ? itemIds : []).map(async (id) => {
      const rec = await loadInboxImage(id);
      if (rec?.dataUrl) map.set(String(id), rec);
    }),
  );
  return map;
}

export async function deleteInboxImage(itemId) {
  if (!itemId) return;
  const key = String(itemId);
  memoryFallback.delete(key);
  if (!hasIdb()) return;
  try {
    await txRun('readwrite', (store) => store.delete(key));
  } catch {
    /* noop */
  }
}
