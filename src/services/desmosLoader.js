/**
 * Lazy-loader and localStorage key manager for the official Desmos API v1.12.
 *
 * SECURITY INVARIANT: The personal Desmos API key lives strictly in browser
 * localStorage under `curio_desmos_api_key`. Never commit a key to source code
 * and never persist it to Firestore.
 */

export const DESMOS_API_KEY_STORAGE_KEY = 'curio_desmos_api_key';
export const DESMOS_API_VERSION = 'v1.12';
export const DESMOS_API_BASE_URL = 'https://www.desmos.com/api/v1.12/calculator.js';
export const DESMOS_PORTAL_URL = 'https://www.desmos.com/my-api';

const keyListeners = new Set();
let inflightPromise = null;
let inflightUrl = '';

function resolveStorage(explicit) {
  if (explicit) return explicit;
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch { /* ignore restricted storage access */ }
  return null;
}

function notifyKeyListeners(nextKey) {
  keyListeners.forEach((fn) => {
    try { fn(nextKey); } catch { /* ignore listener errors */ }
  });
}

export function getDesmosApiKey(storage) {
  const s = resolveStorage(storage);
  if (!s) return '';
  try {
    return String(s.getItem(DESMOS_API_KEY_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function setDesmosApiKey(key, storage) {
  const clean = String(key ?? '').trim();
  const s = resolveStorage(storage);
  if (s) {
    try {
      if (clean) s.setItem(DESMOS_API_KEY_STORAGE_KEY, clean);
      else s.removeItem(DESMOS_API_KEY_STORAGE_KEY);
    } catch { /* ignore storage quota errors */ }
  }
  notifyKeyListeners(clean);
  return clean;
}

export function clearDesmosApiKey(storage) {
  return setDesmosApiKey('', storage);
}

export function subscribeDesmosKey(listener) {
  if (typeof listener !== 'function') return () => {};
  keyListeners.add(listener);
  return () => keyListeners.delete(listener);
}

export function buildDesmosScriptUrl(apiKey) {
  const clean = String(apiKey ?? '').trim();
  if (!clean) {
    const err = new Error('Desmos API key is missing. Add a personal key from https://www.desmos.com/my-api.');
    err.code = 'MISSING_DESMOS_API_KEY';
    throw err;
  }
  return `${DESMOS_API_BASE_URL}?apiKey=${encodeURIComponent(clean)}`;
}

export function loadDesmosApi({
  apiKey,
  doc = typeof globalThis !== 'undefined' ? globalThis.document : undefined,
  win = typeof globalThis !== 'undefined' ? globalThis.window : undefined,
} = {}) {
  const key = String(apiKey ?? getDesmosApiKey()).trim();
  let url;
  try {
    url = buildDesmosScriptUrl(key);
  } catch (err) {
    return Promise.reject(err);
  }

  if (win?.Desmos) {
    return Promise.resolve(win.Desmos);
  }

  if (inflightPromise && inflightUrl === url) {
    return inflightPromise;
  }

  if (!doc || typeof doc.createElement !== 'function') {
    return Promise.reject(new Error('Desmos API requires a browser DOM environment.'));
  }

  inflightUrl = url;
  inflightPromise = new Promise((resolve, reject) => {
    const target = doc.head || doc.body || doc.documentElement;
    if (!target || typeof target.appendChild !== 'function') {
      inflightPromise = null;
      inflightUrl = '';
      reject(new Error('Unable to attach Desmos API script to document.'));
      return;
    }

    const script = doc.createElement('script');
    script.async = true;
    script.src = url;
    if (typeof script.setAttribute === 'function') {
      script.setAttribute('data-desmos-api', DESMOS_API_VERSION);
    }

    const cleanupFailure = () => {
      inflightPromise = null;
      inflightUrl = '';
      try {
        if (typeof script.remove === 'function') script.remove();
        else if (script.parentNode?.removeChild) script.parentNode.removeChild(script);
      } catch { /* noop */ }
    };

    script.onload = () => {
      if (win?.Desmos) {
        inflightPromise = Promise.resolve(win.Desmos);
        resolve(win.Desmos);
      } else {
        cleanupFailure();
        reject(new Error('Desmos script loaded but window.Desmos is missing. Verify your API key at https://www.desmos.com/my-api.'));
      }
    };

    script.onerror = () => {
      cleanupFailure();
      reject(new Error('Failed to load Desmos API v1.12. Check your network connection or API key at https://www.desmos.com/my-api.'));
    };

    target.appendChild(script);
  });

  return inflightPromise;
}

export function resetDesmosLoaderForTests() {
  inflightPromise = null;
  inflightUrl = '';
}
