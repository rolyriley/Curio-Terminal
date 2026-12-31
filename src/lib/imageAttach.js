/**
 * Image validation, normalization, client-side resizing, and Gemini
 * Interactions multimodal input builders for Herta chat attachments.
 * Pure helpers avoid DOM/store/Firebase imports for direct Node testing.
 */
export const MAX_IMAGES_PER_MESSAGE = 4;
export const MAX_RAW_IMAGE_BYTES = 15 * 1024 * 1024;
export const MAX_IMAGE_DIMENSION = 1600;
const COMPRESS_SIZE_THRESHOLD = 2 * 1024 * 1024;

export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/heic,image/heif,image/bmp';
export const SUPPORTED_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'image/bmp',
]);

const EXT_TO_MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  bmp: 'image/bmp',
};

const RESIZABLE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/bmp']);
const DATA_URL_RE = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/;

function inferMimeFromName(name) {
  const parts = String(name || '').toLowerCase().split('.');
  if (parts.length < 2) return '';
  return EXT_TO_MIME[parts.pop()] || '';
}

function resolveMime(file) {
  const raw = String(file?.type || '').trim().toLowerCase();
  return raw || inferMimeFromName(file?.name);
}

export function validateImageFile(file) {
  if (!file || typeof file !== 'object') {
    return { ok: false, error: 'No image file provided.' };
  }
  const mime = resolveMime(file);
  if (!mime || !SUPPORTED_IMAGE_MIMES.has(mime)) {
    return {
      ok: false,
      error: `Unsupported file type (${mime || file.name || 'unknown'}). Use PNG, JPG, WebP, GIF, HEIC, or BMP.`,
    };
  }
  const size = Number(file.size) || 0;
  if (size > MAX_RAW_IMAGE_BYTES) {
    const mb = (size / (1024 * 1024)).toFixed(1);
    return {
      ok: false,
      error: `"${file.name || 'image'}" is ${mb} MB (max 15 MB per image).`,
    };
  }
  return { ok: true, mimeType: mime };
}

export function parseImageDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string') return null;
  const m = DATA_URL_RE.exec(dataUrl.trim());
  if (!m) return null;
  const mimeType = m[1].toLowerCase();
  if (!mimeType.startsWith('image/')) return null;
  return { mimeType, data: m[2] };
}

export function normalizeImageUrls({ imageDataUrl = null, images = [] } = {}) {
  const seen = new Set();
  const out = [];
  const candidates = [
    ...(imageDataUrl ? [imageDataUrl] : []),
    ...(Array.isArray(images) ? images : []),
  ];
  for (const item of candidates) {
    if (out.length >= MAX_IMAGES_PER_MESSAGE) break;
    const raw = typeof item === 'string' ? item : item?.dataUrl;
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!parseImageDataUrl(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function buildMultimodalUserInput({ text = '', metadataText = null, imageUrls = [] } = {}) {
  const input = [];
  const cleanMeta = String(metadataText ?? '').trim();
  const cleanText = String(text ?? '').trim();
  const validUrls = normalizeImageUrls({ images: imageUrls });

  if (cleanMeta) input.push({ type: 'text', text: cleanMeta });
  if (cleanText) {
    input.push({ type: 'text', text: cleanText });
  } else if (validUrls.length > 0) {
    input.push({
      type: 'text',
      text: 'Inspect the attached image(s) and address whatever is shown from first principles.',
    });
  }
  for (const url of validUrls) {
    const parsed = parseImageDataUrl(url);
    if (parsed) input.push({ type: 'image', mime_type: parsed.mimeType, data: parsed.data });
  }
  return input;
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

function loadHtmlImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image decode failed.'));
    img.src = src;
  });
}

export async function fileToImageAttachment(file) {
  const check = validateImageFile(file);
  if (!check.ok) throw new Error(check.error);

  let dataUrl = await readAsDataUrl(file);
  let mimeType = check.mimeType;

  // Ensure data URL carries the inferred MIME if browser left file.type blank
  if (dataUrl.startsWith('data:;base64,') || dataUrl.startsWith('data:application/octet-stream;base64,')) {
    const idx = dataUrl.indexOf(';base64,');
    dataUrl = `data:${mimeType}${dataUrl.slice(idx)}`;
  }

  if (RESIZABLE_MIMES.has(mimeType) && typeof Image !== 'undefined' && typeof document !== 'undefined') {
    try {
      const img = await loadHtmlImage(dataUrl);
      const { naturalWidth: w, naturalHeight: h } = img;
      const needsResize = w > MAX_IMAGE_DIMENSION || h > MAX_IMAGE_DIMENSION;
      const needsCompress = (Number(file.size) || 0) > COMPRESS_SIZE_THRESHOLD;
      if (w > 0 && h > 0 && (needsResize || needsCompress)) {
        const scale = needsResize ? Math.min(MAX_IMAGE_DIMENSION / w, MAX_IMAGE_DIMENSION / h) : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const compressed = canvas.toDataURL('image/jpeg', 0.88);
          if (compressed.length < dataUrl.length) {
            dataUrl = compressed;
            mimeType = 'image/jpeg';
          }
        }
      }
    } catch {
      /* Keep original data URL when browser cannot decode into canvas */
    }
  }

  return {
    id: `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    name: file.name || 'pasted-image.png',
    mimeType,
    dataUrl,
    sizeBytes: Number(file.size) || 0,
  };
}
