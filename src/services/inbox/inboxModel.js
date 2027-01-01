/**
 * Pure domain helpers for the 3-second Scratch Inbox.
 *
 * STORAGE INVARIANT: NEVER persist raw base64 image data to Firestore or
 * localStorage. Screenshots live strictly in local IndexedDB via
 * inboxImageStorage.js; Firestore stores only lightweight metadata.
 */
import { stripBase64ImagesForStorage } from '../../lib/imageAttach.js';
import { toMillis } from '../herta/chatModel.js';

export function normalizeInboxItem(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const id = String(src.id || '').trim();
  const note = stripBase64ImagesForStorage(String(src.note ?? '')).trim();
  const subject = stripBase64ImagesForStorage(String(src.subject ?? '')).trim().slice(0, 60);
  const status = src.status === 'processed' ? 'processed' : 'pending';
  const imageCount = Math.max(0, Math.floor(Number(src.imageCount) || (src.hadImage ? 1 : 0)));
  const hadImage = Boolean(src.hadImage || imageCount > 0);
  const now = Date.now();
  const createdAt = toMillis(src.createdAt, now);
  const updatedAt = toMillis(src.updatedAt, createdAt);
  return {
    id,
    note: note || (hadImage ? '[Screenshot captured]' : ''),
    subject: subject || 'General',
    status,
    hadImage,
    imageCount,
    createdAt,
    updatedAt,
  };
}

export function toFirestoreInboxItem(item) {
  const norm = normalizeInboxItem(item);
  return {
    note: norm.note,
    subject: norm.subject,
    status: norm.status,
    hadImage: norm.hadImage,
    imageCount: norm.imageCount,
    createdAt: norm.createdAt,
    updatedAt: norm.updatedAt,
  };
}

export function sortInboxItems(items = []) {
  return [...items].sort((a, b) => {
    const aPend = a.status === 'pending' ? 0 : 1;
    const bPend = b.status === 'pending' ? 0 : 1;
    if (aPend !== bPend) return aPend - bPend;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
}

export function buildInboxBatchPrompt(items = [], { attachedImageCount = 0 } = {}) {
  const list = Array.isArray(items) ? items : [];
  const lines = [
    `Process these ${list.length} quick Scratch Inbox capture(s) into structured active-recall Curios (Title, Vault/Sector, First-Principles Lore, Exam Spec, and Negative Curio / Careless Trap).`,
    attachedImageCount > 0
      ? `(${attachedImageCount} local screenshot(s) are attached in order below to match the flagged items.)`
      : null,
    '',
    ...list.map((item, idx) => {
      const subj = item.subject ? `[${item.subject}] ` : '';
      const imgNote = item.hadImage ? ' (has screenshot)' : '';
      return `${idx + 1}. ${subj}${item.note}${imgNote}`;
    }),
    '',
    'Reply with crisp proposed Curios ready to forge, or call `forge_curio` directly if each note is unambiguous.',
  ].filter((l) => l !== null);
  return lines.join('\n');
}
