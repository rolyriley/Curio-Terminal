import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MAX_IMAGES_PER_MESSAGE,
  MAX_RAW_IMAGE_BYTES,
  MAX_IMAGE_DIMENSION,
  JPEG_QUALITY,
  validateImageFile,
  computeScaledDimensions,
  extractClipboardImageFiles,
  stripBase64ImagesForStorage,
  sanitizeMessagesForStorage,
  parseImageDataUrl,
  normalizeImageUrls,
  buildMultimodalUserInput,
} from '../src/lib/imageAttach.js';
import { toFirestoreCurio, toFirestoreQueueItem, toFirestoreProfile } from '../src/lib/schema.js';

const PNG_1 = 'data:image/png;base64,AAAA';
const JPG_1 = 'data:image/jpeg;base64,BBBB';
const WEBP_1 = 'data:image/webp;base64,CCCC';
const GIF_1 = 'data:image/gif;base64,DDDD';
const BMP_1 = 'data:image/bmp;base64,EEEE';

test('downscaling constants match 1536px max dimension and JPEG 0.85 quality', () => {
  assert.equal(MAX_IMAGE_DIMENSION, 1536);
  assert.equal(JPEG_QUALITY, 0.85);
});

test('computeScaledDimensions preserves aspect ratio and avoids upscaling', () => {
  assert.deepEqual(computeScaledDimensions(800, 600), { width: 800, height: 600, resized: false });
  assert.deepEqual(computeScaledDimensions(1536, 1024), { width: 1536, height: 1024, resized: false });
  assert.deepEqual(computeScaledDimensions(4032, 3024), { width: 1536, height: 1152, resized: true });
  assert.deepEqual(computeScaledDimensions(3024, 4032), { width: 1152, height: 1536, resized: true });
  assert.deepEqual(computeScaledDimensions(3072, 3072), { width: 1536, height: 1536, resized: true });
});

test('extractClipboardImageFiles supports items, files fallback, and mixed text detection', () => {
  const shot = { name: 'clip.png', type: 'image/png', size: 1200 };
  const fromItems = extractClipboardImageFiles({
    items: [{ kind: 'file', type: 'image/png', getAsFile: () => shot }],
    files: [],
    getData: () => '',
  });
  assert.deepEqual(fromItems, { files: [shot], hasPlainText: false });

  const photo = { name: 'wiring.jpg', type: 'image/jpeg', size: 5000 };
  const fromFiles = extractClipboardImageFiles({
    items: [],
    files: [photo, { name: 'notes.txt', type: 'text/plain', size: 12 }],
    getData: (t) => (t === 'text/plain' ? 'Check R1' : ''),
  });
  assert.deepEqual(fromFiles, { files: [photo], hasPlainText: true });

  const textOnly = extractClipboardImageFiles({
    items: [{ kind: 'string', type: 'text/plain', getAsFile: () => null }],
    files: [],
    getData: () => 'hello',
  });
  assert.deepEqual(textOnly, { files: [], hasPlainText: true });
});

test('stripBase64ImagesForStorage and sanitizeMessagesForStorage remove raw base64 blobs', () => {
  assert.equal(stripBase64ImagesForStorage('Normal F = ma note'), 'Normal F = ma note');
  assert.equal(
    stripBase64ImagesForStorage(`Look: ${PNG_1} and ${JPG_1}!`),
    'Look: [Image attached] and [Image attached]!',
  );

  const cleaned = sanitizeMessagesForStorage([
    { id: '1', role: 'user', text: '', imageUrl: PNG_1, imageUrls: [PNG_1, JPG_1] },
    { id: '2', role: 'user', text: `See ${WEBP_1}`, imageUrl: WEBP_1, imageUrls: [WEBP_1] },
    { id: '3', role: 'herta', text: 'Analysis', imageUrl: null, imageUrls: [] },
  ]);
  assert.equal(cleaned[0].text, '[Image attached]');
  assert.equal(cleaned[0].imageUrl, null);
  assert.deepEqual(cleaned[0].imageUrls, []);
  assert.equal(cleaned[0].imageCount, 2);
  assert.equal(cleaned[1].text, 'See [Image attached]');
  assert.equal(cleaned[1].imageCount, 1);
  assert.equal(cleaned[2].text, 'Analysis');
  assert.equal('imageCount' in cleaned[2], false);
});

