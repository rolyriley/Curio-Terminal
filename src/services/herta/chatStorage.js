/**
 * Storage adapter encapsulating localStorage fallback + Cloud Firestore sync
 * for Herta multi-chat threads and messages subcollections.
 *
 * Kept outside hertaStore.js so the store never references localStorage/CloudSync
 * directly and Node tests can inject a mock storage backend.
 */
import { CloudSync } from '../cloudSync.js';
import {
  normalizeChatThread,
  normalizeChatMessage,
  toStorageMessage,
  sortChatsByUpdatedDesc,
  sortMessagesByCreatedAsc,
} from './chatModel.js';

export const CHATS_STORAGE_KEY = 'curio.herta.chats.v1';
export const ACTIVE_CHAT_STORAGE_KEY = 'curio.herta.activeChatId.v1';

function defaultLocalStorage() {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function createChatStorage(storageOverride = undefined, cloudOverride = undefined) {
  const getLS = () => (storageOverride !== undefined ? storageOverride : defaultLocalStorage());
  const cloud = cloudOverride !== undefined ? cloudOverride : CloudSync;

  let unsubChats = null;
  let unsubMessages = null;
  let unsubAuth = null;

  const readBundle = () => {
    const ls = getLS();
    if (!ls) return { threads: {}, messages: {} };
    try {
      const raw = ls.getItem(CHATS_STORAGE_KEY);
      if (!raw) return { threads: {}, messages: {} };
      const parsed = JSON.parse(raw);
      return {
        threads: parsed && typeof parsed.threads === 'object' && parsed.threads ? parsed.threads : {},
        messages: parsed && typeof parsed.messages === 'object' && parsed.messages ? parsed.messages : {},
      };
    } catch {
      return { threads: {}, messages: {} };
    }
  };

  const writeBundle = (bundle) => {
    const ls = getLS();
    if (!ls) return;
    try {
      ls.setItem(CHATS_STORAGE_KEY, JSON.stringify(bundle));
    } catch (err) {
      console.warn('Could not persist local chats:', err);
    }
  };

  const stopMessagesWatcher = () => {
    if (unsubMessages) {
      try { unsubMessages(); } catch { /* noop */ }
      unsubMessages = null;
    }
  };

  const stopChatsWatcher = () => {
    if (unsubChats) {
      try { unsubChats(); } catch { /* noop */ }
      unsubChats = null;
    }
  };

  const isCloudReady = () => Boolean(cloud?.getStatus?.()?.ready);

  return {
    getActiveChatId() {
      const ls = getLS();
      if (!ls) return null;
      try {
        const val = ls.getItem(ACTIVE_CHAT_STORAGE_KEY);
        return val && String(val).trim() ? String(val).trim() : null;
      } catch {
        return null;
      }
    },

    setActiveChatId(chatId) {
      const ls = getLS();
      if (!ls) return;
      try {
        if (chatId) ls.setItem(ACTIVE_CHAT_STORAGE_KEY, String(chatId));
        else ls.removeItem(ACTIVE_CHAT_STORAGE_KEY);
      } catch { /* noop */ }
    },

    loadLocalChats() {
      const bundle = readBundle();
      const list = Object.entries(bundle.threads)
        .map(([id, t]) => normalizeChatThread({ ...t, id: t?.id || id }))
        .filter((t) => t.id);
      return sortChatsByUpdatedDesc(list);
    },

    loadLocalMessages(chatId, sessionImagesMap = null) {
      if (!chatId) return [];
      const bundle = readBundle();
      const rawMap = bundle.messages?.[chatId];
      if (!rawMap || typeof rawMap !== 'object') return [];
      const list = Object.entries(rawMap)
        .map(([id, m]) => normalizeChatMessage({ ...m, id: m?.id || id }, sessionImagesMap))
        .filter((m) => m.id);
      return sortMessagesByCreatedAsc(list);
    },

    saveThread(thread) {
      if (!thread?.id) return;
      const norm = normalizeChatThread(thread);
      const bundle = readBundle();
      bundle.threads[norm.id] = norm;
      writeBundle(bundle);
      if (isCloudReady()) cloud.saveChatThread?.(norm);
    },

    saveMessage(chatId, msg) {
      if (!chatId || !msg?.id) return;
      const clean = toStorageMessage(msg);
      const bundle = readBundle();
      if (!bundle.messages[chatId] || typeof bundle.messages[chatId] !== 'object') {
        bundle.messages[chatId] = {};
      }
      bundle.messages[chatId][clean.id] = clean;
      writeBundle(bundle);
      if (isCloudReady()) cloud.saveChatMessage?.(chatId, clean);
    },

    deleteThread(chatId) {
      if (!chatId) return;
      const bundle = readBundle();
      delete bundle.threads[chatId];
      delete bundle.messages[chatId];
      writeBundle(bundle);
      if (this.getActiveChatId() === chatId) this.setActiveChatId(null);
      if (isCloudReady()) cloud.deleteChatThread?.(chatId);
    },

    watchChatMessages(chatId, onMessages) {
      stopMessagesWatcher();
      if (!chatId || !isCloudReady()) return () => {};
      unsubMessages = cloud.listenChatMessages(chatId, (cloudMsgs) => {
        // Mirror sanitized copy into localStorage for instant offline reload.
        const bundle = readBundle();
        const nextMap = {};
        cloudMsgs.forEach((m) => {
          const clean = toStorageMessage(m);
          nextMap[clean.id] = clean;
        });
        bundle.messages[chatId] = nextMap;
        writeBundle(bundle);
        onMessages(cloudMsgs);
      });
      return stopMessagesWatcher;
    },

    subscribeCloud({ onModeChange, onChats } = {}) {
      if (unsubAuth) {
        try { unsubAuth(); } catch { /* noop */ }
        unsubAuth = null;
      }
      if (!cloud?.subscribeAuth) return () => {};

      unsubAuth = cloud.subscribeAuth((user, meta) => {
        stopChatsWatcher();
        if (user && meta?.ready) {
          onModeChange?.('cloud');
          unsubChats = cloud.listenChats((cloudChats) => {
            const bundle = readBundle();
            const nextThreads = {};
            cloudChats.forEach((t) => { nextThreads[t.id] = normalizeChatThread(t); });
            bundle.threads = nextThreads;
            writeBundle(bundle);
            onChats?.(cloudChats);
          });
        } else {
          stopMessagesWatcher();
          onModeChange?.('local');
        }
      });

      return () => {
        stopChatsWatcher();
        stopMessagesWatcher();
        if (unsubAuth) {
          try { unsubAuth(); } catch { /* noop */ }
          unsubAuth = null;
        }
      };
    },
  };
}

export const chatStorage = createChatStorage();
