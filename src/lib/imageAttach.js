/**
 * Image validation, clipboard extraction, pre-base64 offscreen <canvas>
 * downscaling, multimodal input builders, and storage-isolation sanitizers.
 *
 * STORAGE INVARIANT: Raw base64 image data stays strictly in React session
 * memory — never persist it to Firestore or localStorage.
 */
export const MAX_IMAGES_PER_MESSAGE = 4;
export const MAX_RAW_IMAGE_BYTES = 15 * 1024 * 1024;
export const MAX_IMAGE_DIMENSION = 1536;
export const JPEG_QUALITY = 0.85;
const SMALL_PNG_MAX_BYTES = 250 * 1024;
const GIF_COMPRESS_THRESHOLD = 2 * 1024 * 1024;

export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/heic,image/heif,image/bmp';
export const SUPPORTED_IMAGE_MIMES = new Set([
  'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'image/bmp',
]);

const EXT_TO_MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  gif: 'image/gif', heic: 'image/heic', heif: 'image/heif', bmp: 'image/bmp',
};
const RASTER_CANVAS_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/bmp']);
const DATA_URL_RE = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/;
const INLINE_DATA_IMAGE_RE = /data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g;

function inferMimeFromName(name) {
  const parts = String(name || '').toLowerCase().split('.');
  return parts.length < 2 ? '' : (EXT_TO_MIME[parts.pop()] || '');
}

const resolveMime = (file) => String(file?.type || '').trim().toLowerCase() || inferMimeFromName(file?.name);

export function validateImageFile(file) {
  if (!file || typeof file !== 'object') return { ok: false, error: 'No image file provided.' };
  const mime = resolveMime(file);
  if (!mime || !SUPPORTED_IMAGE_MIMES.has(mime)) {
    return { ok: false, error: `Unsupported file type (${mime || file.name || 'unknown'}). Use PNG, JPG, WebP, GIF, HEIC, or BMP.` };
  }
  const size = Number(file.size) || 0;
  if (size > MAX_RAW_IMAGE_BYTES) {
    return { ok: false, error: `"${file.name || 'image'}" is ${(size / (1024 * 1024)).toFixed(1)} MB (max 15 MB per image).` };
  }
  return { ok: true, mimeType: mime };
}

export function computeScaledDimensions(width, height, maxDim = MAX_IMAGE_DIMENSION) {
  const w = Math.max(1, Math.round(Number(width) || 1));
  const h = Math.max(1, Math.round(Number(height) || 1));
  const cap = Math.max(1, Math.round(Number(maxDim) || MAX_IMAGE_DIMENSION));
  const longest = Math.max(w, h);
  if (longest <= cap) return { width: w, height: h, resized: false };
  const scale = cap / longest;
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
    resized: true,
  };
}

export function extractClipboardImageFiles(clipboardData) {
  const files = [];
  const items = Array.from(clipboardData?.items || []);
  for (const item of items) {
    if (item?.kind !== 'file') continue;
    const type = String(item.type || '').toLowerCase();
    const f = item.getAsFile?.();
    if (!f) continue;
    if (type.startsWith('image/') || validateImageFile(f).ok) files.push(f);
  }
  if (files.length === 0) {
    for (const f of Array.from(clipboardData?.files || [])) {
      if (f && validateImageFile(f).ok) files.push(f);
    }
  }
  const hasPlainText = Boolean(String(clipboardData?.getData?.('text/plain') || '').trim());
  return { files, hasPlainText };
}

export function stripBase64ImagesForStorage(text) {
  return String(text ?? '').replace(INLINE_DATA_IMAGE_RE, '[Image attached]');
}

