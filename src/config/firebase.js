/**
 * Firebase web config for the existing `curio-collection` project.
 *
 * These values are public identifiers (not secrets) — access is enforced by
 * Firestore security rules. They are copied verbatim from the legacy
 * index.html so existing accounts and data keep working. Any value can be
 * overridden at build time with VITE_FIREBASE_* environment variables.
 */
const env = import.meta.env || {};

export const STANDALONE_FIREBASE_CONFIG = {
  apiKey: env.VITE_FIREBASE_API_KEY || 'AIzaSyD5VF8v0drsA12XQaBNfYf-V0dxI96XZ5w',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || 'curio-collection.firebaseapp.com',
  projectId: env.VITE_FIREBASE_PROJECT_ID || 'curio-collection',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || 'curio-collection.firebasestorage.app',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '440215396815',
  appId: env.VITE_FIREBASE_APP_ID || '1:440215396815:web:55a2ebb38b1dc266a832ba',
};

/**
 * Path segment used in `artifacts/{APP_ID}/users/{uid}/...`.
 * MUST stay 'curio-terminal-web' (legacy default) or existing data disappears.
 * Sandbox hosts (e.g. Canvas) may inject `__app_id`, which legacy honoured too.
 */
export const APP_ID =
  (typeof __app_id !== 'undefined' && __app_id) || env.VITE_FIREBASE_DATA_APP_ID || 'curio-terminal-web';

/** Same resolution order as legacy: injected __firebase_config → standalone config → null (local mode). */
export function resolveFirebaseConfig() {
  if (typeof __firebase_config !== 'undefined' && __firebase_config) {
    try {
      return typeof __firebase_config === 'string' ? JSON.parse(__firebase_config) : __firebase_config;
    } catch (e) {
      console.error('Failed to parse environment config:', e);
    }
  }
  if (STANDALONE_FIREBASE_CONFIG.apiKey && !STANDALONE_FIREBASE_CONFIG.apiKey.startsWith('PASTE_')) {
    return STANDALONE_FIREBASE_CONFIG;
  }
  return null;
}

export function getInjectedAuthToken() {
  return typeof __initial_auth_token !== 'undefined' && __initial_auth_token ? __initial_auth_token : null;
}