test('Firestore writers strip accidental base64 image URIs while preserving normal text', () => {
  const c = toFirestoreCurio({
    title: 'Wiring',
    lore: `Diagram: ${JPG_1}`,
    examSpec: 'V = IR',
    negativeTrap: `Check ${PNG_1}`,
  });
  assert.equal(c.lore, 'Diagram: [Image attached]');
  assert.equal(c.examSpec, 'V = IR');
  assert.equal(c.negativeTrap, 'Check [Image attached]');

  assert.equal(toFirestoreQueueItem({ text: `Photo ${WEBP_1}` }).text, 'Photo [Image attached]');
  assert.equal(toFirestoreProfile({ xp: 10, scratchpad: `Snap ${PNG_1}` }).scratchpad, 'Snap [Image attached]');
});

test('hertaStore never persists chat images to localStorage or CloudSync', () => {
  const src = readFileSync(new URL('../src/store/hertaStore.js', import.meta.url), 'utf8');
  const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.equal(/localStorage|CloudSync/.test(codeOnly), false);
});

test('validateImageFile accepts supported types, infers from extension, and rejects SVG/PDF/oversized', () => {
  assert.equal(validateImageFile({ type: 'image/png', name: 'a.png', size: 1024 }).ok, true);
  assert.equal(validateImageFile({ type: 'image/jpeg', name: 'a.jpg', size: 1024 }).ok, true);
  assert.equal(validateImageFile({ type: 'image/webp', name: 'a.webp', size: 1024 }).ok, true);
  assert.equal(validateImageFile({ type: 'image/gif', name: 'a.gif', size: 1024 }).ok, true);
  assert.deepEqual(
    validateImageFile({ type: '', name: 'photo.HEIC', size: 512 }),
    { ok: true, mimeType: 'image/heic' },
  );
  assert.equal(validateImageFile({ type: 'image/svg+xml', name: 'bad.svg', size: 200 }).ok, false);
  assert.equal(validateImageFile({ type: 'application/pdf', name: 'doc.pdf', size: 200 }).ok, false);
  assert.equal(validateImageFile({ type: '', name: 'noext', size: 200 }).ok, false);
  assert.equal(validateImageFile(null).ok, false);
  assert.equal(validateImageFile({ type: 'image/png', name: 'huge.png', size: MAX_RAW_IMAGE_BYTES + 1 }).ok, false);
});

test('parseImageDataUrl parses valid base64 image data URLs and rejects invalid strings', () => {
  assert.deepEqual(parseImageDataUrl(PNG_1), { mimeType: 'image/png', data: 'AAAA' });
  assert.deepEqual(parseImageDataUrl(JPG_1), { mimeType: 'image/jpeg', data: 'BBBB' });
  assert.deepEqual(parseImageDataUrl(WEBP_1), { mimeType: 'image/webp', data: 'CCCC' });
  assert.equal(parseImageDataUrl('data:text/plain;base64,AAAA'), null);
  assert.equal(parseImageDataUrl('data:image/png,notbase64'), null);
  assert.equal(parseImageDataUrl('https://example.com/a.png'), null);
  assert.equal(parseImageDataUrl(''), null);
  assert.equal(parseImageDataUrl(null), null);
});

test('normalizeImageUrls handles single url, object arrays, deduplication, invalid filtering, and cap', () => {
  assert.deepEqual(normalizeImageUrls({ imageDataUrl: PNG_1 }), [PNG_1]);
  assert.deepEqual(
    normalizeImageUrls({
      imageDataUrl: PNG_1,
      images: [PNG_1, { dataUrl: JPG_1 }, 'not-a-data-url', { dataUrl: 'data:text/plain;base64,ZZZZ' }, WEBP_1, GIF_1, BMP_1],
    }),
    [PNG_1, JPG_1, WEBP_1, GIF_1],
  );
  assert.equal(MAX_IMAGES_PER_MESSAGE, 4);
});

test('buildMultimodalUserInput orders metadata, text, and images and injects default prompt for images-only', () => {
  assert.deepEqual(
    buildMultimodalUserInput({ metadataText: '[META]', text: 'Check this circuit', imageUrls: [PNG_1, JPG_1] }),
    [
      { type: 'text', text: '[META]' },
      { type: 'text', text: 'Check this circuit' },
      { type: 'image', mime_type: 'image/png', data: 'AAAA' },
      { type: 'image', mime_type: 'image/jpeg', data: 'BBBB' },
    ],
  );
  assert.deepEqual(
    buildMultimodalUserInput({ text: '   ', imageUrls: [WEBP_1] }),
    [
      { type: 'text', text: 'Inspect the attached image(s) and address whatever is shown from first principles.' },
      { type: 'image', mime_type: 'image/webp', data: 'CCCC' },
    ],
  );
  assert.deepEqual(buildMultimodalUserInput({ text: 'Hello' }), [{ type: 'text', text: 'Hello' }]);
});
