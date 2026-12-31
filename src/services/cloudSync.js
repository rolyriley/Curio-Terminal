/**
 * Cloud Sync service — a 1:1 port of the legacy `window.CloudSync` module.
 * Same Firestore paths, same auth flows (anonymous auto-login, anonymous →
 * email linking, custom token for sandbox hosts), same write semantics.
 * Every read goes through the schema adapter; every write through the
 * legacy-compatible writers.
 */
import { initializeApp } from 'firebase/app';
import {
  getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut,
  linkWithCredential, EmailAuthProvider,
} from 'firebase/auth';
import { getFirestore, doc, setDoc, deleteDoc, onSnapshot, collection, getDocs } from 'firebase/firestore';
import { APP_ID, resolveFirebaseConfig, getInjectedAuthToken } from '../config/firebase.js';
import {
  normalizeSector, normalizeCurio, normalizeQueueItem, normalizeCountdown, normalizeProfile,
  toFirestoreSector, toFirestoreCurio, toFirestoreQueueItem, toFirestoreCountdown, toFirestoreProfile,
  byCreatedDesc, DEFAULT_PROFILE,
} from '../lib/schema.js';

let fbAuth = null;
let fbDb = null;
let currentUser = null;
let isConfigured = false;
let unsubscribers = [];
let handlers = { onData: () => {}, onStatus: () => {}, onUser: () => {} };

const userCol = (name) => collection(fbDb, 'artifacts', APP_ID, 'users', currentUser.uid, name);
const userDoc = (name, id) => doc(fbDb, 'artifacts', APP_ID, 'users', currentUser.uid, name, String(id));
const ready = () => Boolean(fbDb && currentUser);

function detachListeners() {
  unsubscribers.forEach((fn) => { try { fn(); } catch { /* noop */ } });
  unsubscribers = [];
}

function listenCollection(name, normalize, sort) {
  return onSnapshot(
    userCol(name),
    (snap) => {
      const items = snap.docs.map((d) => normalize({ ...d.data(), id: d.id }));
      if (sort) items.sort(sort);
      handlers.onData(name, items);
    },
    (err) => {
      console.error(`${name} sync error:`, err);
      if (name === 'sectors' || name === 'curios') handlers.onStatus('error', 'Sync Error');
    },
  );
}

function attachListeners(user) {
  detachListeners();
  if (!fbDb || !user) return;
  handlers.onStatus(user.email ? 'synced' : 'guest', user.email ? 'Synced' : 'Cloud Guest');
  unsubscribers.push(listenCollection('sectors', normalizeSector));
  unsubscribers.push(listenCollection('curios', normalizeCurio, byCreatedDesc));
  unsubscribers.push(listenCollection('queue', normalizeQueueItem, byCreatedDesc));
  unsubscribers.push(listenCollection('countdowns', normalizeCountdown));
  unsubscribers.push(onSnapshot(
    userDoc('meta', 'profile'),
    (snap) => { if (snap.exists()) handlers.onData('profile', normalizeProfile(snap.data())); },
    (err) => console.error('Profile sync error:', err),
  ));
}

async function clearCollection(name) {
  if (!ready()) return;
  const snap = await getDocs(userCol(name));
  await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
}

const safe = (label, fn) => async (...args) => {
  if (!ready()) return;
  try { await fn(...args); } catch (err) { console.error(`${label} failed:`, err); }
};

