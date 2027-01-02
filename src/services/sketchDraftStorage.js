/**
 * IndexedDB multi-page Scratchpad draft recovery storage (memory fallback).
 * SECURITY INVARIANT: Diagrams and under-ink images stay STRICTLY local in IndexedDB;
 * never uploaded to Firestore.
 */
const DB_NAME = 'curio-terminal-sketch-drafts-v1';
const STORE_NAME = 'drafts';
const DRAFT_KEY = 'active-session';

let memoryDraft = null;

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
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

export async function saveSketchDraft(draft) {
  memoryDraft = draft;
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ ...draft, updatedAt: Date.now() }, DRAFT_KEY);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
  } catch { /* fallback to memoryDraft */ }
}

export async function loadSketchDraft() {
  try {
    const db = await openDB();
    const res = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(DRAFT_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
    if (res && Array.isArray(res.pages) && res.pages.length > 0) {
      memoryDraft = res;
      return res;
    }
  } catch { /* fallback */ }
  return memoryDraft;
}

export async function clearSketchDraft() {
  memoryDraft = null;
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(DRAFT_KEY);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
  } catch { /* noop */ }
}
