import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSerialPlotterLine, buildSerialCsv } from '../src/lib/serialParser.js';
import { computeGearboxMetrics, sampleMotionProfiles, generateEsp32CppConstants } from '../src/lib/motionProfile.js';
import {
  computePrintCostMyr,
  detectGpioDuplicates,
  computeBatteryRuntime,
  findVoltageDividerPair,
  ESP32_S3_ZERO_PINS,
} from '../src/lib/workshopMath.js';
import { tokenizeCode } from '../src/lib/codeHighlight.js';

test('Batch 6: serial plotter parses key:val, key=val, JSON, and builds CSV', () => {
  assert.deepEqual(parseSerialPlotterLine('temp:42.5,rpm:180'), { temp: 42.5, rpm: 180 });
  assert.deepEqual(parseSerialPlotterLine('{"j1":15.2,"j2":-30}'), { j1: 15.2, j2: -30 });
  assert.deepEqual(parseSerialPlotterLine('err=-1.2e-2'), { err: -0.012 });
  assert.equal(parseSerialPlotterLine('plain boot banner'), null);

  const csv = buildSerialCsv([
    { ts: '10:00:00', raw: 'a:1,b:2', values: { a: 1, b: 2 } },
  ]);
  assert.match(csv, /timestamp,raw,a,b/);
  assert.match(csv, /10:00:00,"a:1,b:2",1,2/);
});

test('Batch 6: gearbox metrics, motion profile, and ESP32 C++ constant generation', () => {
  const m = computeGearboxMetrics({ stepsPerRev: 200, microstepping: 16, gearRatio: 10, maxMotorRpm: 600, efficiency: 0.78 });
  assert.equal(m.microstepsPerOutputRev, 32000);
  assert.equal(m.maxOutputRpm, 60);
  assert.equal(m.torqueMultiplier, 7.8);

  const prof = sampleMotionProfiles({ distanceDeg: 90, maxVelDegS: 180, accelDegS2: 360 });
  assert.ok(prof.totalTimeTrapSec > 0);
  assert.ok(prof.totalTimeSCurveSec >= prof.totalTimeTrapSec);

  const cpp = generateEsp32CppConstants({ name: 'shoulder', gearRatio: 10 });
  assert.match(cpp, /constexpr float\s+SHOULDER_GEAR_RATIO\s+=\s+10\.000f/);
  assert.match(cpp, /SHOULDER_STEPS_PER_DEG/);
});

test('Batch 6: print cost, GPIO conflicts, battery runtime, voltage divider & code tokenizer', () => {
  assert.equal(computePrintCostMyr(250, 48), 12);

  const dups = detectGpioDuplicates([
    { board: 's3-zero', gpio: 1, signal: 'A' },
    { board: 's3-zero', gpio: 1, signal: 'B' },
    { board: 'devkit', gpio: 1, signal: 'C' },
  ]);
  assert.equal(dups.length, 1);
  assert.equal(dups[0].gpio, 1);
  assert.ok(ESP32_S3_ZERO_PINS.some((p) => p.gpio === 21));

  const rt = computeBatteryRuntime({ cellsSeries: 2, cellVoltage: 3.7, capacityMah: 3000, avgCurrentMa: 500, peakCurrentMa: 3000, buckEfficiency: 0.9, usableFraction: 0.8 });
  assert.ok(rt.runtimeHours > 4 && rt.runtimeHours < 5);
  assert.equal(rt.recommendedAwg, '22 AWG');
  assert.equal(rt.fuseRatingA, 4);

  const div = findVoltageDividerPair(8.4, 3.3);
  assert.ok(div && Math.abs(div.vout - 3.3) < 0.15);

  const toks = tokenizeCode('const x = 42; // hi');
  assert.ok(toks.some((t) => t.type === 'keyword' && t.text === 'const'));
  assert.ok(toks.some((t) => t.type === 'comment'));
});
