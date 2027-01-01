import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  IMAGE_TOKEN_WEIGHT,
  AMBER_TOKEN_THRESHOLD,
  RED_TOKEN_THRESHOLD,
  formatTokenLabel,
  estimateThreadTokens,
} from '../src/lib/contextWeight.js';
import { filterPanicSheetCurios } from '../src/lib/panicSheet.js';

test('estimateThreadTokens computes text + image weight and normal/amber/red thresholds', () => {
  assert.equal(formatTokenLabel(420), '~420 tok');
  assert.equal(formatTokenLabel(4200), '~4.2k tok');

  const normal = estimateThreadTokens({
    systemInstruction: 'a'.repeat(400),
    messages: [
      { role: 'user', text: 'b'.repeat(800), imageCount: 2 },
      { role: 'herta', synthetic: true, text: 'c'.repeat(50000) }, // ignored
    ],
    stagedImagesCount: 1,
  });
  assert.equal(normal.systemTokens, 100);
  assert.equal(normal.historyTokens, 200);
  assert.equal(normal.imageTokens, 3 * IMAGE_TOKEN_WEIGHT);
  assert.equal(normal.level, 'normal');

  const amber = estimateThreadTokens({
    systemInstruction: 'x'.repeat((AMBER_TOKEN_THRESHOLD + 500) * 4),
    messages: [],
  });
  assert.equal(amber.level, 'amber');

  const red = estimateThreadTokens({
    systemInstruction: 'x'.repeat((RED_TOKEN_THRESHOLD + 500) * 4),
    messages: [],
  });
  assert.equal(red.level, 'red');
});

test('filterPanicSheetCurios supports corrupted, due, and subject modes', () => {
  const now = 10_000;
  const curios = [
    { id: '1', title: 'Ohm Law', sectorId: 'phys', drillable: true, status: 'corrupted', nextReviewAt: 5000 },
    { id: '2', title: 'Snell Law', sectorId: 'phys', drillable: true, status: 'repaired', nextReviewAt: 20_000 },
    { id: '3', title: 'PID Loop', sectorId: 'eng', drillable: true, status: 'repaired', nextReviewAt: 8000 },
    { id: '4', title: 'Notes', sectorId: 'eng', drillable: false, status: 'corrupted', nextReviewAt: 0 },
  ];

  assert.deepEqual(
    filterPanicSheetCurios(curios, { filterMode: 'corrupted', now }).map((c) => c.id),
    ['1'],
  );
  assert.deepEqual(
    filterPanicSheetCurios(curios, { filterMode: 'due', now }).map((c) => c.id),
    ['1', '3'],
  );
  assert.deepEqual(
    filterPanicSheetCurios(curios, { filterMode: 'subject', sectorId: 'phys', now }).map((c) => c.id),
    ['1', '2'],
  );
  assert.deepEqual(
    filterPanicSheetCurios(curios, { filterMode: 'subject', sectorId: 'All', now }).map((c) => c.id),
    ['4', '1', '3', '2'],
  );
});

test('index.css contains A4 light-mode @media print rules and storage security invariants stay intact', () => {
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
  assert.match(css, /@page\s*\{[^}]*A4/i);
  assert.match(css, /@media\s+print/);
  assert.match(css, /break-inside:\s*avoid/);
  assert.match(css, /\.no-print\s*\{[^}]*display:\s*none\s*!important/);
  assert.match(css, /\.panic-sheet-document\s+\.rich-math\s+\.katex/);

  const cloudSrc = readFileSync(new URL('../src/services/cloudSync.js', import.meta.url), 'utf8');
  assert.equal(/geminiApiKey|openaiApiKey|anthropicApiKey/.test(cloudSrc), false);
  assert.match(cloudSrc, /toFirestoreInboxItem/);
  assert.match(cloudSrc, /userCol\('scratchInbox'\)/);

  const storeSrc = readFileSync(new URL('../src/store/hertaStore.js', import.meta.url), 'utf8');
  const storeCode = storeSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.equal(/localStorage|CloudSync/.test(storeCode), false);
});
