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
import { getFirestore, doc, setDoc, deleteDoc, onSnapshot, collection, getDocs, Timestamp } from 'firebase/firestore';
import { APP_ID, resolveFirebaseConfig, getInjectedAuthToken } from '../config/firebase.js';
import {
  normalizeSector, normalizeCurio, normalizeQueueItem, normalizeCountdown, normalizeProfile,
  toFirestoreSector, toFirestoreCurio, toFirestoreQueueItem, toFirestoreCountdown, toFirestoreProfile,
  byCreatedDesc, DEFAULT_PROFILE,
} from '../lib/schema.js';
import {
  normalizeChatThread, normalizeChatMessage, toStorageMessage, toMillis,
  sortChatsByUpdatedDesc, sortMessagesByCreatedAsc,
} from './herta/chatModel.js';
import { normalizeMemoryDoc } from './herta/memoryModel.js';
import { normalizeInboxItem, toFirestoreInboxItem, sortInboxItems } from './inbox/inboxModel.js';
import { normalizeConceptDiff, toFirestoreConceptDiff, sortConceptDiffs } from './diff/diffModel.js';
import { normalizeInventoryItem, toFirestoreInventoryItem, sortInventoryItems } from './inventory/inventoryModel.js';
import { offlineQueue, isLikelyNetworkError } from './offlineQueue.js';
import { stripBase64ImagesForStorage } from '../lib/imageAttach.js';
import { toFirestoreGraphPrefs } from '../lib/graphConstellation.js';

const SENSITIVE_FIELD_RE = /(api[_-]?key|password|secret|access[_-]?token)/i;

export function stripSensitiveAndBase64(val) {
  if (val === null || val === undefined) return val;
  if (typeof val === 'string') return stripBase64ImagesForStorage(val);
  if (Array.isArray(val)) return val.map(stripSensitiveAndBase64);
  if (typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (SENSITIVE_FIELD_RE.test(k) || typeof v === 'function' || v === undefined) continue;
      out[k] = stripSensitiveAndBase64(v);
    }
    return out;
  }
  return val;
}

let fbAuth = null;
let fbDb = null;
let currentUser = null;
let isConfigured = false;
let bootStarted = false;
let unsubscribers = [];
const authSubscribers = new Set();
let handlers = { onData: () => {}, onStatus: () => {}, onUser: () => {} };

const userCol = (name) => collection(fbDb, 'artifacts', APP_ID, 'users', currentUser.uid, name);
const userDoc = (name, id) => doc(fbDb, 'artifacts', APP_ID, 'users', currentUser.uid, name, String(id));
const userChatMessagesCol = (chatId) => collection(fbDb, 'artifacts', APP_ID, 'users', currentUser.uid, 'chats', String(chatId), 'messages');
const userChatMessageDoc = (chatId, msgId) => doc(fbDb, 'artifacts', APP_ID, 'users', currentUser.uid, 'chats', String(chatId), 'messages', String(msgId));
const ready = () => Boolean(fbDb && currentUser);
const isSignedInNonAnonymous = () => Boolean(ready() && currentUser && !currentUser.isAnonymous);

function notifyAuth() {
  const meta = { configured: isConfigured, ready: ready() };
  authSubscribers.forEach((fn) => {
    try { fn(currentUser, meta); } catch { /* noop */ }
  });
}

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

const isBrowserOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

const safe = (label, fn) => async (...args) => {
  if (!ready()) return;
  try { await fn(...args); } catch (err) { console.error(`${label} failed:`, err); }
};

const safeQueued = (label, entity, op, getEntityId, getPayload, fn) => async (...args) => {
  if (!ready()) return;
  const entityId = getEntityId(...args);
  if (!entityId) return;
  if (isBrowserOffline()) {
    await offlineQueue.enqueue({ op, entity, entityId, payload: getPayload(...args) });
    return;
  }
  try {
    await fn(...args);
  } catch (err) {
    if (isLikelyNetworkError(err)) {
      await offlineQueue.enqueue({ op, entity, entityId, payload: getPayload(...args) });
    } else {
      console.error(`${label} failed:`, err);
    }
  }
};

