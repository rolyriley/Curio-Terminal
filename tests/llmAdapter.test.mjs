import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_OPENAI_BASE_URL,
  inferProviderForModel,
  isProviderConfigured,
  getAvailableModelGroups,
} from '../src/services/settings.js';
import {
  SHORT_COOLDOWN_MS,
  LONG_COOLDOWN_MS,
  createCooldownManager,
} from '../src/services/llmCooldowns.js';
import {
  ANTHROPIC_API_VERSION,
  buildCanonicalHistory,
  toGeminiTools,
  toGeminiSteps,
  toGeminiContents,
  toGeminiFunctionDeclarations,
  buildOpenAiEndpoint,
  buildOpenAiHeaders,
  toOpenAiTools,
  buildOpenAiPayload,
  buildAnthropicHeaders,
  toAnthropicTools,
  buildAnthropicPayload,
  classifyLlmError,
  runHertaTurn,
} from '../src/services/llmAdapter.js';
import { parseGeminiCandidateParts } from '../src/services/herta/client.js';
import { HERTA_INTERACTION_TOOLS } from '../src/services/herta/tools.js';
import { toStorageMessage, normalizeChatMessage } from '../src/services/herta/chatModel.js';

function createMockStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

function makeHttpError(status, message) {
  const err = new Error(message || `HTTP ${status}`);
  err.status = status;
  return err;
}

