/**
 * Pure multi-chat thread & message domain models (no Firebase or DOM imports).
 *
 * STORAGE INVARIANT: Raw base64 image data NEVER leaves React/module memory.
 * Persisted messages keep only `hadImage: true` and short sanitized text.
 */
import { stripBase64ImagesForStorage } from '../../lib/imageAttach.js';
import { DEFAULT_GEMINI_MODEL } from '../settings.js';

export const DEFAULT_CHAT_TITLE = 'New Chat';
export const MAX_CHAT_TITLE_LEN = 40;
const MAX_TOOL_STR_LEN = 2000;

export function createWelcomeMessage() {
  return {
    id: 'welcome',
    role: 'herta',
    synthetic: true,
    text: 'Oh? I stepped away from the Clock Tower personally instead of sending a puppet — so make it worth my while. Pitch a real problem, or tell me to **audit or forge a Curio**, **map corrupted nodes**, **inspect a 3D model**, or **draft a safe MQTT command**.',
    toolCalls: [],
    streaming: false,
    error: null,
    hadImage: false,
    imageUrl: null,
    imageUrls: [],
    createdAt: 0,
  };
}

export function toMillis(ts, fallback = 0) {
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (ts instanceof Date && Number.isFinite(ts.getTime())) return ts.getTime();
  if (ts && typeof ts === 'object') {
    if (typeof ts.toMillis === 'function') {
      const v = ts.toMillis();
      if (Number.isFinite(v)) return v;
    }
    if (typeof ts.seconds === 'number' && Number.isFinite(ts.seconds)) {
      const nanos = typeof ts.nanoseconds === 'number' && Number.isFinite(ts.nanoseconds) ? ts.nanoseconds : 0;
      return Math.round(ts.seconds * 1000 + nanos / 1e6);
    }
  }
  return fallback;
}