export const CloudSync = {
  getStatus: () => ({ configured: isConfigured, user: currentUser, ready: ready() }),

  subscribeAuth(fn) {
    if (typeof fn !== 'function') return () => {};
    authSubscribers.add(fn);
    if (bootStarted) {
      try { fn(currentUser, { configured: isConfigured, ready: ready() }); } catch { /* noop */ }
    }
    return () => authSubscribers.delete(fn);
  },

  saveSector: safeQueued('Save sector', 'sectors', 'save', (s) => s?.id, (s) => s, (s) => s?.id && setDoc(userDoc('sectors', s.id), toFirestoreSector(s))),
  deleteSector: safeQueued('Delete sector', 'sectors', 'delete', (id) => id, () => null, (id) => id && deleteDoc(userDoc('sectors', id))),
  saveCurio: safeQueued('Save curio', 'curios', 'save', (c) => c?.id, (c) => c, (c) => c?.id && setDoc(userDoc('curios', c.id), toFirestoreCurio(c))),
  deleteCurio: safeQueued('Delete curio', 'curios', 'delete', (id) => id, () => null, (id) => id && deleteDoc(userDoc('curios', id))),
  saveQueueItem: safe('Save queue item', (q) => q?.id && setDoc(userDoc('queue', q.id), toFirestoreQueueItem(q))),
  deleteQueueItem: safe('Delete queue item', (id) => id && deleteDoc(userDoc('queue', id))),
  saveCountdown: safe('Save countdown', (cd) => cd?.id && setDoc(userDoc('countdowns', cd.id), toFirestoreCountdown(cd))),
  deleteCountdown: safe('Delete countdown', (id) => id && deleteDoc(userDoc('countdowns', id))),
  saveProfile: safe('Save profile', (p) => p && setDoc(userDoc('meta', 'profile'), toFirestoreProfile(p), { merge: true })),

  // --- Multi-Chat History (artifacts/{APP_ID}/users/{uid}/chats/{chatId}) ---
  listenChats(onData) {
    if (!ready()) return () => {};
    return onSnapshot(
      userCol('chats'),
      (snap) => {
        const list = snap.docs
          .map((d) => normalizeChatThread({ ...d.data(), id: d.id }))
          .filter((t) => t.id);
        onData(sortChatsByUpdatedDesc(list));
      },
      (err) => console.error('Chats sync error:', err),
    );
  },

  listenChatMessages(chatId, onData) {
    if (!ready() || !chatId) return () => {};
    return onSnapshot(
      userChatMessagesCol(chatId),
      (snap) => {
        const msgs = snap.docs
          .map((d) => normalizeChatMessage({ ...d.data(), id: d.id }))
          .filter((m) => m.id);
        onData(sortMessagesByCreatedAsc(msgs));
      },
      (err) => console.error('Chat messages sync error:', err),
    );
  },

  saveChatThread: safe('Save chat thread', (thread) => {
    if (!thread?.id) return null;
    const norm = normalizeChatThread(thread);
    return setDoc(userDoc('chats', norm.id), {
      title: norm.title,
      createdAt: Timestamp.fromMillis(toMillis(norm.createdAt, Date.now())),
      updatedAt: Timestamp.fromMillis(toMillis(norm.updatedAt, Date.now())),
      model: norm.model,
      messageCount: norm.messageCount,
    });
  }),

  saveChatMessage: safe('Save chat message', (chatId, msg) => {
    if (!chatId || !msg?.id) return null;
    const clean = toStorageMessage(msg);
    const body = {
      role: clean.role,
      text: clean.text,
      createdAt: Timestamp.fromMillis(toMillis(clean.createdAt, Date.now())),
      ...(clean.model ? { model: clean.model } : {}),
      ...(clean.toolCalls ? { toolCalls: clean.toolCalls } : {}),
      ...(clean.hadImage ? { hadImage: true } : {}),
      ...(clean.imageCount ? { imageCount: clean.imageCount } : {}),
    };
    return setDoc(userChatMessageDoc(chatId, clean.id), body);
  }),

  deleteChatThread: safe('Delete chat thread', async (chatId) => {
    if (!chatId) return;
    const snap = await getDocs(userChatMessagesCol(chatId));
    await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
    await deleteDoc(userDoc('chats', chatId));
  }),

  // --- Persistent User Memory (artifacts/{APP_ID}/users/{uid}/profile/memory) ---
  listenUserMemory(onData) {
    if (!ready()) return () => {};
    return onSnapshot(
      userDoc('profile', 'memory'),
      (snap) => {
        if (snap.exists()) onData(normalizeMemoryDoc(snap.data()));
        else onData(normalizeMemoryDoc({ items: [], autoLearnEnabled: true }));
      },
      (err) => console.error('User memory sync error:', err),
    );
  },

  saveUserMemory: safe('Save user memory', (memoryDoc) => {
    const norm = normalizeMemoryDoc(memoryDoc);
    return setDoc(userDoc('profile', 'memory'), {
      items: norm.items,
      autoLearnEnabled: norm.autoLearnEnabled,
    });
  }),

  // --- Knowledge Graph Preferences (artifacts/{APP_ID}/users/{uid}/meta/settings -> graphPrefs) ---
  listenGraphPrefs(onData) {
    if (!isSignedInNonAnonymous()) return () => {};
    return onSnapshot(
      userDoc('meta', 'settings'),
      (snap) => {
        if (snap.exists()) {
          const gp = snap.data()?.graphPrefs;
          if (gp && typeof gp === 'object') onData(gp);
        }
      },
      (err) => console.error('Graph prefs sync error:', err),
    );
  },

  async saveGraphPrefs(prefs) {
    if (!isSignedInNonAnonymous() || !prefs) return;
    const clean = stripSensitiveAndBase64(toFirestoreGraphPrefs(prefs));
    if (isBrowserOffline()) {
      await offlineQueue.enqueue({
        op: 'save',
        entity: 'metaSettingsGraphPrefs',
        entityId: 'settings',
        payload: clean,
      });
      return;
    }
    try {
      await setDoc(userDoc('meta', 'settings'), { graphPrefs: clean }, { merge: true });
    } catch (err) {
      if (isLikelyNetworkError(err)) {
        await offlineQueue.enqueue({
          op: 'save',
          entity: 'metaSettingsGraphPrefs',
          entityId: 'settings',
          payload: clean,
        });
      } else {
        console.error('Save graph prefs failed:', err);
      }
    }
  },

  // --- Scratch Inbox (artifacts/{APP_ID}/users/{uid}/scratchInbox/{itemId}) ---
  listenScratchInbox(onData) {
    if (!ready()) return () => {};
    return onSnapshot(
      userCol('scratchInbox'),
      (snap) => {
        const items = snap.docs
          .map((d) => normalizeInboxItem({ ...d.data(), id: d.id }))
          .filter((it) => it.id);
        onData(sortInboxItems(items));
      },
      (err) => console.error('Scratch inbox sync error:', err),
    );
  },

  saveScratchInboxItem: safeQueued('Save scratch inbox item', 'scratchInbox', 'save', (item) => item?.id, (item) => item, (item) => {
    if (!item?.id) return null;
    const clean = toFirestoreInboxItem(item);
    return setDoc(userDoc('scratchInbox', item.id), {
      note: clean.note,
      subject: clean.subject,
      status: clean.status,
      hadImage: clean.hadImage,
      imageCount: clean.imageCount,
      createdAt: Timestamp.fromMillis(toMillis(clean.createdAt, Date.now())),
      updatedAt: Timestamp.fromMillis(toMillis(clean.updatedAt, Date.now())),
    });
  }),

  deleteScratchInboxItem: safeQueued('Delete scratch inbox item', 'scratchInbox', 'delete', (id) => id, () => null, (id) => id && deleteDoc(userDoc('scratchInbox', id))),

  // --- Concept Diff Matrix (artifacts/{APP_ID}/users/{uid}/conceptDiffs/{diffId}) ---
  listenConceptDiffs(onData) {
    if (!ready()) return () => {};
    return onSnapshot(
      userCol('conceptDiffs'),
      (snap) => {
        const items = snap.docs
          .map((d) => normalizeConceptDiff({ ...d.data(), id: d.id }))
          .filter((it) => it.id);
        onData(sortConceptDiffs(items));
      },
      (err) => console.error('Concept diffs sync error:', err),
    );
  },

  saveConceptDiff: safeQueued('Save concept diff', 'conceptDiffs', 'save', (diff) => diff?.id, (diff) => diff, (diff) => {
    if (!diff?.id) return null;
    const clean = toFirestoreConceptDiff(diff);
    return setDoc(userDoc('conceptDiffs', diff.id), clean);
  }),

  deleteConceptDiff: safeQueued('Delete concept diff', 'conceptDiffs', 'delete', (id) => id, () => null, (id) => id && deleteDoc(userDoc('conceptDiffs', id))),

  // --- Parts Bin & Salvage Inventory (artifacts/{APP_ID}/users/{uid}/inventory/{partId}) ---
  listenInventory(onData) {
    if (!ready()) return () => {};
    return onSnapshot(
      userCol('inventory'),
      (snap) => {
        const items = snap.docs
          .map((d) => normalizeInventoryItem({ ...d.data(), id: d.id }))
          .filter((it) => it.id);
        onData(sortInventoryItems(items));
      },
      (err) => console.error('Inventory sync error:', err),
    );
  },

  saveInventoryItem: safeQueued(
    'Save inventory item',
    'inventory',
    'save',
    (item) => item?.id,
    (item) => toFirestoreInventoryItem(item),
    (item) => {
      if (!item?.id) return null;
      return setDoc(userDoc('inventory', item.id), toFirestoreInventoryItem(item));
    },
  ),

  deleteInventoryItem: safeQueued('Delete inventory item', 'inventory', 'delete', (id) => id, () => null, (id) => id && deleteDoc(userDoc('inventory', id))),

  getAuthInstance: () => fbAuth,
  getDbInstance: () => fbDb,

  listenUserCollection(name, onData, { normalize = (x) => x, sort = null } = {}) {
    if (!ready() || !name) return () => {};
    return onSnapshot(
      userCol(name),
      (snap) => {
        const items = snap.docs
          .map((d) => normalize({ ...d.data(), id: d.id }))
          .filter((it) => it && it.id);
        if (typeof sort === 'function') items.sort(sort);
        onData(items);
      },
      (err) => console.error(`${name} sync error:`, err),
    );
  },

  saveUserDoc: async (col, id, data) => {
    if (!ready() || !col || !id || !data) return;
    const clean = stripSensitiveAndBase64(data);
    if (isBrowserOffline()) {
      await offlineQueue.enqueue({ op: 'save', entity: String(col), entityId: String(id), payload: clean });
      return;
    }
    try {
      await setDoc(userDoc(col, id), clean);
    } catch (err) {
      if (isLikelyNetworkError(err)) {
        await offlineQueue.enqueue({ op: 'save', entity: String(col), entityId: String(id), payload: clean });
      } else {
        console.error(`Save ${col} failed:`, err);
      }
    }
  },

  deleteUserDoc: async (col, id) => {
    if (!ready() || !col || !id) return;
    if (isBrowserOffline()) {
      await offlineQueue.enqueue({ op: 'delete', entity: String(col), entityId: String(id), payload: null });
      return;
    }
    try {
      await deleteDoc(userDoc(col, id));
    } catch (err) {
      if (isLikelyNetworkError(err)) {
        await offlineQueue.enqueue({ op: 'delete', entity: String(col), entityId: String(id), payload: null });
      } else {
        console.error(`Delete ${col} failed:`, err);
      }
    }
  },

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
      notifyAuth();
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

function setupOfflineReplay() {
  offlineQueue.setExecutor(async (mutation) => {
    if (!ready()) throw new Error('Cloud auth not ready');
    const { op, entity, entityId, payload } = mutation || {};
    if (op === 'delete') {
      if (entity === '__generic__' && payload?.__col) {
        await deleteDoc(userDoc(payload.__col, entityId));
      } else {
        await deleteDoc(userDoc(entity, entityId));
      }
      return;
    }
    if (entity === 'sectors') await setDoc(userDoc('sectors', entityId), toFirestoreSector(payload));
    else if (entity === 'curios') await setDoc(userDoc('curios', entityId), toFirestoreCurio(payload));
    else if (entity === 'scratchInbox') {
      const clean = toFirestoreInboxItem(payload);
      await setDoc(userDoc('scratchInbox', entityId), {
        note: clean.note,
        subject: clean.subject,
        status: clean.status,
        hadImage: clean.hadImage,
        imageCount: clean.imageCount,
        createdAt: Timestamp.fromMillis(toMillis(clean.createdAt, Date.now())),
        updatedAt: Timestamp.fromMillis(toMillis(clean.updatedAt, Date.now())),
      });
    } else if (entity === 'conceptDiffs') {
      await setDoc(userDoc('conceptDiffs', entityId), toFirestoreConceptDiff(payload));
    } else if (entity === 'inventory' && payload) {
      await setDoc(userDoc('inventory', entityId), toFirestoreInventoryItem(payload));
    } else if (entity === 'metaSettingsGraphPrefs' && payload) {
      if (isSignedInNonAnonymous()) {
        await setDoc(userDoc('meta', 'settings'), { graphPrefs: stripSensitiveAndBase64(toFirestoreGraphPrefs(payload)) }, { merge: true });
      }
    } else if (entity && entity !== '__generic__' && payload) {
      await setDoc(userDoc(entity, entityId), stripSensitiveAndBase64(payload));
    }
  });

  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => {
      offlineQueue.refresh();
      if (ready()) offlineQueue.flush();
    });
    window.addEventListener('offline', () => {
      offlineQueue.refresh();
    });
  }
  offlineQueue.refresh();
}

export async function bootCloudSync(h) {
  handlers = { ...handlers, ...h };
  bootStarted = true;
  setupOfflineReplay();
  const cfg = resolveFirebaseConfig();
  if (!cfg) {
    isConfigured = false;
    handlers.onStatus('local', 'Local Mode');
    notifyAuth();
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
    if (currentUser) {
      attachListeners(currentUser);
      offlineQueue.flush();
    }
    notifyAuth();

    onAuthStateChanged(fbAuth, (user) => {
      currentUser = user;
      handlers.onUser(user);
      if (user) {
        attachListeners(user);
        offlineQueue.flush();
      } else {
        detachListeners();
        handlers.onStatus('signedout', 'Sign In');
      }
      notifyAuth();
    });
  } catch (err) {
    console.error('Cloud sync boot error:', err);
    handlers.onStatus('error', 'Sync Offline');
    notifyAuth();
  }
}
