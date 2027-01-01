import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { splitMathSegments, renderMathToHtml } from '../src/lib/mathText.js';
import {
  DAY_MS, DEFAULT_EASE_FACTOR, MIN_EASE_FACTOR,
  isCurioDue, computeSm2Review, formatIntervalLabel, formatDueBadge,
} from '../src/lib/sm2.js';
import { normalizeCurio, toFirestoreCurio, buildBackup, normalizeBackup } from '../src/lib/schema.js';

test('splitMathSegments handles inline, display, multi-line, escaped dollars, and skips currency', () => {
  assert.deepEqual(splitMathSegments('Energy is $E=mc^2$ today.'), [
    { type: 'text', value: 'Energy is ' },
    { type: 'math-inline', value: 'E=mc^2' },
    { type: 'text', value: ' today.' },
  ]);

  assert.deepEqual(splitMathSegments('Block:\n$$\n\\frac{a}{b}\n$$'), [
    { type: 'text', value: 'Block:\n' },
    { type: 'math-display', value: '\\frac{a}{b}' },
  ]);

  assert.deepEqual(splitMathSegments('Price is \\$50 total'), [
    { type: 'text', value: 'Price is $50 total' },
  ]);

  // Currency false positives must stay plain text
  const curr1 = splitMathSegments('Costs $5 and $10 respectively');
  assert.equal(curr1.every((s) => s.type === 'text'), true);

  const curr2 = splitMathSegments('Range ($5-$10)');
  assert.equal(curr2.every((s) => s.type === 'text'), true);

  // Unclosed $$ stays literal text
  const unclosed = splitMathSegments('Literal $$ here');
  assert.equal(unclosed.every((s) => s.type === 'text'), true);
});

test('renderMathToHtml outputs KaTeX markup and tolerates syntax errors', () => {
  const inlineHtml = renderMathToHtml('x^2 + 1', false);
  assert.match(inlineHtml, /katex/);
  const displayHtml = renderMathToHtml('\\int_0^1 x\\,dx', true);
  assert.match(displayHtml, /katex-display/);
  const brokenHtml = renderMathToHtml('\\unknowncmd{', false);
  assert.match(brokenHtml, /katex/);
});

test('SM-2 scheduler computes all 4 ratings, enforces ease floor, and checks due status', () => {
  const now = 1_700_000_000_000;
  const fresh = { status: 'corrupted', drillable: true, streak: 0 };
  assert.equal(isCurioDue(fresh, now), true);
  assert.equal(isCurioDue({ drillable: false, status: 'corrupted' }, now), false);
  assert.equal(isCurioDue({ drillable: true, status: 'repaired', nextReviewAt: null }, now), false);
  assert.equal(isCurioDue({ drillable: true, status: 'repaired', nextReviewAt: now - 1 }, now), true);
  assert.equal(isCurioDue({ drillable: true, status: 'repaired', nextReviewAt: now + DAY_MS }, now), false);

  const good1 = computeSm2Review(fresh, 'good', now);
  assert.equal(good1.status, 'repaired');
  assert.equal(good1.intervalDays, 1);
  assert.equal(good1.streak, 1);
  assert.equal(good1.easeFactor, DEFAULT_EASE_FACTOR);
  assert.equal(good1.nextReviewAt, now + DAY_MS);

  const good2 = computeSm2Review(good1, 'good', now);
  assert.equal(good2.intervalDays, 6);
  assert.equal(good2.streak, 2);

  const good3 = computeSm2Review(good2, 'good', now);
  assert.equal(good3.intervalDays, 15);

  const easy = computeSm2Review(fresh, 'easy', now);
  assert.equal(easy.intervalDays, 4);
  assert.equal(easy.easeFactor, 2.65);

  const hard = computeSm2Review(good2, 'hard', now);
  assert.equal(hard.intervalDays, 7);
  assert.equal(hard.easeFactor, 2.35);

  const again = computeSm2Review({ ...good2, easeFactor: 1.35 }, 'again', now);
  assert.equal(again.status, 'corrupted');
  assert.equal(again.streak, 0);
  assert.equal(again.intervalDays, 0);
  assert.equal(again.easeFactor, MIN_EASE_FACTOR);
  assert.equal(again.nextReviewAt, now);

  assert.equal(formatIntervalLabel(0), 'Now');
  assert.equal(formatIntervalLabel(6), '6d');
  assert.equal(formatIntervalLabel(14), '2w');
  assert.equal(formatIntervalLabel(45), '1.5mo');
  assert.equal(formatDueBadge({ drillable: true, status: 'repaired', nextReviewAt: now - 3 * DAY_MS }, now).label, 'OVERDUE 3d');
  assert.equal(formatDueBadge({ drillable: true, status: 'repaired', nextReviewAt: now + 2 * DAY_MS }, now).label, 'IN 2D');
});

test('schema adapter defaults SM-2 fields for legacy docs and round-trips active schedules', () => {
  const legacy = normalizeCurio({ id: 'c_old', title: 'Legacy', status: 'repaired' });
  assert.equal(legacy.nextReviewAt, null);
  assert.equal(legacy.intervalDays, 0);
  assert.equal(legacy.easeFactor, DEFAULT_EASE_FACTOR);

  const legacyFs = toFirestoreCurio(legacy);
  assert.equal('nextReviewAt' in legacyFs, false);
  assert.equal('intervalDays' in legacyFs, false);
  assert.equal('easeFactor' in legacyFs, false);

  const scheduled = normalizeCurio({
    id: 'c_sm2',
    title: 'SM2',
    status: 'repaired',
    nextReviewAt: 1_750_000_000_000,
    intervalDays: 6,
    easeFactor: 2.65,
  });
  const fsDoc = toFirestoreCurio(scheduled);
  assert.equal(fsDoc.nextReviewAt, 1_750_000_000_000);
  assert.equal(fsDoc.intervalDays, 6);
  assert.equal(fsDoc.easeFactor, 2.65);

  const backup = buildBackup({ sectors: [], curios: [scheduled], queue: [], countdowns: [], profile: { xp: 10, soundEnabled: false, scratchpad: '' } });
  const restored = normalizeBackup(backup);
  assert.equal(restored.curios[0].intervalDays, 6);
  assert.equal(restored.curios[0].easeFactor, 2.65);
  assert.equal(restored.curios[0].nextReviewAt, 1_750_000_000_000);
});

test('public/manifest.json is valid PWA metadata with relative paths', () => {
  const raw = readFileSync(new URL('../public/manifest.json', import.meta.url), 'utf8');
  const manifest = JSON.parse(raw);
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.theme_color, '#09090f');
  assert.equal(manifest.background_color, '#09090f');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0);
  assert.equal(manifest.icons[0].src, './icon.svg');
});
