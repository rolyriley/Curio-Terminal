import test from 'node:test';
import assert from 'node:assert/strict';
import { validateMqttUrl, parseTelemetryPayload } from '../src/services/mqttClient.js';

test('validateMqttUrl blocks ws:// on https: with mixed-content error', () => {
  const res = validateMqttUrl('ws://broker.hivemq.com:8000/mqtt', 'https:');
  assert.equal(res.valid, false);
  assert.equal(res.mixedContent, true);
  assert.equal(res.level, 'error');
  assert.match(res.warning, /wss:\/\//);
});

test('validateMqttUrl warns on ws:// over http:', () => {
  const res = validateMqttUrl('ws://localhost:9001/mqtt', 'http:');
  assert.equal(res.valid, true);
  assert.equal(res.mixedContent, true);
  assert.equal(res.level, 'warn');
});

test('validateMqttUrl accepts wss:// securely', () => {
  const res = validateMqttUrl('wss://example.hivemq.cloud:8884/mqtt', 'https:');
  assert.equal(res.valid, true);
  assert.equal(res.mixedContent, false);
  assert.equal(res.level, 'ok');
  assert.equal(res.warning, '');
});

test('validateMqttUrl rejects non-WebSocket protocols and handles empty', () => {
  const bad = validateMqttUrl('mqtt://broker.example.com:1883', 'https:');
  assert.equal(bad.valid, false);
  assert.equal(bad.level, 'error');
  const empty = validateMqttUrl('   ', 'https:');
  assert.equal(empty.valid, false);
  assert.equal(empty.level, 'none');
});

test('parseTelemetryPayload parses JSON objects/numbers and falls back to raw text', () => {
  const obj = parseTelemetryPayload('{"temp_c":34.2,"voltage":11.8}');
  assert.equal(obj.isJson, true);
  assert.deepEqual(obj.parsed, { temp_c: 34.2, voltage: 11.8 });

  const num = parseTelemetryPayload('42.5');
  assert.equal(num.isJson, true);
  assert.equal(num.parsed, 42.5);

  const raw = parseTelemetryPayload('SENSOR_OK:HEARTBEAT');
  assert.equal(raw.isJson, false);
  assert.equal(raw.parsed, null);
  assert.equal(raw.raw, 'SENSOR_OK:HEARTBEAT');

  const broken = parseTelemetryPayload('{bad json');
  assert.equal(broken.isJson, false);
  assert.equal(broken.raw, '{bad json');
});
