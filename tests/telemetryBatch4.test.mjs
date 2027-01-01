import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEMO_TELEMETRY_TOPIC,
  generateDemoTelemetryPayload,
  csvEscape,
  buildTelemetryCsv,
} from '../src/lib/telemetryTools.js';

test('generateDemoTelemetryPayload produces realistic 6-DOF ESP32 fields that vary over ticks', () => {
  const s0 = generateDemoTelemetryPayload(0);
  const s1 = generateDemoTelemetryPayload(3);
  assert.equal(s0.topic, DEMO_TELEMETRY_TOPIC);
  const keys = ['temp_c', 'voltage', 'j1', 'j2', 'j3', 'j4', 'j5', 'j6'];
  keys.forEach((k) => {
    assert.equal(typeof s0.payload[k], 'number');
    assert.equal(Number.isFinite(s0.payload[k]), true);
  });
  assert.ok(s0.payload.temp_c >= 30 && s0.payload.temp_c <= 50);
  assert.ok(s0.payload.voltage >= 11 && s0.payload.voltage <= 13);
  assert.notDeepEqual(s0.payload, s1.payload);
});

test('csvEscape properly escapes commas, quotes, newlines, and nullish values', () => {
  assert.equal(csvEscape('plain'), 'plain');
  assert.equal(csvEscape(42.5), '42.5');
  assert.equal(csvEscape(null), '');
  assert.equal(csvEscape(undefined), '');
  assert.equal(csvEscape('a,b'), '"a,b"');
  assert.equal(csvEscape('say "hi"'), '"say ""hi"""');
  assert.equal(csvEscape('line1\nline2'), '"line1\nline2"');
  assert.equal(csvEscape({ k: 1 }), '"{""k"":1}"');
});

test('buildTelemetryCsv handles empty arrays, mixed JSON schemas, and raw strings', () => {
  assert.equal(buildTelemetryCsv([]), 'timestamp_ms,iso_time,topic,raw_payload');

  const csv = buildTelemetryCsv([
    {
      ts: 1700000000000,
      isoTime: '2023-11-14T22:13:20.000Z',
      topic: 'esp32/demo/arm',
      parsed: { temp_c: 38.2, voltage: 11.9 },
      raw: '{"temp_c":38.2,"voltage":11.9}',
    },
    {
      ts: 1700000000500,
      isoTime: '2023-11-14T22:13:20.500Z',
      topic: 'esp32/demo/arm',
      parsed: { temp_c: 38.5, j1: 12.4 },
      raw: '{"temp_c":38.5,"j1":12.4}',
    },
    {
      ts: 1700000001000,
      isoTime: '2023-11-14T22:13:21.000Z',
      topic: 'esp32/log',
      parsed: null,
      raw: 'OK, "BOOT"',
    },
  ]);

  const lines = csv.split('\n');
  assert.equal(lines.length, 4);
  assert.equal(lines[0], 'timestamp_ms,iso_time,topic,temp_c,voltage,j1,raw_payload');
  assert.equal(lines[1], '1700000000000,2023-11-14T22:13:20.000Z,esp32/demo/arm,38.2,11.9,,"{""temp_c"":38.2,""voltage"":11.9}"');
  assert.equal(lines[2], '1700000000500,2023-11-14T22:13:20.500Z,esp32/demo/arm,38.5,,12.4,"{""temp_c"":38.5,""j1"":12.4}"');
  assert.equal(lines[3], '1700000001000,2023-11-14T22:13:21.000Z,esp32/log,,,,"OK, ""BOOT"""');
});
