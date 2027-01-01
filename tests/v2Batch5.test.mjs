import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { isLocalOrLanEndpoint, toggleLocalLabSettings } from '../src/lib/localLab.js';
import {
  SHOWCASE_BUNDLE_TYPE,
  arrayBufferToBase64,
  base64ToArrayBuffer,
  buildShowcaseBundle,
  parseShowcaseBundle,
} from '../src/lib/showcase.js';
import { estimateDetailedTokenBreakdown } from '../src/lib/contextWeight.js';
import { runHertaTurn } from '../src/services/llmAdapter.js';
import { createCooldownManager } from '../src/services/llmCooldowns.js';

const stripComments = (src) => src
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\/\/.*$/gm, '');

test('Local Lab Mode detects Tailscale/RFC1918 endpoints and atomically snapshots/restores cloud settings', () => {
  assert.equal(isLocalOrLanEndpoint('http://localhost:11434/v1'), true);
  assert.equal(isLocalOrLanEndpoint('http://100.64.12.34:11434/v1'), true);
  assert.equal(isLocalOrLanEndpoint('http://rig-ubuntu.tailnet.ts.net:11434/v1'), true);
  assert.equal(isLocalOrLanEndpoint('http://192.168.1.40:11434/v1'), true);
  assert.equal(isLocalOrLanEndpoint('http://10.0.0.5:11434/v1'), true);
  assert.equal(isLocalOrLanEndpoint('https://api.openai.com/v1'), false);

  const baseSettings = {
    geminiModel: 'gemini-helium',
    openaiBaseUrl: 'https://api.openai.com/v1',
    openaiCustomModel: '',
    mqtt: { url: 'wss://cloud.broker:8884/mqtt', topics: ['esp32/#'] },
    localLab: {
      enabled: false,
      mqttUrl: 'ws://100.70.1.2:9001/mqtt',
      llmBaseUrl: 'http://100.70.1.2:11434/v1',
      llmModel: 'qwen2.5-coder:14b',
      cloudSnapshot: null,
    },
  };

  const turnedOn = { ...baseSettings, ...toggleLocalLabSettings(baseSettings, true) };
  assert.equal(turnedOn.localLab.enabled, true);
  assert.equal(turnedOn.mqtt.url, 'ws://100.70.1.2:9001/mqtt');
  assert.equal(turnedOn.openaiBaseUrl, 'http://100.70.1.2:11434/v1');
  assert.equal(turnedOn.openaiCustomModel, 'qwen2.5-coder:14b');
  assert.equal(turnedOn.geminiModel, 'qwen2.5-coder:14b');
  assert.equal(turnedOn.localLab.cloudSnapshot.mqttUrl, 'wss://cloud.broker:8884/mqtt');

  const turnedOff = { ...turnedOn, ...toggleLocalLabSettings(turnedOn, false) };
  assert.equal(turnedOff.localLab.enabled, false);
  assert.equal(turnedOff.mqtt.url, 'wss://cloud.broker:8884/mqtt');
  assert.equal(turnedOff.openaiBaseUrl, 'https://api.openai.com/v1');
  assert.equal(turnedOff.geminiModel, 'gemini-helium');
  assert.equal(turnedOff.localLab.cloudSnapshot, null);
});

test('Showcase bundle strips all personal secrets/SM-2 stats and round-trips assembly + CSV telemetry', () => {
  const rawBytes = new Uint8Array([1, 2, 3, 4, 250, 251]);
  const b64 = arrayBufferToBase64(rawBytes);
  const back = new Uint8Array(base64ToArrayBuffer(b64));
  assert.deepEqual([...back], [...rawBytes]);

  const bundle = buildShowcaseBundle({
    title: '6-DOF Harmonic Arm',
    description: 'Bench prototype showcase',
    sectorId: 'sec_arm',
    sectors: [
      { id: 'sec_arm', name: 'Robotics', icon: '⚙', color: 'cyan', uid: 'secret_uid' },
      { id: 'sec_other', name: 'Private', icon: '🔒', color: 'rose' },
    ],
    curios: [
      {
        id: 'c1',
        title: 'Gear Ratio Torque',
        sectorId: 'sec_arm',
        lore: 'Torque multiplies by gear ratio.',
        examSpec: '$\\tau = F L r$',
        negativeTrap: 'Watch backlash.',
        tags: ['robotics'],
        nextReviewAt: 9999999,
        intervalDays: 14,
        easeFactor: 2.6,
        streak: 5,
        geminiApiKey: 'LEAK',
      },
      {
        id: 'c2',
        title: 'Unrelated Personal Note',
        sectorId: 'sec_other',
        lore: 'Should be excluded.',
      },
    ],
    assembly: {
      name: 'arm.stl',
      format: 'stl',
      dataBase64: b64,
      meta: { triangles: 1200, password: 'LEAK', dimensions: { x: 40, y: 50, z: 60 } },
    },
    telemetry: {
      fileName: 'run1.csv',
      csvText: 'ts,j1,voltage\n0,10,12.1\n500,20,12.0',
    },
  });

  const serialized = JSON.stringify(bundle);
  assert.equal(bundle.type, SHOWCASE_BUNDLE_TYPE);
  assert.equal(bundle.curios.length, 1);
  assert.equal(bundle.sectors.length, 1);
  assert.equal(/LEAK|secret_uid|nextReviewAt|intervalDays|easeFactor|streak|password/.test(serialized), false);

  const parsed = parseShowcaseBundle(serialized);
  assert.equal(parsed.title, '6-DOF Harmonic Arm');
  assert.equal(parsed.assembly.name, 'arm.stl');
  assert.equal(parsed.telemetry.fileName, 'run1.csv');
  assert.throws(() => parseShowcaseBundle('{"type":"wrong"}'), /curio-showcase/i);
});

