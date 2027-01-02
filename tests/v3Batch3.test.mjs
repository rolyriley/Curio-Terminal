import test from 'node:test';
import assert from 'node:assert/strict';
import { detectCommandWord, checkCommandWordCalibration } from '../src/lib/commandWordChecker.js';
import { hasClozeSpans, parseClozeSpec, parseClozeSpecWithFallback } from '../src/lib/clozeParser.js';
import { resolveDailyObjectives } from '../src/lib/dailyObjectives.js';
import { buildGraphData, resolveCurioNodeColor } from '../src/components/graph/graphBuilder.js';

test('IGCSE command-word calibration checker detects keywords and flags mismatches', () => {
  assert.equal(detectCommandWord('Explain why convection occurs in liquids'), 'Explain');
  assert.equal(detectCommandWord('State the SI unit of pressure'), 'State');

  const explainBad = checkCommandWordCalibration('Explain why hot air rises', 'Hot air is less dense.');
  assert.ok(explainBad.warnings.some((w) => w.code === 'CMD_MISSING_CAUSAL'));

  const explainGood = checkCommandWordCalibration(
    'Explain why hot air rises',
    'Hot air expands so its density decreases; therefore the upward buoyant force causes it to rise.',
  );
  assert.equal(explainGood.warnings.length, 0);

  const stateLong = checkCommandWordCalibration(
    'State the unit of force',
    'The unit of force is the newton. This was named after Isaac Newton. It is defined in terms of mass multiplied by acceleration in SI units.',
  );
  assert.ok(stateLong.warnings.some((w) => w.code === 'CMD_TOO_LONG'));

  const calcNoUnit = checkCommandWordCalibration('Calculate the speed', '12.5');
  assert.ok(calcNoUnit.warnings.some((w) => w.code === 'CMD_MISSING_UNIT'));
});

test('clozeParser parses explicit {{keyword}} spans and offers fallback masking', () => {
  assert.equal(hasClozeSpans('Acceleration is {{rate of change}} of {{velocity}}.'), true);
  const parsed = parseClozeSpec('F = {{ma}}, unit {{N}}');
  assert.equal(parsed.hasExplicitCloze, true);
  assert.equal(parsed.clozeCount, 2);
  assert.deepEqual(
    parsed.segments.filter((s) => s.type === 'cloze').map((s) => s.value),
    ['ma', 'N'],
  );

  const fallback = parseClozeSpecWithFallback('Momentum equals mass multiplied by velocity 10 m/s');
  assert.equal(fallback.hasExplicitCloze, false);
  assert.ok(fallback.clozeCount > 0);
});

test('resolveDailyObjectives preserves same-day tasks and auto-resets each local morning', () => {
  const saved = {
    dateKey: '2027-01-01',
    items: [
      { id: 'obj_1', text: 'Finish 0625/42', done: true },
      { id: 'obj_2', text: 'Tune PID loop', done: false },
      { id: 'obj_3', text: 'Review 15 cards', done: true },
    ],
  };
  assert.equal(resolveDailyObjectives(saved, '2027-01-01').items[0].text, 'Finish 0625/42');
  const nextDay = resolveDailyObjectives(saved, '2027-01-02');
  assert.equal(nextDay.dateKey, '2027-01-02');
  assert.equal(nextDay.items.every((it) => it.text === '' && it.done === false), true);
});

test('Knowledge Graph buildGraphData supports 1-hop/2-hop focus bubble and dynamic color modes', () => {
  const now = 1_800_000_000_000;
  const sectors = [{ id: 's_phy', name: 'Physics', icon: '⚛', color: 'cyan' }];
  const curios = [
    { id: 'c1', title: 'A', sectorId: 's_phy', status: 'repaired', drillable: true, linkedIds: ['c2'], tags: [], updatedAt: now - 3600_000 },
    { id: 'c2', title: 'B', sectorId: 's_phy', status: 'corrupted', drillable: true, linkedIds: ['c1', 'c3'], tags: [], updatedAt: now - 10 * 86400_000 },
    { id: 'c3', title: 'C', sectorId: 's_phy', status: 'repaired', drillable: true, linkedIds: ['c2'], tags: [], updatedAt: now - 40 * 86400_000 },
  ];

  const hop1 = buildGraphData({ sectors, curios, opts: { showSectors: false, showTags: false }, localRootId: 'c1', localDepth: 1, nowMs: now });
  assert.deepEqual(hop1.nodes.map((n) => n.id).sort(), ['c1', 'c2']);

  const hop2 = buildGraphData({ sectors, curios, opts: { showSectors: false, showTags: false }, localRootId: 'c1', localDepth: 2, nowMs: now });
  assert.deepEqual(hop2.nodes.map((n) => n.id).sort(), ['c1', 'c2', 'c3']);

  assert.equal(resolveCurioNodeColor(curios[0], sectors[0], 'recency', now), '#22d3ee');
  assert.equal(resolveCurioNodeColor(curios[2], sectors[0], 'recency', now), '#f43f5e');
  assert.equal(resolveCurioNodeColor(curios[1], sectors[0], 'sm2', now), '#fb7185');
  assert.notEqual(resolveCurioNodeColor(curios[1], sectors[0], 'subject', now), '#fb7185');
});