export const CloudSync = {
  getStatus: () => ({ configured: isConfigured, user: currentUser }),

  saveSector: safe('Save sector', (s) => s?.id && setDoc(userDoc('sectors', s.id), toFirestoreSector(s))),
  deleteSector: safe('Delete sector', (id) => id && deleteDoc(userDoc('sectors', id))),
  saveCurio: safe('Save curio', (c) => c?.id && setDoc(userDoc('curios', c.id), toFirestoreCurio(c))),
  deleteCurio: safe('Delete curio', (id) => id && deleteDoc(userDoc('curios', id))),
  saveQueueItem: safe('Save queue item', (q) => q?.id && setDoc(userDoc('queue', q.id), toFirestoreQueueItem(q))),
  deleteQueueItem: safe('Delete queue item', (id) => id && deleteDoc(userDoc('queue', id))),
  saveCountdown: safe('Save countdown', (cd) => cd?.id && setDoc(userDoc('countdowns', cd.id), toFirestoreCountdown(cd))),
  deleteCountdown: safe('Delete countdown', (id) => id && deleteDoc(userDoc('countdowns', id))),
  saveProfile: safe('Save profile', (p) => p && setDoc(userDoc('meta', 'profile'), toFirestoreProfile(p), { merge: true })),

  wipeAllData: safe('Wipe cloud data', () => Promise.all([
    clearCollection('sectors'), clearCollection('curios'), clearCollection('queue'), clearCollection('countdowns'),
    setDoc(userDoc('meta', 'profile'), { ...DEFAULT_PROFILE }),
  ])),

  async replaceAllData(snap) {
    if (!ready() || !snap) return;
    try {
      await this.wipeAllData();
      await Promise.all([
        ...(snap.sectors || []).map((s) => this.saveSector(s)),
        ...(snap.curios || []).map((c) => this.saveCurio(c)),
        ...(snap.queue || []).map((q) => this.saveQueueItem(q)),
        ...(snap.countdowns || []).map((cd) => this.saveCountdown(cd)),
        this.saveProfile(snap.profile || { ...DEFAULT_PROFILE }),
      ]);
    } catch (err) { console.error('Replace cloud data failed:', err); }
  },

  async signInEmail(email, password) {
    if (!fbAuth) throw new Error('Cloud sync is not configured yet.');
    await signInWithEmailAndPassword(fbAuth, email, password);
  },

  async signUpEmail(email, password) {
    if (!fbAuth) throw new Error('Cloud sync is not configured yet.');
    if (fbAuth.currentUser && fbAuth.currentUser.isAnonymous) {
      // Upgrade the guest account in place so every guest Curio is preserved.
      await linkWithCredential(fbAuth.currentUser, EmailAuthProvider.credential(email, password));
      currentUser = fbAuth.currentUser;
      handlers.onUser(currentUser);
      attachListeners(currentUser);
    } else {
      await createUserWithEmailAndPassword(fbAuth, email, password);
    }
  },

  async signInGuest() {
    if (!fbAuth) throw new Error('Cloud sync is not configured yet.');
    await signInAnonymously(fbAuth);
  },

  async signOutUser() {
    if (!fbAuth) return;
    detachListeners();
    await signOut(fbAuth);
  },
};

export async function bootCloudSync(h) {
  handlers = { ...handlers, ...h };
  const cfg = resolveFirebaseConfig();
  if (!cfg) {
    isConfigured = false;
    handlers.onStatus('local', 'Local Mode');
    return;
  }
  try {
    isConfigured = true;
    const app = initializeApp(cfg);
    fbAuth = getAuth(app);
    fbDb = getFirestore(app);

    const token = getInjectedAuthToken();
    if (token) {
      await signInWithCustomToken(fbAuth, token);
    } else {
      await new Promise((resolve) => {
        const unsub = onAuthStateChanged(fbAuth, () => { unsub(); resolve(); });
      });
      if (!fbAuth.currentUser) await signInAnonymously(fbAuth);
    }

    currentUser = fbAuth.currentUser;
    handlers.onUser(currentUser);
    if (currentUser) attachListeners(currentUser);

    onAuthStateChanged(fbAuth, (user) => {
      currentUser = user;
      handlers.onUser(user);
      if (user) attachListeners(user);
      else {
        detachListeners();
        handlers.onStatus('signedout', 'Sign In');
      }
    });
  } catch (err) {
    console.error('Cloud sync boot error:', err);
    handlers.onStatus('error', 'Sync Offline');
  }
}