const SAMPLE_IMAGE_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('Gemini, OpenAI, and Anthropic tool-schema and payload translation preserves tools, images, and strict Anthropic rules', () => {
  const canonical = buildCanonicalHistory(
    [
      { id: 'u0', role: 'user', text: 'Prior question', hadImage: true },
      { id: 'h0', role: 'herta', text: 'Prior answer' },
    ],
    [
      { type: 'text', text: 'Inspect this bracket' },
      { type: 'image', mime_type: 'image/png', data: SAMPLE_IMAGE_B64 },
    ],
  );
  canonical.push({
    role: 'assistant',
    text: 'Checking model...',
    toolCalls: [{ id: 'tc_1', name: 'inspect_active_3d_model', args: { question: 'Wall thickness?' } }],
  });
  canonical.push({
    role: 'tool',
    toolCallId: 'tc_1',
    toolName: 'inspect_active_3d_model',
    result: { ok: true, metadata: { triangles: 1200 } },
    isError: false,
    attachment: { mimeType: 'image/png', data: SAMPLE_IMAGE_B64 },
  });
  canonical.push({
    role: 'tool',
    toolCallId: 'tc_2',
    toolName: 'read_curio',
    result: { ok: true, title: 'Bracket Specs' },
    isError: false,
    attachment: null,
  });

  // 1. Gemini
  const gemTools = toGeminiTools(HERTA_INTERACTION_TOOLS);
  assert.equal(gemTools.length, HERTA_INTERACTION_TOOLS.length);
  assert.ok(gemTools.some((t) => t.name === 'save_user_memory'));
  assert.ok(gemTools.some((t) => t.name === 'read_curio'));
  assert.ok(gemTools.some((t) => t.name === 'request_mqtt_publish'));

  const gemSteps = toGeminiSteps(canonical);
  assert.equal(gemSteps[2].type, 'user_input');
  assert.equal(gemSteps[2].content[1].type, 'image');
  assert.equal(gemSteps[2].content[1].mime_type, 'image/png');
  assert.equal(gemSteps[4].type, 'function_call');
  assert.equal(gemSteps[5].type, 'function_result');
  assert.ok(Array.isArray(gemSteps[5].result));
  assert.equal(gemSteps[5].result[1].type, 'image');

  // 2. OpenAI / Compatible
  assert.equal(buildOpenAiEndpoint(DEFAULT_OPENAI_BASE_URL), 'https://api.openai.com/v1/chat/completions');
  assert.equal(buildOpenAiEndpoint('https://openrouter.ai/api/v1/'), 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(buildOpenAiEndpoint('http://localhost:11434/v1'), 'http://localhost:11434/v1/chat/completions');
  assert.equal(buildOpenAiHeaders('sk-test').Authorization, 'Bearer sk-test');
  assert.equal('Authorization' in buildOpenAiHeaders(''), false);

  const oaiTools = toOpenAiTools(HERTA_INTERACTION_TOOLS);
  assert.equal(oaiTools[0].type, 'function');
  assert.equal(oaiTools[0].function.name, HERTA_INTERACTION_TOOLS[0].name);
  assert.ok(oaiTools[0].function.parameters);

  const oaiPayload = buildOpenAiPayload({
    model: 'gpt-4o-mini',
    systemInstruction: '<USER_MEMORY>Owns P1S</USER_MEMORY>',
    messages: canonical,
    tools: HERTA_INTERACTION_TOOLS,
  });
  assert.equal(oaiPayload.messages[0].role, 'system');
  const userWithImg = oaiPayload.messages.find((m) => m.role === 'user' && Array.isArray(m.content) && m.content.some((b) => b.type === 'image_url'));
  assert.ok(userWithImg);
  assert.equal(userWithImg.content[1].image_url.url, `data:image/png;base64,${SAMPLE_IMAGE_B64}`);

  // Consecutive tool messages MUST remain contiguous before the follow-up image user message
  const firstToolIdx = oaiPayload.messages.findIndex((m) => m.role === 'tool');
  assert.equal(oaiPayload.messages[firstToolIdx].role, 'tool');
  assert.equal(oaiPayload.messages[firstToolIdx + 1].role, 'tool');
  assert.equal(oaiPayload.messages[firstToolIdx + 2].role, 'user');
  assert.equal(oaiPayload.messages[firstToolIdx + 2].content[1].type, 'image_url');

  // 3. Anthropic Claude
  const antHeaders = buildAnthropicHeaders('sk-ant-123');
  assert.equal(antHeaders['x-api-key'], 'sk-ant-123');
  assert.equal(antHeaders['anthropic-version'], ANTHROPIC_API_VERSION);
  assert.equal(antHeaders['anthropic-dangerous-direct-browser-access'], 'true');

  const antTools = toAnthropicTools(HERTA_INTERACTION_TOOLS);
  assert.equal(antTools[0].name, HERTA_INTERACTION_TOOLS[0].name);
  assert.ok(antTools[0].input_schema);
  assert.equal('parameters' in antTools[0], false);

  const antPayload = buildAnthropicPayload({
    model: 'claude-sonnet-4-20250514',
    systemInstruction: '<USER_MEMORY>IGCSE Physics</USER_MEMORY>',
    messages: canonical,
    tools: HERTA_INTERACTION_TOOLS,
  });
  assert.equal('temperature' in antPayload, false);
  assert.equal('top_p' in antPayload, false);
  assert.equal('top_k' in antPayload, false);
  assert.equal(antPayload.system, '<USER_MEMORY>IGCSE Physics</USER_MEMORY>');

  const antImgBlock = antPayload.messages
    .flatMap((m) => m.content)
    .find((b) => b.type === 'image');
  assert.deepEqual(antImgBlock, {
    type: 'image',
    source: { type: 'base64', media_type: 'image/png', data: SAMPLE_IMAGE_B64 },
  });

  const antToolResults = antPayload.messages
    .flatMap((m) => m.content)
    .filter((b) => b.type === 'tool_result');
  assert.equal(antToolResults.length, 2);
  assert.equal(antToolResults[0].content[1].type, 'image');
  // Adjacent tool_results merge into a single user message
  const lastMsg = antPayload.messages[antPayload.messages.length - 1];
  assert.equal(lastMsg.role, 'user');
  assert.equal(lastMsg.content.length, 2);
});

test('auto-failover cascades on 429, 503, and 402, respects paid guardrail, skips unconfigured keys, and never fails over on 400', async () => {
  const baseSettings = {
    geminiApiKey: 'gem-key',
    geminiModel: 'gemini-helium',
    openaiApiKey: 'oai-key',
    openaiBaseUrl: DEFAULT_OPENAI_BASE_URL,
    openaiCustomModel: '',
    anthropicApiKey: '', // unconfigured
    failover: {
      enabled: true,
      allowPaid: false,
      chain: ['gemini-helium', 'gemini-3.6-flash', 'gpt-4o-mini', 'claude-sonnet-4-20250514'],
    },
  };

  // 429 cascades from gemini-helium -> gemini-3.6-flash
  const failovers429 = [];
  const cd1 = createCooldownManager({ storage: createMockStorage(), now: () => 1000 });
  const res1 = await runHertaTurn({
    settings: baseSettings,
    primaryModel: 'gemini-helium',
    newTurnInput: [{ type: 'text', text: 'Ping' }],
    cooldowns: cd1,
    now: () => 1000,
    onFailover: (ev) => failovers429.push(ev),
    providerRunners: {
      gemini: async ({ model }) => {
        if (model === 'gemini-helium') throw makeHttpError(429, 'Rate limit per minute exceeded');
        return { text: 'Hello from 3.6 flash', toolCalls: [], interactionId: 'ix_2' };
      },
    },
  });
  assert.equal(res1.modelUsed, 'gemini-3.6-flash');
  assert.equal(failovers429.length, 1);
  assert.equal(failovers429[0].fromModel, 'gemini-helium');
  assert.equal(failovers429[0].toModel, 'gemini-3.6-flash');
  assert.equal(failovers429[0].status, 429);

  // 503 cascades cleanly
  const cd2 = createCooldownManager({ storage: createMockStorage(), now: () => 2000 });
  const res2 = await runHertaTurn({
    settings: baseSettings,
    primaryModel: 'gemini-helium',
    newTurnInput: [{ type: 'text', text: 'Ping' }],
    cooldowns: cd2,
    now: () => 2000,
    providerRunners: {
      gemini: async ({ model }) => {
        if (model === 'gemini-helium') throw makeHttpError(503, 'Service unavailable');
        return { text: 'Recovered', toolCalls: [], interactionId: 'ix_3' };
      },
    },
  });
  assert.equal(res2.modelUsed, 'gemini-3.6-flash');

  // Paid-provider guardrail: allowPaid=false stops before gpt-4o-mini
  const cd3 = createCooldownManager({ storage: createMockStorage(), now: () => 3000 });
  let oaiCalled = false;
  await assert.rejects(
    () => runHertaTurn({
      settings: baseSettings,
      primaryModel: 'gemini-helium',
      newTurnInput: [{ type: 'text', text: 'Ping' }],
      cooldowns: cd3,
      now: () => 3000,
      providerRunners: {
        gemini: async () => { throw makeHttpError(429, 'All gemini busy'); },
        openai: async () => {
          oaiCalled = true;
          return { text: 'Should not run', toolCalls: [] };
        },
      },
    }),
    /All eligible LLM models failed/,
  );
  assert.equal(oaiCalled, false);

  // With allowPaid=true, failover reaches gpt-4o-mini and skips unconfigured Claude; 402 also cascades
  const paidSettings = {
    ...baseSettings,
    anthropicApiKey: 'ant-key',
    failover: {
      enabled: true,
      allowPaid: true,
      chain: ['gemini-helium', 'gemini-3.6-flash', 'gpt-4o-mini', 'claude-sonnet-4-20250514'],
    },
  };
  const cd4 = createCooldownManager({ storage: createMockStorage(), now: () => 4000 });
  const triedOrder = [];
  const res4 = await runHertaTurn({
    settings: paidSettings,
    primaryModel: 'gemini-helium',
    newTurnInput: [{ type: 'text', text: 'Ping' }],
    cooldowns: cd4,
    now: () => 4000,
    providerRunners: {
      gemini: async ({ model }) => {
        triedOrder.push(model);
        throw makeHttpError(429, 'Gemini exhausted');
      },
      openai: async ({ model }) => {
        triedOrder.push(model);
        throw makeHttpError(402, 'Insufficient credits');
      },
      anthropic: async ({ model }) => {
        triedOrder.push(model);
        return { text: 'Claude saved the turn', toolCalls: [] };
      },
    },
  });
  assert.deepEqual(triedOrder, ['gemini-helium', 'gemini-3.6-flash', 'gpt-4o-mini', 'claude-sonnet-4-20250514']);
  assert.equal(res4.modelUsed, 'claude-sonnet-4-20250514');

  // 400 Bad Request MUST NOT fail over or record cooldown
  const cd5 = createCooldownManager({ storage: createMockStorage(), now: () => 5000 });
  const called400 = [];
  await assert.rejects(
    () => runHertaTurn({
      settings: baseSettings,
      primaryModel: 'gemini-helium',
      newTurnInput: [{ type: 'text', text: 'Bad payload' }],
      cooldowns: cd5,
      now: () => 5000,
      providerRunners: {
        gemini: async ({ model }) => {
          called400.push(model);
          throw makeHttpError(400, 'Invalid request schema');
        },
      },
    }),
    /Invalid request schema/,
  );
  assert.deepEqual(called400, ['gemini-helium']);
  assert.equal(cd5.isInCooldown('gemini-helium', 5000), false);
});

test('mid-turn failover replays canonical tool call and tool result without re-executing tools', async () => {
  const settings = {
    geminiApiKey: 'gem-key',
    geminiModel: 'gemini-helium',
    openaiApiKey: 'oai-key',
    openaiBaseUrl: DEFAULT_OPENAI_BASE_URL,
    anthropicApiKey: '',
    failover: {
      enabled: true,
      allowPaid: true,
      chain: ['gemini-helium', 'gpt-4o-mini'],
    },
  };
  let toolExecCount = 0;
  let fallbackMessagesSnapshot = null;
  let resetCount = 0;

  const res = await runHertaTurn({
    settings,
    primaryModel: 'gemini-helium',
    newTurnInput: [{ type: 'text', text: 'Read my Ohm Law curio' }],
    cooldowns: createCooldownManager({ storage: createMockStorage(), now: () => 1000 }),
    now: () => 1000,
    onRoundReset: () => { resetCount += 1; },
    executeTool: async (fc) => {
      toolExecCount += 1;
      return { response: { ok: true, id: fc.args.id_or_title, examSpec: 'V = IR' } };
    },
    providerRunners: {
      gemini: async ({ round, onTextDelta }) => {
        if (round === 0) {
          return {
            text: '',
            interactionId: 'ix_round0',
            toolCalls: [{ id: 'tc_read', name: 'read_curio', args: { id_or_title: 'Ohm Law' } }],
          };
        }
        onTextDelta('partial stalled text');
        throw makeHttpError(429, 'Quota exhausted mid-turn');
      },
      openai: async ({ messages }) => {
        fallbackMessagesSnapshot = messages.map((m) => ({ ...m }));
        return { text: 'Verified: V = IR.', toolCalls: [] };
      },
    },
  });

  assert.equal(toolExecCount, 1);
  assert.equal(resetCount, 1);
  assert.equal(res.modelUsed, 'gpt-4o-mini');
  assert.equal(res.interactionId, null);
  assert.ok(fallbackMessagesSnapshot.some((m) => m.role === 'assistant' && m.toolCalls?.length === 1));
  assert.ok(fallbackMessagesSnapshot.some((m) => m.role === 'tool' && m.toolName === 'read_curio' && m.result?.examSpec === 'V = IR'));
});

test('cooldown engine applies 2m/30m rules, escalates double-429 within 5m, skips cooled models, clears manually, and prevents infinite loops', async () => {
  let clock = 1_000_000;
  const cd = createCooldownManager({ storage: createMockStorage(), now: () => clock });

  // 503 -> 2 minutes
  const c503 = cd.recordFailure('m503', { status: 503, reason: '503 (overloaded)' });
  assert.equal(c503.durationMs, SHORT_COOLDOWN_MS);

  // Daily quota 429 -> 30 minutes
  const cDaily = cd.recordFailure('mDaily', { status: 429, isDailyQuota: true, reason: '429 (daily quota)' });
  assert.equal(cDaily.durationMs, LONG_COOLDOWN_MS);
  assert.equal(classifyLlmError(makeHttpError(429, 'GenerateRequestsPerDay quota exceeded')).isDailyQuota, true);

  // First per-minute 429 -> 2 minutes
  const first429 = cd.recordFailure('gemini-helium', { status: 429, isDailyQuota: false, reason: '429' });
  assert.equal(first429.durationMs, SHORT_COOLDOWN_MS);

  // Advance 3 minutes (first cooldown expired, STILL within 5-minute window!)
  clock += 3 * 60 * 1000;
  assert.equal(cd.isInCooldown('gemini-helium', clock), false);

  // Second 429 within 5 minutes -> escalates to 30 minutes
  const second429 = cd.recordFailure('gemini-helium', { status: 429, isDailyQuota: false, reason: '429' });
  assert.equal(second429.durationMs, LONG_COOLDOWN_MS);

  // Subsequent request proactively skips cooled-down gemini-helium without calling it
  const settings = {
    geminiApiKey: 'gem-key',
    geminiModel: 'gemini-helium',
    openaiApiKey: '',
    openaiBaseUrl: DEFAULT_OPENAI_BASE_URL,
    anthropicApiKey: '',
    failover: {
      enabled: true,
      allowPaid: false,
      chain: ['gemini-helium', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'],
    },
  };
  const calls = [];
  const res = await runHertaTurn({
    settings,
    primaryModel: 'gemini-helium',
    newTurnInput: [{ type: 'text', text: 'Next turn' }],
    cooldowns: cd,
    now: () => clock,
    providerRunners: {
      gemini: async ({ model }) => {
        calls.push(model);
        return { text: 'Direct fallback', toolCalls: [] };
      },
    },
  });
  assert.deepEqual(calls, ['gemini-3.6-flash']);
  assert.equal(res.modelUsed, 'gemini-3.6-flash');

  // Clearing cooldown manually lets gemini-helium run again
  cd.clearCooldown('gemini-helium');
  assert.equal(cd.isInCooldown('gemini-helium', clock), false);

  // Exhaustion: every eligible model tried at most once, clear summary error
  const exhaustCalls = [];
  let caughtErr = null;
  try {
    await runHertaTurn({
      settings,
      primaryModel: 'gemini-helium',
      newTurnInput: [{ type: 'text', text: 'All down' }],
      cooldowns: cd,
      now: () => clock,
      providerRunners: {
        gemini: async ({ model }) => {
          exhaustCalls.push(model);
          throw makeHttpError(429, `${model} rate limited`);
        },
      },
    });
  } catch (err) {
    caughtErr = err;
  }
  assert.ok(caughtErr);
  assert.deepEqual(exhaustCalls, ['gemini-helium', 'gemini-3.6-flash', 'gemini-3.5-flash-lite']);
  assert.match(caughtErr.message, /gemini-helium/);
  assert.match(caughtErr.message, /gemini-3\.6-flash/);
  assert.match(caughtErr.message, /gemini-3\.5-flash-lite/);
});

test('provider helpers, message model persistence, and storage security invariants hold', () => {
  const s = {
    geminiApiKey: '',
    openaiApiKey: '',
    openaiBaseUrl: 'http://localhost:11434/v1',
    openaiCustomModel: 'qwen2.5-coder:7b',
    anthropicApiKey: 'sk-ant',
    geminiModel: 'qwen2.5-coder:7b',
  };
  assert.equal(inferProviderForModel('gemini-helium', s), 'gemini');
  assert.equal(inferProviderForModel('claude-sonnet-4-20250514', s), 'anthropic');
  assert.equal(inferProviderForModel('qwen2.5-coder:7b', s), 'openai');
  assert.equal(isProviderConfigured('openai', s), true); // local Ollama endpoint
  assert.equal(isProviderConfigured('gemini', s), false);
  assert.equal(isProviderConfigured('anthropic', s), true);
  assert.ok(getAvailableModelGroups(s).custom.includes('qwen2.5-coder:7b'));

  // Assistant model badge persists in storage message
  const stored = toStorageMessage({ id: 'h1', role: 'herta', text: 'Answer', model: 'claude-sonnet-4-20250514', createdAt: 100 });
  assert.equal(stored.model, 'claude-sonnet-4-20250514');
  assert.equal(normalizeChatMessage(stored).model, 'claude-sonnet-4-20250514');

  // Security invariants: no API keys in cloudSync.js, no localStorage/CloudSync in hertaStore.js
  const cloudSrc = readFileSync(new URL('../src/services/cloudSync.js', import.meta.url), 'utf8');
  assert.equal(/geminiApiKey|openaiApiKey|anthropicApiKey/.test(cloudSrc), false);

  const storeSrc = readFileSync(new URL('../src/store/hertaStore.js', import.meta.url), 'utf8');
  const storeCode = storeSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.equal(/localStorage|CloudSync/.test(storeCode), false);
});

test('Gemini thoughtSignature is captured, persisted without truncation, re-attached on functionCall parts, and rawGeminiParts stay intact across tool turns', async () => {
  const longSig = `sig_${'A'.repeat(2600)}_end`;
  const snakeSig = `snake_sig_${'B'.repeat(120)}`;

  const parsed = parseGeminiCandidateParts([
    { text: 'internal reasoning...', thought: true, thoughtSignature: longSig },
    { text: 'Checking your Curio. ' },
    { functionCall: { id: 'fc_1', name: 'save_user_memory', args: { fact: 'Prefers concise proofs', category: 'preferences' } }, thought_signature: snakeSig },
  ]);

  assert.equal(parsed.visibleText, 'Checking your Curio. ');
  assert.equal(parsed.toolCalls.length, 1);
  assert.equal(parsed.toolCalls[0].thoughtSignature, snakeSig);
  assert.equal(parsed.rawParts[0].thought, true);
  assert.equal(parsed.rawParts[0].thoughtSignature, longSig);
  assert.equal(parsed.rawParts[2].thoughtSignature, snakeSig);
  assert.equal('thought_signature' in parsed.rawParts[2], false);

  // Storage preserves long thoughtSignature verbatim while stripping base64 images
  const stored = toStorageMessage({
    id: 'h_sig',
    role: 'herta',
    text: 'Saved.',
    toolCalls: [{ id: 'fc_1', name: 'save_user_memory', status: 'done', args: { fact: 'X' }, thoughtSignature: longSig }],
    createdAt: 123,
  });
  assert.equal(stored.toolCalls[0].thoughtSignature, longSig);
  assert.equal(normalizeChatMessage(stored).toolCalls[0].thoughtSignature, longSig);

  // Re-attaching signed canonical toolCalls puts thoughtSignature on the exact functionCall part
  const signedContents = toGeminiContents([
    { role: 'user', parts: [{ type: 'text', text: 'Remember this' }] },
    {
      role: 'assistant',
      text: 'Okay.',
      toolCalls: [{ id: 'fc_sig', name: 'save_user_memory', args: { fact: 'Y', category: 'general' }, thoughtSignature: longSig }],
    },
    {
      role: 'tool',
      toolCallId: 'fc_sig',
      toolName: 'save_user_memory',
      result: { ok: true },
      isError: false,
    },
  ]);
  assert.equal(signedContents[1].role, 'model');
  const fcPart = signedContents[1].parts.find((p) => p.functionCall);
  assert.ok(fcPart);
  assert.equal(fcPart.functionCall.name, 'save_user_memory');
  assert.equal(fcPart.thoughtSignature, longSig);
  assert.equal(signedContents[2].role, 'user');
  assert.equal(signedContents[2].parts[0].functionResponse.name, 'save_user_memory');

  // Active rawGeminiParts survive verbatim during runHertaTurn multi-round Gemini loop
  let round1Contents = null;
  const startedTools = [];
  await runHertaTurn({
    settings: {
      geminiApiKey: 'g-key',
      geminiModel: 'gemini-3.6-flash',
      failover: { enabled: true, allowPaid: false, chain: ['gemini-3.6-flash'] },
    },
    primaryModel: 'gemini-3.6-flash',
    newTurnInput: [{ type: 'text', text: 'Inspect' }],
    onToolStart: (tc) => startedTools.push(tc),
    executeTool: async () => ({ response: { ok: true, id: 'c1' } }),
    providerRunners: {
      gemini: async ({ round, messages }) => {
        if (round === 0) {
          return {
            text: '',
            toolCalls: parsed.toolCalls,
            rawGeminiParts: parsed.rawParts,
            interactionId: null,
          };
        }
        round1Contents = toGeminiContents(messages);
        return { text: 'Done.', toolCalls: [], rawGeminiParts: [{ text: 'Done.' }], interactionId: null };
      },
    },
  });
  assert.equal(startedTools[0].thoughtSignature, snakeSig);
  const modelTurn = round1Contents.find((c) => c.role === 'model');
  assert.equal(modelTurn.parts[0].thought, true);
  assert.equal(modelTurn.parts[0].thoughtSignature, longSig);
  assert.equal(modelTurn.parts[2].thoughtSignature, snakeSig);

  // toGeminiFunctionDeclarations clones parameters so original HERTA_INTERACTION_TOOLS are untouched
  const decls = toGeminiFunctionDeclarations(HERTA_INTERACTION_TOOLS);
  decls[0].functionDeclarations[0].parameters.properties.__mutated = true;
  assert.equal('__mutated' in HERTA_INTERACTION_TOOLS[0].parameters.properties, false);

  // When Gemini omits functionCall.id, neither functionCall nor functionResponse emits a synthetic id
  const noIdParsed = parseGeminiCandidateParts([
    { functionCall: { name: 'read_curio', args: { id_or_title: 'Ohm' } }, thoughtSignature: snakeSig },
  ]);
  assert.equal(noIdParsed.toolCalls[0].providerCallId, null);
  assert.equal('id' in noIdParsed.rawParts[0].functionCall, false);
  const noIdContents = toGeminiContents([
    { role: 'user', parts: [{ type: 'text', text: 'Read Ohm' }] },
    { role: 'assistant', text: '', toolCalls: noIdParsed.toolCalls, rawGeminiParts: noIdParsed.rawParts },
    { role: 'tool', toolCallId: noIdParsed.toolCalls[0].id, toolName: 'read_curio', result: { ok: true }, isError: false },
  ]);
  assert.equal('id' in noIdContents[1].parts[0].functionCall, false);
  assert.equal('id' in noIdContents[2].parts[0].functionResponse, false);
  // Canonical (non-raw) path with explicit providerCallId: null also omits synthetic id
  const noIdCanonical = toGeminiContents([
    { role: 'user', parts: [{ type: 'text', text: 'Read Ohm' }] },
    { role: 'assistant', text: '', toolCalls: noIdParsed.toolCalls },
    { role: 'tool', toolCallId: noIdParsed.toolCalls[0].id, toolName: 'read_curio', result: { ok: true }, isError: false },
  ]);
  assert.equal('id' in noIdCanonical[1].parts[0].functionCall, false);
  assert.equal('id' in noIdCanonical[2].parts[0].functionResponse, false);
  // When Gemini DOES return functionCall.id, both mirror that exact id
  assert.equal(modelTurn.parts[2].functionCall.id, 'fc_1');
  const toolRespTurn = round1Contents.find((c) => c.role === 'user' && c.parts.some((p) => p.functionResponse));
  assert.equal(toolRespTurn.parts[0].functionResponse.id, 'fc_1');
});

test('unsigned legacy and cross-provider tool calls flatten cleanly without bare functionCall or functionResponse parts', () => {
  const contents = toGeminiContents([
    { role: 'user', parts: [{ type: 'text', text: 'Save my preference' }] },
    {
      role: 'assistant',
      text: 'Saving now.',
      toolCalls: [{ id: 'oai_call_1', name: 'save_user_memory', args: { fact: 'IGCSE 0625', category: 'academics' } }],
    },
    {
      role: 'tool',
      toolCallId: 'oai_call_1',
      toolName: 'save_user_memory',
      result: { ok: true, action: 'added' },
      isError: false,
      attachment: { mimeType: 'image/png', data: SAMPLE_IMAGE_B64 },
    },
  ]);

  const allParts = contents.flatMap((c) => c.parts);
  assert.equal(allParts.some((p) => Boolean(p.functionCall)), false);
  assert.equal(allParts.some((p) => Boolean(p.functionResponse)), false);
  assert.ok(allParts.some((p) => typeof p.text === 'string' && p.text.includes('[Executed save_user_memory: OK')));
  assert.ok(allParts.some((p) => p.inlineData?.data === SAMPLE_IMAGE_B64));

  // Persisted history with unsigned legacy toolCalls also flattens without functionCall parts
  const history = buildCanonicalHistory(
    [
      { id: 'u1', role: 'user', text: 'Test' },
      { id: 'h1', role: 'herta', text: 'Checked.', toolCalls: [{ id: 'old_1', name: 'read_curio', status: 'done' }] },
    ],
    [{ type: 'text', text: 'Follow up?' }],
  );
  const histContents = toGeminiContents(history);
  assert.equal(histContents.flatMap((c) => c.parts).some((p) => Boolean(p.functionCall)), false);
  assert.match(histContents[1].parts[0].text, /\[Executed read_curio: OK\]/);
});