test('estimateDetailedTokenBreakdown separates system prompt, USER_MEMORY, chat history, tool results, and images', () => {
  const sys = 'Base system instructions ' + 'A'.repeat(80)
    + '\n<USER_MEMORY>\n- owns 3D printer\n</USER_MEMORY>\nTail context.';
  const breakdown = estimateDetailedTokenBreakdown({
    systemInstruction: sys,
    messages: [
      {
        role: 'user',
        text: 'Hello world '.repeat(10),
        imageCount: 1,
      },
      {
        role: 'herta',
        text: 'Answer text',
        toolCalls: [{ name: 'search_inventory', args: { query: '608' }, response: { ok: true, items: ['608ZZ'] } }],
      },
    ],
    stagedImagesCount: 1,
  });

  assert.ok(breakdown.systemPromptTokens > 0);
  assert.ok(breakdown.memoryTokens > 0);
  assert.ok(breakdown.chatHistoryTokens > 0);
  assert.ok(breakdown.toolResultTokens > 0);
  assert.equal(breakdown.imageTokens, 2048);
  assert.equal(
    breakdown.totalTokens,
    breakdown.systemPromptTokens
      + breakdown.memoryTokens
      + breakdown.chatHistoryTokens
      + breakdown.toolResultTokens
      + breakdown.imageTokens,
  );
});

test('runHertaTurn emits DevTools telemetry including latencyMs, rounds, and exact failover trace', async () => {
  let clock = 1000;
  const now = () => {
    const val = clock;
    clock += 120;
    return val;
  };
  const cd = createCooldownManager({ storage: null, now });
  const res = await runHertaTurn({
    settings: {
      geminiApiKey: 'g-key',
      geminiModel: 'gemini-helium',
      failover: { enabled: true, allowPaid: false, chain: ['gemini-helium', 'gemini-3.6-flash'] },
    },
    primaryModel: 'gemini-helium',
    newTurnInput: [{ type: 'text', text: 'Ping' }],
    cooldowns: cd,
    now,
    providerRunners: {
      gemini: async ({ model }) => {
        if (model === 'gemini-helium') {
          const err = new Error('Rate limited');
          err.status = 429;
          throw err;
        }
        return { text: 'Backup online.', toolCalls: [], interactionId: 'int_fb' };
      },
    },
  });

  assert.equal(res.modelUsed, 'gemini-3.6-flash');
  assert.ok(res.telemetry);
  assert.equal(res.telemetry.requestedModel, 'gemini-helium');
  assert.equal(res.telemetry.modelUsed, 'gemini-3.6-flash');
  assert.equal(res.telemetry.providerUsed, 'gemini');
  assert.equal(res.telemetry.rounds, 1);
  assert.ok(res.telemetry.latencyMs > 0);
  assert.equal(res.telemetry.failovers.length, 1);
  assert.equal(res.telemetry.failovers[0].fromModel, 'gemini-helium');
  assert.equal(res.telemetry.failovers[0].toModel, 'gemini-3.6-flash');
  assert.equal(res.telemetry.failovers[0].status, 429);

  // Confirm hertaStore still respects storage isolation invariant
  const storeSrc = stripComments(readFileSync(new URL('../src/store/hertaStore.js', import.meta.url), 'utf8'));
  assert.equal(/localStorage|CloudSync/.test(storeSrc), false);
});
