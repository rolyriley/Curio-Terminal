import { createStore } from './createStore.js';
import { inboxStorage } from '../services/inbox/inboxStorage.js';
import { normalizeInboxItem, sortInboxItems } from '../services/inbox/inboxModel.js';
import { saveInboxImage, loadInboxImage, loadInboxImages, deleteInboxImage } from '../services/inboxImageStorage.js';
import { uid } from '../lib/schema.js';

export const inboxStore = createStore({
  items: [],
  thumbs: {}, // { [itemId]: attachmentObject } — RAM cache hydrated from IndexedDB
  syncMode: 'local',
});

let booted = false;

async function hydrateThumbsFor(items) {
  const imageIds = items.filter((it) => it.hadImage).map((it) => it.id);
  if (imageIds.length === 0) return;
  const loaded = await loadInboxImages(imageIds);
  if (loaded.size === 0) return;
  inboxStore.setState((s) => {
    const next = { ...s.thumbs };
    loaded.forEach((rec, id) => { next[id] = rec; });
    return { thumbs: next };
  });
}

export const inboxActions = {
  boot() {
    if (booted) return;
    booted = true;
    const localItems = inboxStorage.loadLocal();
    inboxStore.setState({ items: localItems, syncMode: 'local' });
    hydrateThumbsFor(localItems);

    inboxStorage.subscribeCloud({
      onModeChange: (mode) => inboxStore.setState({ syncMode: mode }),
      onItems: (cloudItems) => {
        inboxStore.setState({ items: cloudItems });
        hydrateThumbsFor(cloudItems);
      },
    });
  },

  async addItem({ note = '', subject = 'General', attachment = null } = {}) {
    const cleanNote = String(note || '').trim();
    if (!cleanNote && !attachment?.dataUrl) return null;
    const now = Date.now();
    const item = normalizeInboxItem({
      id: uid('ibx'),
      note: cleanNote,
      subject: subject || 'General',
      status: 'pending',
      hadImage: Boolean(attachment?.dataUrl),
      imageCount: attachment?.dataUrl ? 1 : 0,
      createdAt: now,
      updatedAt: now,
    });

    if (attachment?.dataUrl) {
      await saveInboxImage(item.id, attachment);
      inboxStore.setState((s) => ({
        thumbs: { ...s.thumbs, [item.id]: { ...attachment, id: item.id } },
      }));
    }

    inboxStore.setState((s) => ({
      items: sortInboxItems([item, ...s.items.filter((x) => x.id !== item.id)]),
    }));
    inboxStorage.saveItem(item);
    return item;
  },

  async deleteItem(id) {
    if (!id) return;
    inboxStore.setState((s) => {
      const nextThumbs = { ...s.thumbs };
      delete nextThumbs[id];
      return {
        items: s.items.filter((x) => x.id !== id),
        thumbs: nextThumbs,
      };
    });
    inboxStorage.deleteItem(id);
    await deleteInboxImage(id);
  },

  markProcessed(ids = []) {
    const idSet = new Set(Array.isArray(ids) ? ids : [ids]);
    if (idSet.size === 0) return;
    const now = Date.now();
    const updated = [];
    inboxStore.setState((s) => {
      const next = s.items.map((it) => {
        if (!idSet.has(it.id)) return it;
        const copy = { ...it, status: 'processed', updatedAt: now };
        updated.push(copy);
        return copy;
      });
      return { items: sortInboxItems(next) };
    });
    updated.forEach((it) => inboxStorage.saveItem(it));
  },

  async clearProcessed() {
    const toRemove = inboxStore.getState().items.filter((it) => it.status === 'processed');
    if (toRemove.length === 0) return 0;
    const removeIds = new Set(toRemove.map((x) => x.id));
    inboxStore.setState((s) => {
      const nextThumbs = { ...s.thumbs };
      removeIds.forEach((id) => delete nextThumbs[id]);
      return {
        items: s.items.filter((x) => !removeIds.has(x.id)),
        thumbs: nextThumbs,
      };
    });
    for (const it of toRemove) {
      inboxStorage.deleteItem(it.id);
      await deleteInboxImage(it.id);
    }
    return toRemove.length;
  },

  async hydrateImage(id) {
    const rec = await loadInboxImage(id);
    if (rec?.dataUrl) {
      inboxStore.setState((s) => ({ thumbs: { ...s.thumbs, [id]: rec } }));
    }
    return rec;
  },
};
