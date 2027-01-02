import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { calculateMolarMass } from '../src/lib/molarMass.js';
import { evaluateScientific, convertBases } from '../src/lib/scientificCalc.js';
import { generateTruthTable } from '../src/lib/logicGateParser.js';
import { predictGrade, computeSyllabusCoverage, normalizePastPaper } from '../src/lib/pastPaperModel.js';
import { buildErrorAnalytics, buildStudyActivityHeatmap } from '../src/lib/activityAnalytics.js';

test('Batch 4: static zero-eval verification on all parser modules', () => {
  const files = [
    'src/lib/safeMathParser.js',
    'src/lib/scientificCalc.js',
    'src/lib/molarMass.js',
    'src/lib/logicGateParser.js',
  ];
  for (const rel of files) {
    const content = fs.readFileSync(path.resolve(rel), 'utf8');
    // Strip comments before checking for dangerous constructs
    const code = content
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    assert.equal(/\beval\s*\(/.test(code), false, `${rel} must never call eval()`);
    assert.equal(/\bnew\s+Function\s*\(/.test(code), false, `${rel} must never use new Function()`);
  }
});

test('Batch 4: calculateMolarMass handles hydrates, parentheses, and rejects invalid formulas', () => {
  const hydrate = calculateMolarMass('CuSO4.5H2O');
  assert.equal(hydrate.ok, true);
  // 63.546 + 32.06 + 4*15.999 + 5*(2*1.008 + 15.999) = 249.677
  assert.ok(Math.abs(hydrate.molarMass - 249.677) < 0.05, `got ${hydrate.molarMass}`);
  assert.equal(hydrate.elements.length, 4);

  const nitrate = calculateMolarMass('Ca(NO3)2');
  assert.equal(nitrate.ok, true);
  // 40.078 + 2*(14.007 + 3*15.999) = 164.086
  assert.ok(Math.abs(nitrate.molarMass - 164.086) < 0.05, `got ${nitrate.molarMass}`);

  const bad = calculateMolarMass('Cu(SO4');
  assert.equal(bad.ok, false);
  const unknown = calculateMolarMass('Zz2O');
  assert.equal(unknown.ok, false);
});

test('Batch 4: evaluateScientific and convertBases handle DEG/RAD, SI prefixes, Ans, factorial', () => {
  const deg = evaluateScientific('sin(30)', { angleMode: 'DEG' });
  assert.equal(deg.ok, true);
  assert.ok(Math.abs(deg.value - 0.5) < 1e-9);

  const rad = evaluateScientific('sin(pi / 2)', { angleMode: 'RAD' });
  assert.equal(rad.ok, true);
  assert.ok(Math.abs(rad.value - 1) < 1e-9);

  const si = evaluateScientific('2k * 5m', { angleMode: 'DEG' });
  assert.equal(si.ok, true);
  assert.equal(si.value, 10);

  const withAns = evaluateScientific('ans + 5!', { ans: 10 });
  assert.equal(withAns.ok, true);
  assert.equal(withAns.value, 130);

  const forbidden = evaluateScientific('constructor()');
  assert.equal(forbidden.ok, false);

  const conv = convertBases('255', 10);
  assert.equal(conv.ok, true);
  assert.equal(conv.hex, '0xFF');
  assert.equal(conv.bin, '1111 1111');
  assert.equal(convertBases('1010', 2).dec, '10');
  assert.equal(convertBases('1A', 16).dec, '26');
  assert.equal(convertBases('12', 2).ok, false);
});

test('Batch 4: generateTruthTable evaluates all 7 gates and enforces 5-variable cap', () => {
  const xor = generateTruthTable('A XOR B');
  assert.equal(xor.ok, true);
  assert.deepEqual(xor.minterms, [1, 2]);

  const xnor = generateTruthTable('A XNOR B');
  assert.deepEqual(xnor.minterms, [0, 3]);

  const nand = generateTruthTable('A NAND B');
  assert.deepEqual(nand.minterms, [0, 1, 2]);

  const nor = generateTruthTable('A NOR B');
  assert.deepEqual(nor.minterms, [0]);

  const combo = generateTruthTable('(A AND B) OR NOT C');
  assert.equal(combo.ok, true);
  assert.equal(combo.rows.length, 8);
  assert.equal(combo.minterms.includes(7), true);
  assert.equal(combo.minterms.includes(0), true);

  const tooMany = generateTruthTable('A AND B AND C AND D AND E AND F');
  assert.equal(tooMany.ok, false);
  assert.match(tooMany.error, /5/);
});

test('Batch 4: past papers, syllabus coverage, error analytics, and 16-week heatmap', () => {
  const paper = normalizePastPaper({
    id: 'pp1',
    subject: 'Physics',
    paperCode: '0625/42 M/J 2025',
    rawScore: 68,
    maxMarks: 80,
    errors: { Careless: 4, Forgotten: 5, Unlearned: 3 },
    tags: ['waves'],
    loggedAt: new Date(2027, 0, 2, 14, 0).getTime(),
  });
  assert.equal(paper.pct, 85);
  assert.equal(predictGrade(paper.pct, 'Physics'), 'A*');

  const cov = computeSyllabusCoverage(
    [
      { id: 's1', subject: 'Physics', chapter: 'Waves', keyword: 'waves', done: false },
      { id: 's2', subject: 'Physics', chapter: 'Nuclear', keyword: 'nuclear', done: false },
    ],
    [{ id: 'c1', title: 'Wave Equation', tags: ['waves'], status: 'repaired' }],
    [paper],
  );
  assert.equal(cov[0].status, 'mastered');
  assert.equal(cov[0].paperHits, 1);
  assert.equal(cov[1].status, 'blind-spot');

  const nowMs = new Date(2027, 0, 2, 15, 0).getTime();
  const reviewLogs = [
    { curioId: 'c1', rating: 'again', errorTag: 'Careless', subject: 'Physics', chapter: 'Waves', ts: nowMs - 3600000 },
    { curioId: 'c1', rating: 'good', subject: 'Physics', chapter: 'Waves', ts: nowMs - 1800000 },
  ];
  const err = buildErrorAnalytics({ reviewLogs, pastPapers: [paper], nowMs });
  assert.equal(err.totalErrors, 13);
  assert.equal(err.accuracy7d, 50);
  assert.equal(err.byHour[14].total, 13);

  const heat = buildStudyActivityHeatmap({
    reviewLogs,
    pastPapers: [paper],
    focusSessions: [{ mode: 'pomodoro', actualMin: 25, endedAt: nowMs }],
    weeks: 16,
    nowMs,
  });
  assert.equal(heat.columns.length, 16);
  assert.equal(heat.days.length, 112);
  assert.equal(heat.streak, 1);
  assert.equal(heat.totalFocusMin, 25);
});
