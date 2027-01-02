import test from 'node:test';
import assert from 'node:assert/strict';
import { runSystemDiagnostics, checkToolSchemaParity } from '../src/lib/diagnostics.js';
import {
  buildFullWorkspaceSnapshot,
  analyzeSnapshotImport,
  stripSecretsFromSettings,
} from '../src/lib/fullSnapshot.js';

test('Batch 9: diagnostics checks 3-adapter tool parity and never leaks API keys or tokens', () => {
  const parity = checkToolSchemaParity();
  assert.equal(parity.match, true, parity.detail);

  const report = runSystemDiagnostics({
    cloudReady: true,
    syncStatus: { key: 'synced', label: 'Synced' },
    offlinePendingCount: 0,
    settings: {
      geminiApiKey: 'AIza-SUPER-SECRET-KEY-12345',
      openaiApiKey: 'sk-SECRET-OPENAI-98765',
      anthropicApiKey: 'sk-ant-SECRET-ANTHROPIC-555',
    },
    calendarStatus: { connected: true, expired: false, minutesRemaining: 42, readOnly: false },
    webglAvailable: true,
    webSerialAvailable: false,
    pwaReady: true,
    mqttState: { halted: false, watchdog: { locked: false }, safetyProfile: 'sim_only' },
  });

  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes('AIza-SUPER-SECRET'), false);
  assert.equal(serialized.includes('sk-SECRET-OPENAI'), false);
  assert.equal(serialized.includes('sk-ant-SECRET'), false);
  assert.equal(report.checks.length, 9);
  assert.equal(report.summary.fail, 0);
  assert.equal(report.checks.find((c) => c.id === 'toolParity').status, 'pass');
});

test('Batch 9: full workspace snapshot strips secrets/base64 and computes dry-run import diff', () => {
  const snap = buildFullWorkspaceSnapshot({
    curios: [{ id: 'c1', title: 'Ohm Law', image: 'data:image/png;base64,AAAA' }],
    sectors: [{ id: 's1', name: 'Physics' }],
    focusSessions: [{ id: 'f1', actualMin: 25 }],
    pastPapers: [{ id: 'p1', paperCode: '0625/42' }, { id: 'p2', paperCode: '0625/22' }],
    settings: {
      geminiApiKey: 'AIza-DO-NOT-EXPORT',
      openaiApiKey: 'sk-DO-NOT-EXPORT',
      anthropicApiKey: 'sk-ant-DO-NOT-EXPORT',
      accessToken: 'ya29.DO-NOT-EXPORT',
      mqtt: { url: 'wss://broker.test/mqtt', password: 'MQTT-PASSWORD-SECRET' },
      theme: 'amber',
    },
  });

  const serialized = JSON.stringify(snap);
  assert.equal(serialized.includes('AIza-DO-NOT-EXPORT'), false);
  assert.equal(serialized.includes('sk-DO-NOT-EXPORT'), false);
  assert.equal(serialized.includes('sk-ant-DO-NOT-EXPORT'), false);
  assert.equal(serialized.includes('ya29.DO-NOT-EXPORT'), false);
  assert.equal(serialized.includes('MQTT-PASSWORD-SECRET'), false);
  assert.equal(serialized.includes('data:image/png;base64'), false);
  assert.equal(snap.collections.settings.mqtt.url, 'wss://broker.test/mqtt');
  assert.equal(stripSecretsFromSettings({ geminiApiKey: 'abc', theme: 'daylight' }).theme, 'daylight');

  const diff = analyzeSnapshotImport(snap, {
    curios: [],
    sectors: [{ id: 's1' }, { id: 's2' }],
    pastPapers: [{ id: 'p1' }],
  });
  assert.equal(diff.ok, true);
  assert.equal(diff.rows.find((r) => r.key === 'curios').delta, 1);
  assert.equal(diff.rows.find((r) => r.key === 'sectors').delta, -1);
  assert.equal(diff.rows.find((r) => r.key === 'pastPapers').delta, 1);
  assert.equal(analyzeSnapshotImport({ bad: true }).ok, false);
});
