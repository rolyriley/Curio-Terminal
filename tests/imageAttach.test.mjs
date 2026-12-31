import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_IMAGES_PER_MESSAGE,
  MAX_RAW_IMAGE_BYTES,
  validateImageFile,
  parseImageDataUrl,
  normalizeImageUrls,
  buildMultimodalUserInput,
} from '../src/lib/imageAttach.js';

const PNG_1 = 'data:image/png;base64,AAAA';
const JPG_1 = 'data:image/jpeg;base64,BBBB';
const WEBP_1 = 'data:image/webp;base64,CCCC';
const GIF_1 = 'data:image/gif;base64,DDDD';
const BMP_1 = 'data:image/bmp;base64,EEEE';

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
  assert.equal(
    validateImageFile({ type: 'image/png', name: 'huge.png', size: MAX_RAW_IMAGE_BYTES + 1 }).ok,
    false,
  );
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
      images: [
        PNG_1,
        { dataUrl: JPG_1 },
        'not-a-data-url',
        { dataUrl: 'data:text/plain;base64,ZZZZ' },
        WEBP_1,
        GIF_1,
        BMP_1,
      ],
    }),
    [PNG_1, JPG_1, WEBP_1, GIF_1],
  );
  assert.equal(MAX_IMAGES_PER_MESSAGE, 4);
});

test('buildMultimodalUserInput orders metadata, text, and images and injects default prompt for images-only', () => {
  assert.deepEqual(
    buildMultimodalUserInput({
      metadataText: '[META]',
      text: 'Check this circuit',
      imageUrls: [PNG_1, JPG_1],
    }),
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
