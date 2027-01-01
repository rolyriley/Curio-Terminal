import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { parseTelemetryCsv, generateSampleBlackBoxCsv } from '../src/lib/telemetryReplay.js';
import {
  HARDWARE_ESTOP_DISCLAIMER,
  evaluateCommandSafety,
} from '../src/lib/hardwareSafety.js';
import {
  createWatchdogState,
  recordWatchdogPingSent,
  recordWatchdogAck,
  checkWatchdogTimeout,
  rearmWatchdog,
  WATCHDOG_MAX_RTT_SAMPLES,
} from '../src/lib/watchdog.js';
import {
  DEFAULT_PROTOCOL_CONTRACT,
  validatePayloadAgainstContract,
  generateArduinoJsonV7Header,
} from '../src/lib/protocolContract.js';
import { queryInventory } from '../src/services/inventory/inventoryModel.js';
import { HERTA_INTERACTION_TOOLS } from '../src/services/herta/tools.js';
import {
  toGeminiFunctionDeclarations,
  toOpenAiTools,
  toAnthropicTools,
} from '../src/services/llmAdapter.js';

const stripComments = (src) => src
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\/\/.*$/gm, '');

test('telemetryReplay generates and parses Black-Box CSV frames cleanly', () => {
  const csv = generateSampleBlackBoxCsv(12);
  const parsed = parseTelemetryCsv(csv);
  assert.equal(parsed.error, '');
  assert.equal(parsed.frames.length, 12);
  assert.ok(parsed.durationSec > 0);
  assert.equal(typeof parsed.frames[0].joints.j1, 'number');
  assert.equal(typeof parsed.frames[0].voltage, 'number');
  assert.equal(typeof parsed.frames[0].current, 'number');
  assert.equal(typeof parsed.frames[0].temp_c, 'number');
});

test('hardwareSafety enforces sim_only, bench, full_rig, halted, and watchdogTripped rules', () => {
  assert.match(HARDWARE_ESTOP_DISCLAIMER, /physical hardware DC power E-stop/i);

  // Sim Only blocks motion but allows status and emergency halt
  assert.equal(
    evaluateCommandSafety({ topic: 'esp32/cmd', payload: '{"j1":10}', profileId: 'sim_only' }).allowed,
    false,
  );
  assert.equal(
    evaluateCommandSafety({ topic: 'esp32/cmd', payload: '{"action":"status"}', profileId: 'sim_only' }).allowed,
    true,
  );
  assert.equal(
    evaluateCommandSafety({ topic: 'esp32/cmd/halt', payload: '{"action":"HALT"}', profileId: 'sim_only', halted: true, watchdogTripped: true }).allowed,
    true,
  );

  // Bench enforces ±45° and ≤25°/s
  assert.equal(
    evaluateCommandSafety({ topic: 'esp32/cmd', payload: '{"j1":30,"vel":20}', profileId: 'bench' }).allowed,
    true,
  );
  assert.equal(
    evaluateCommandSafety({ topic: 'esp32/cmd', payload: '{"j1":60,"vel":20}', profileId: 'bench' }).allowed,
    false,
  );
  assert.equal(
    evaluateCommandSafety({ topic: 'esp32/cmd', payload: '{"j1":10,"vel":40}', profileId: 'bench' }).allowed,
    false,
  );

  // Full Rig allows ±180°, ≤120°/s and rejects excess
  assert.equal(
    evaluateCommandSafety({ topic: 'esp32/cmd', payload: '{"angles":[120,-90],"speed":100}', profileId: 'full_rig' }).allowed,
    true,
  );
  assert.equal(
    evaluateCommandSafety({ topic: 'esp32/cmd', payload: '{"j2":185}', profileId: 'full_rig' }).allowed,
    false,
  );

  // Halted or watchdogTripped blocks non-halt commands even in full_rig
  assert.equal(
    evaluateCommandSafety({ topic: 'esp32/cmd', payload: '{"action":"status"}', profileId: 'full_rig', halted: true }).allowed,
    false,
  );
  assert.equal(
    evaluateCommandSafety({ topic: 'esp32/cmd', payload: '{"action":"status"}', profileId: 'full_rig', watchdogTripped: true }).allowed,
    false,
  );
});