export function generateChatTitle(text, { hadImage = false } = {}) {
  const cleaned = stripBase64ImagesForStorage(String(text ?? ''))
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#>*_`~[\]]+/g, ' ')
    .replace(/\\\[|\\\]|\\\(|\\\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return hadImage ? 'Image Inspection' : DEFAULT_CHAT_TITLE;
  }
  if (cleaned.length <= MAX_CHAT_TITLE_LEN) return cleaned;

  const slice = cleaned.slice(0, MAX_CHAT_TITLE_LEN - 1);
  const lastSpace = slice.lastIndexOf(' ');
  const trimmed = lastSpace >= 16 ? slice.slice(0, lastSpace) : slice;
  return `${trimmed.trimEnd()}…`;
}

export function normalizeChatThread(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const id = String(src.id || '').trim();
  const titleRaw = String(src.title || '').trim();
  const title = titleRaw
    ? (titleRaw.length > MAX_CHAT_TITLE_LEN ? `${titleRaw.slice(0, MAX_CHAT_TITLE_LEN - 1).trimEnd()}…` : titleRaw)
    : DEFAULT_CHAT_TITLE;
  const now = Date.now();
  const createdAt = toMillis(src.createdAt, now);
  const updatedAt = toMillis(src.updatedAt, createdAt);
  const model = typeof src.model === 'string' && src.model.trim() ? src.model.trim() : DEFAULT_GEMINI_MODEL;
  const messageCount = Math.max(0, Math.floor(Number(src.messageCount) || 0));
  return { id, title, createdAt, updatedAt, model, messageCount };
}

function sanitizeJsonValue(val, depth = 0) {
  if (depth > 4) return '[nested]';
  if (val === null || val === undefined) return val;
  if (typeof val === 'string') {
    const stripped = stripBase64ImagesForStorage(val);
    return stripped.length > MAX_TOOL_STR_LEN
      ? `${stripped.slice(0, MAX_TOOL_STR_LEN)}…`
      : stripped;
  }
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  if (Array.isArray(val)) {
    return val.slice(0, 20).map((item) => sanitizeJsonValue(item, depth + 1));
  }
  if (typeof val === 'object') {
    const out = {};
    Object.entries(val).slice(0, 25).forEach(([k, v]) => {
      if (k === 'dataUrl' || k === 'base64' || k === 'imageDataUrl' || k === 'imageUrl' || k === 'imageUrls') {
        return;
      }
      if (v !== undefined && typeof v !== 'function') {
        out[k] = sanitizeJsonValue(v, depth + 1);
      }
    });
    return out;
  }
  return String(val);
}

export function sanitizeToolCallsForStorage(toolCalls) {
  if (!Array.isArray(toolCalls) || toolCalls.length === 0) return [];
  return toolCalls.slice(0, 20).map((tc) => {
    const rawSig = typeof tc?.thoughtSignature === 'string' && tc.thoughtSignature.trim()
      ? tc.thoughtSignature.trim()
      : (typeof tc?.thought_signature === 'string' && tc.thought_signature.trim()
        ? tc.thought_signature.trim()
        : '');
    const safeSig = rawSig && !/^data:image\//i.test(rawSig) ? rawSig : '';
    return {
      id: String(tc?.id || ''),
      name: String(tc?.name || ''),
      status: String(tc?.status || 'done'),
      args: tc?.args ? sanitizeJsonValue(tc.args) : {},
      ...(safeSig ? { thoughtSignature: safeSig } : {}),
      ...(tc?.response !== undefined && tc?.response !== null ? { response: sanitizeJsonValue(tc.response) } : {}),
    };
  });
}

export function toStorageMessage(msg) {
  const m = msg && typeof msg === 'object' ? msg : {};
  const imgs = Array.isArray(m.imageUrls) && m.imageUrls.length > 0
    ? m.imageUrls
    : m.imageUrl ? [m.imageUrl] : [];
  const rawText = String(m.text ?? '');
  const hadRawInlineImg = /data:image\/[a-zA-Z0-9.+-]+;base64,/.test(rawText);
  const imageCount = Math.max(imgs.length, Number(m.imageCount) || 0);
  const hadImage = Boolean(m.hadImage || imageCount > 0 || hadRawInlineImg);
  const cleanText = stripBase64ImagesForStorage(rawText).trim();
  const text = cleanText || (hadImage ? '[Image attached]' : '');
  const role = m.role === 'user' ? 'user' : 'model';
  const createdAt = toMillis(m.createdAt, Date.now());
  const toolCalls = sanitizeToolCallsForStorage(m.toolCalls);

  const out = {
    id: String(m.id || ''),
    role,
    text,
    createdAt,
  };
  if (role === 'model' && typeof m.model === 'string' && m.model.trim()) {
    out.model = m.model.trim();
  }
  if (toolCalls.length > 0) out.toolCalls = toolCalls;
  if (hadImage) out.hadImage = true;
  if (imageCount > 0) out.imageCount = imageCount;
  return out;
}

export function normalizeChatMessage(raw, sessionImagesMap = null) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const id = String(src.id || '');
  const role = src.role === 'user' ? 'user' : 'herta';
  const sessionUrls = sessionImagesMap?.get?.(id) || [];
  const rawText = String(src.text ?? '');
  const cleanText = stripBase64ImagesForStorage(rawText);
  const imageCount = Math.max(sessionUrls.length, Number(src.imageCount) || 0);
  const hadImage = Boolean(src.hadImage || imageCount > 0 || /data:image\/[a-zA-Z0-9.+-]+;base64,/.test(rawText));
  const toolCalls = sanitizeToolCallsForStorage(src.toolCalls);
  const createdAt = toMillis(src.createdAt, 0);
  const model = typeof src.model === 'string' && src.model.trim() ? src.model.trim() : null;

  return {
    id,
    role,
    text: cleanText,
    toolCalls,
    hadImage,
    ...(imageCount > 0 ? { imageCount } : {}),
    imageUrl: sessionUrls[0] || null,
    imageUrls: sessionUrls,
    streaming: false,
    error: null,
    model,
    createdAt,
  };
}

export function sortChatsByUpdatedDesc(chats = []) {
  return [...chats].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function sortMessagesByCreatedAsc(messages = []) {
  return [...messages].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

/**
 * Reconstructs Gemini Interactions API multi-turn `Array<Step>` history when
 * switching chats or resuming after reload without a live `previous_interaction_id`.
 */
export function buildHistorySteps(messages = [], newUserInput = [], { maxTurns = 24 } = {}) {
  const usable = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && !m.synthetic && !m.error)
    .filter((m) => {
      const txt = stripBase64ImagesForStorage(String(m.text || '')).trim();
      return Boolean(txt || m.hadImage);
    })
    .slice(-Math.max(2, maxTurns));

  const steps = [];
  usable.forEach((m) => {
    const cleanText = stripBase64ImagesForStorage(String(m.text || '')).trim();
    const contentText = m.hadImage && !cleanText.includes('[Image attached]')
      ? (cleanText ? `[Image previously attached]\n${cleanText}` : '[Image previously attached]')
      : cleanText;
    if (!contentText) return;
    steps.push({
      type: m.role === 'user' ? 'user_input' : 'model_output',
      content: [{ type: 'text', text: contentText }],
    });
  });

  const finalContent = Array.isArray(newUserInput)
    ? newUserInput
    : [{ type: 'text', text: String(newUserInput ?? '') }];
  steps.push({ type: 'user_input', content: finalContent });
  return steps;
}
