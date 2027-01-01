import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  compileSafeExpression,
  evaluateSafeExpression,
  sampleEquationCurve,
  normalizeEquationConfig,
} from '../src/lib/safeMathParser.js';
import { lintRecallAnswer, countSigFigs } from '../src/lib/answerLinter.js';
import { build14DayForecast, computeSmoothedSchedule } from '../src/lib/decayForecast.js';
import {
  normalizeConceptDiff,
  toFirestoreConceptDiff,
  extractBoundaryConditions,
  buildHertaDiffPrompt,
} from '../src/services/diff/diffModel.js';
import { toFirestoreCurio, normalizeCurio } from '../src/lib/schema.js';
import { DAY_MS } from '../src/lib/sm2.js';

test('safeMathParser evaluates math safely without eval or new Function', () => {
  const src = readFileSync(new URL('../src/lib/safeMathParser.js', import.meta.url), 'utf8');
  const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.equal(/\beval\s*\(|new\s+Function\b/.test(codeOnly), false);

  assert.equal(evaluateSafeExpression('m * v^2 / r', { m: 2, v: 10, r: 5 }), 40);
  assert.equal(evaluateSafeExpression('2^3^2', {}), 512); // right-associative
  assert.equal(evaluateSafeExpression('-3 + 4 * (2 + 1)', {}), 9);
  assert.ok(Math.abs(evaluateSafeExpression('sin(PI / 2) + sqrt(16) + abs(-3) + log(E)', {}) - 9) < 1e-9);
  assert.ok(Math.abs(evaluateSafeExpression('exp(0) + cos(0) + tan(0)', {}) - 2) < 1e-9);

  assert.equal(compileSafeExpression('__proto__ + 1').ok, false);
  assert.equal(compileSafeExpression('constructor()').ok, false);
  assert.equal(compileSafeExpression('alert(1)').ok, false);
  assert.equal(Number.isNaN(evaluateSafeExpression('x / 0', { x: 5 })), true);

  const cfg = normalizeEquationConfig({
    expression: 'm * v^2 / r',
    dependentVar: 'F',
    independentVar: 'v',
    params: [
      { name: 'm', min: 1, max: 5, step: 0.5, default: 2, unit: 'kg' },
      { name: 'v', min: 0, max: 10, step: 1, default: 5, unit: 'm/s' },
      { name: 'r', min: 1, max: 10, step: 1, default: 5, unit: 'm' },
    ],
  });
  const curve = sampleEquationCurve(cfg, { m: 2, v: 5, r: 5 }, 20);
  assert.equal(curve.error, '');
  assert.equal(curve.samples.length, 21);
  assert.equal(curve.currentY, 10);

  // Schema omits equationConfig when absent and round-trips when set
  const legacyBody = toFirestoreCurio({ title: 'Plain', lore: 'a', examSpec: 'b' });
  assert.equal('equationConfig' in legacyBody, false);
  const withEq = toFirestoreCurio(normalizeCurio({ title: 'Eq', lore: 'a', examSpec: 'b', equationConfig: cfg }));
  assert.deepEqual(withEq.equationConfig.expression, 'm * v^2 / r');
});

test('answerLinter detects missing unit, notation slip, prefix slip, sig-fig, sign, and 10^x errors', () => {
  assert.equal(countSigFigs('0.00450'), 3);
  assert.equal(countSigFigs('12.0'), 3);
  assert.equal(countSigFigs('3.00e4'), 3);

  const missingUnit = lintRecallAnswer('9.81', 'g = 9.81 m/s^2');
  assert.ok(missingUnit.warnings.some((w) => w.code === 'MISSING_UNIT'));

  const notationSlip = lintRecallAnswer('12 m s^-1', 'v = 12 m/s');
  assert.ok(notationSlip.warnings.some((w) => w.code === 'UNIT_FORMAT'));

  const prefixSlip = lintRecallAnswer('5 km', 'd = 5000 m');
  assert.ok(prefixSlip.warnings.some((w) => w.code === 'PREFIX_SLIP'));

  const sigFig = lintRecallAnswer('9.8 m/s^2', 'g = 9.81 m/s^2');
  assert.ok(sigFig.warnings.some((w) => w.code === 'SIG_FIG_MISMATCH'));

  const signSlip = lintRecallAnswer('4.5 m/s^2', 'a = -4.5 m/s^2');
  assert.ok(signSlip.warnings.some((w) => w.code === 'SIGN_SLIP'));

  const magSlip = lintRecallAnswer('50 m', 'd = 5000 m');
  assert.ok(magSlip.warnings.some((w) => w.code === 'ORDER_OF_MAGNITUDE'));
});

test('decayForecast builds 14-day bars and smooths backlog while preserving SM-2 intervals', () => {
  const now = new Date('2027-01-10T10:00:00Z').getTime();
  const curios = [
    { id: 'c1', status: 'repaired', drillable: true, nextReviewAt: now - 1000, easeFactor: 2.5, intervalDays: 6 },
    { id: 'c2', status: 'corrupted', drillable: true, nextReviewAt: now - 5000, easeFactor: 1.4, intervalDays: 0 },
    { id: 'c3', status: 'repaired', drillable: true, nextReviewAt: now - 2000, easeFactor: 1.6, intervalDays: 4 },
    { id: 'c4', status: 'repaired', drillable: true, nextReviewAt: now + 2 * DAY_MS, easeFactor: 2.5, intervalDays: 10 },
    { id: 'c5', status: 'corrupted', drillable: false, nextReviewAt: 0, easeFactor: 2.5, intervalDays: 0 },
  ];

  const forecast = build14DayForecast(curios, now);
  assert.equal(forecast.days.length, 14);
  assert.equal(forecast.days[0].count, 3);
  assert.equal(forecast.days[2].count, 1);

  const plan = computeSmoothedSchedule(curios, { dailyCap: 2, now });
  assert.equal(plan.beforePeak, 3);
  assert.equal(plan.afterPeak, 2);
  assert.equal(plan.movedCount, 1);
  // c2 (corrupted) and c3 (ease 1.6) stay on Today; c1 (ease 2.5) gets shifted forward
  assert.equal(plan.updates[0].id, 'c1');
  assert.equal(plan.updates[0].toOffset, 1);
  assert.equal('intervalDays' in plan.updates[0], false);
  assert.equal('easeFactor' in plan.updates[0], false);
});

test('conceptDiff model sanitizes base64, extracts boundary conditions, and builds Herta prompt', () => {
  const b64 = 'data:image/png;base64,ABCDEF';
  const stored = toFirestoreConceptDiff(normalizeConceptDiff({
    id: 'diff_1',
    curioAId: 'a',
    curioBId: 'b',
    titleA: 'Hooke Law',
    titleB: 'Young Modulus',
    notes: `Check diagram ${b64}`,
  }));
  assert.equal('id' in stored, false);
  assert.equal(stored.notes.includes('data:image/'), false);

  const cond = extractBoundaryConditions({
    lore: 'Valid only for small elastic deformations below the proportional limit.',
    examSpec: 'F = kx',
  });
  assert.match(cond, /proportional limit/i);

  const prompt = buildHertaDiffPrompt(
    { title: 'A', lore: 'Lore A', examSpec: 'Spec A', negativeTrap: 'Trap A' },
    { title: 'B', lore: 'Lore B', examSpec: 'Spec B', negativeTrap: 'Trap B' },
  );
  assert.match(prompt, /\[CONCEPT A\] A/);
  assert.match(prompt, /\[CONCEPT B\] B/);
  assert.match(prompt, /mark-scheme/i);
});