test('watchdog trips LOCKED after 2 timeouts, requires recovery + manual re-arm, and caps RTT history', () => {
  let wd = { ...createWatchdogState(2000), enabled: true };
  for (let i = 0; i < WATCHDOG_MAX_RTT_SAMPLES + 10; i += 1) {
    wd = recordWatchdogAck(wd, 1000 + i * 100, 10 + i);
  }
  assert.equal(wd.rttHistory.length, WATCHDOG_MAX_RTT_SAMPLES);

  wd = recordWatchdogPingSent(wd, 10000);
  const miss1 = checkWatchdogTimeout(wd, 12100);
  assert.equal(miss1.missedNow, true);
  assert.equal(miss1.trippedNow, false);
  assert.equal(miss1.state.locked, false);

  const miss2 = checkWatchdogTimeout(miss1.state, 14200);
  assert.equal(miss2.missedNow, true);
  assert.equal(miss2.trippedNow, true);
  assert.equal(miss2.state.locked, true);

  // Reject manual re-arm before heartbeat recovery
  const blockedRearm = rearmWatchdog(miss2.state);
  assert.equal(blockedRearm.ok, false);
  assert.equal(blockedRearm.state.locked, true);

  // Receiving an ACK marks recovered: true while staying locked
  const recovered = recordWatchdogAck(miss2.state, 15000, 15);
  assert.equal(recovered.locked, true);
  assert.equal(recovered.recovered, true);

  // Manual re-arm now succeeds
  const okRearm = rearmWatchdog(recovered);
  assert.equal(okRearm.ok, true);
  assert.equal(okRearm.state.locked, false);
  assert.equal(okRearm.state.recovered, false);
});

test('protocolContract validates payloads and emits valid ArduinoJson v7 C++ header', () => {
  const valid = validatePayloadAgainstContract(
    { temp_c: 32.5, voltage: 12.1, j1: 45, armed: true },
    DEFAULT_PROTOCOL_CONTRACT.telemetryFields,
  );
  assert.equal(valid.valid, true);

  const invalid = validatePayloadAgainstContract(
    { temp_c: 250, voltage: 'bad', j1: 10 },
    DEFAULT_PROTOCOL_CONTRACT.telemetryFields,
  );
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.length >= 3);

  const header = generateArduinoJsonV7Header({
    name: 'TestArm',
    telemetryTopic: 'arm/tele',
    commandTopic: 'arm/cmd',
    telemetryFields: [
      { name: 'temp_c', type: 'float', min: -10, max: 90, default: '25.0f' },
      { name: 'steps', type: 'int', min: 0, max: 1000, default: '0' },
      { name: 'ok', type: 'bool', min: null, max: null, default: 'false' },
      { name: 'mode', type: 'string', min: null, max: null, default: 'idle' },
      { name: 'angles', type: 'float[]', min: -180, max: 180, default: '[]' },
    ],
    commandFields: [
      { name: 'speed', type: 'int', min: 0, max: 100, default: '20' },
    ],
  });

  assert.match(header, /#include <ArduinoJson\.h>/);
  assert.match(header, /JsonDocument doc;/);
  assert.match(header, /deserializeJson\(doc, jsonInput\)/);
  assert.match(header, /serializeJson\(doc, outBuf, outSize\)/);
  assert.match(header, /doc\["temp_c"\] \| static_cast<float>\(25f\)/);
  assert.match(header, /doc\["steps"\] \| static_cast<int32_t>\(0\)/);
  assert.match(header, /doc\["ok"\] \| false/);
  assert.match(header, /doc\["mode"\] \| "idle"/);
  assert.match(header, /if \(out\.temp_c < static_cast<float>\(-10\)\)/);
  assert.match(header, /if \(val > 180f\) val = 180f;/);
});

test('search_inventory filters Parts Bin and is exposed across all 3 LLM adapters without mqttClient import', () => {
  const sampleParts = [
    { id: 'p1', name: '608ZZ Bearing', category: 'bearings', qty: 8, measuredDims: '8x22x7', notes: 'shielded' },
    { id: 'p2', name: 'AS5600 Encoder', category: 'encoders', qty: 2, measuredDims: '14x14', notes: 'I2C magnetic' },
  ];
  const bearingRes = queryInventory(sampleParts, { query: '608', category: 'bearings' });
  assert.equal(bearingRes.matchedCount, 1);
  assert.equal(bearingRes.items[0].name, '608ZZ Bearing');

  const encoderRes = queryInventory(sampleParts, { category: 'encoders' });
  assert.equal(encoderRes.matchedCount, 1);
  assert.equal(encoderRes.items[0].id, 'p2');

  assert.ok(HERTA_INTERACTION_TOOLS.some((t) => t.name === 'search_inventory'));
  assert.ok(toGeminiFunctionDeclarations()[0].functionDeclarations.some((t) => t.name === 'search_inventory'));
  assert.ok(toOpenAiTools().some((t) => t.function?.name === 'search_inventory'));
  assert.ok(toAnthropicTools().some((t) => t.name === 'search_inventory'));

  const toolsSrc = stripComments(readFileSync(new URL('../src/services/herta/tools.js', import.meta.url), 'utf8'));
  assert.equal(/mqttClient/.test(toolsSrc), false);
});