export function sanitizeMessagesForStorage(messages) {
  if (!Array.isArray(messages)) return [];
  return messages.map((m) => {
    const imgs = Array.isArray(m?.imageUrls) && m.imageUrls.length > 0
      ? m.imageUrls
      : m?.imageUrl ? [m.imageUrl] : [];
    const cleanText = stripBase64ImagesForStorage(m?.text || '');
    const text = cleanText || (imgs.length > 0 ? '[Image attached]' : '');
    const { imageUrl: _u, imageUrls: _us, ...rest } = m || {};
    return { ...rest, text, imageUrl: null, imageUrls: [], ...(imgs.length > 0 ? { imageCount: imgs.length } : {}) };
  });
}

export function parseImageDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string') return null;
  const m = DATA_URL_RE.exec(dataUrl.trim());
  if (!m) return null;
  const mimeType = m[1].toLowerCase();
  return mimeType.startsWith('image/') ? { mimeType, data: m[2] } : null;
}

export function normalizeImageUrls({ imageDataUrl = null, images = [] } = {}) {
  const seen = new Set();
  const out = [];
  const candidates = [...(imageDataUrl ? [imageDataUrl] : []), ...(Array.isArray(images) ? images : [])];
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
    input.push({ type: 'text', text: 'Inspect the attached image(s) and address whatever is shown from first principles.' });
  }
  for (const url of validUrls) {
    const parsed = parseImageDataUrl(url);
    if (parsed) input.push({ type: 'image', mime_type: parsed.mimeType, data: parsed.data });
  }
  return input;
}

const readAsDataUrl = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result || ''));
  reader.onerror = () => reject(reader.error || new Error('Failed to read image file.'));
  reader.readAsDataURL(file);
});

async function decodeToCanvasSource(file) {
  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(file);
    return { source: bmp, width: bmp.width, height: bmp.height, cleanup: () => bmp.close?.() };
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed.'));
      el.src = objectUrl;
    });
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

const encodedByteSize = (dataUrl, fallbackBytes) => {
  const parsed = parseImageDataUrl(dataUrl);
  return parsed ? Math.round((parsed.data.length * 3) / 4) : (Number(fallbackBytes) || 0);
};

export async function fileToImageAttachment(file) {
  const check = validateImageFile(file);
  if (!check.ok) throw new Error(check.error);

  const origMime = check.mimeType;
  const origSize = Number(file.size) || 0;
  const shouldCanvas = typeof document !== 'undefined'
    && (RASTER_CANVAS_MIMES.has(origMime) || (origMime === 'image/gif' && origSize > GIF_COMPRESS_THRESHOLD));

  if (shouldCanvas) {
    let decoded = null;
    try {
      decoded = await decodeToCanvasSource(file);
      const { width, height, resized } = computeScaledDimensions(decoded.width, decoded.height, MAX_IMAGE_DIMENSION);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const keepPng = !resized && origMime === 'image/png' && origSize <= SMALL_PNG_MAX_BYTES;
        if (!keepPng) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
        }
        ctx.drawImage(decoded.source, 0, 0, width, height);
        const targetMime = keepPng ? 'image/png' : 'image/jpeg';
        const dataUrl = keepPng
          ? canvas.toDataURL('image/png')
          : canvas.toDataURL('image/jpeg', JPEG_QUALITY);
        return {
          id: `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
          name: file.name || 'pasted-image.png',
          mimeType: targetMime,
          dataUrl,
          width,
          height,
          sizeBytes: encodedByteSize(dataUrl, origSize),
        };
      }
    } catch {
      /* Fall through to direct Data URL read for undecodable formats */
    } finally {
      decoded?.cleanup?.();
    }
  }

  let dataUrl = await readAsDataUrl(file);
  if (dataUrl.startsWith('data:;base64,') || dataUrl.startsWith('data:application/octet-stream;base64,')) {
    dataUrl = `data:${origMime}${dataUrl.slice(dataUrl.indexOf(';base64,'))}`;
  }
  return {
    id: `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    name: file.name || 'pasted-image.png',
    mimeType: origMime,
    dataUrl,
    width: null,
    height: null,
    sizeBytes: encodedByteSize(dataUrl, origSize),
  };
}
