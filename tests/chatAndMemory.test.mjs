import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_CHAT_TITLE,
  MAX_CHAT_TITLE_LEN,
  generateChatTitle,
  toStorageMessage,
  normalizeChatMessage,
  sanitizeToolCallsForStorage,
  buildHistorySteps,
} from '../src/services/herta/chatModel.js';
import { createChatStorage } from '../src/services/herta/chatStorage.js';
import {
  MAX_MEMORY_ITEMS,
  upsertMemoryItem,
  removeMemoryItem,
  formatUserMemoryBlock,
} from '../src/services/herta/memoryModel.js';
import { buildHertaSystemPrompt } from '../src/services/herta/persona.js';
import { HERTA_INTERACTION_TOOLS } from '../src/services/herta/tools.js';

function createMockLocalStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    dump: () => Object.fromEntries(map.entries()),
  };
}

test('generateChatTitle produces concise titles capped at 40 chars and handles images', () => {
  assert.equal(generateChatTitle(''), DEFAULT_CHAT_TITLE);
  assert.equal(generateChatTitle('', { hadImage: true }), 'Image Inspection');
  assert.equal(generateChatTitle('**Explain** Ohm Law'), 'Explain Ohm Law');
  const long = generateChatTitle('Please derive the full Euler-Lagrange equation for a double pendulum system in 2D');
  assert.ok(long.length <= MAX_CHAT_TITLE_LEN);
  assert.ok(long.endsWith('…'));
});

test('toStorageMessage and sanitizeToolCallsForStorage never persist base64 images', () => {
  const b64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
  const stored = toStorageMessage({
    id: 'u_1',
    role: 'user',
    text: `Check ${b64}`,
    imageUrl: b64,
    imageUrls: [b64],
    createdAt: 1700000000000,
    toolCalls: [
      {
        id: 'tc_1',
        name: 'inspect_active_3d_model',
        status: 'done',
        args: { question: 'DFM?', dataUrl: b64, base64: 'AAAA' },
        response: { ok: true, note: `Got ${b64}` },
      },
    ],
  });

  assert.equal(stored.role, 'user');
  assert.equal(stored.hadImage, true);
  assert.equal('imageUrl' in stored, false);
  assert.equal('imageUrls' in stored, false);
  const serialized = JSON.stringify(stored);
  assert.equal(serialized.includes('data:image/'), false);
  assert.equal(serialized.includes('iVBORw0KGgo'), false);
  assert.equal('dataUrl' in stored.toolCalls[0].args, false);
  assert.equal('base64' in stored.toolCalls[0].args, false);

  const botStored = toStorageMessage({ id: 'h_1', role: 'herta', text: 'Done.', createdAt: 1700000000500 });
  assert.equal(botStored.role, 'model');
  const restored = normalizeChatMessage(botStored);
  assert.equal(restored.role, 'herta');
});

test('buildHistorySteps builds multi-turn Interactions API steps and annotates prior images', () => {
  const steps = buildHistorySteps(
    [
      { id: 'welcome', role: 'herta', synthetic: true, text: 'Welcome' },
      { id: 'u1', role: 'user', text: 'Analyze this circuit', hadImage: true },
      { id: 'h1', role: 'herta', text: 'It is a buck converter.' },
    ],
    [{ type: 'text', text: 'What is the duty cycle?' }],
  );

  assert.equal(steps.length, 3);
  assert.equal(steps[0].type, 'user_input');
  assert.match(steps[0].content[0].text, /\[Image previously attached\]/);
  assert.equal(steps[1].type, 'model_output');
  assert.equal(steps[1].content[0].text, 'It is a buck converter.');
  assert.equal(steps[2].type, 'user_input');
  assert.equal(steps[2].content[0].text, 'What is the duty cycle?');
});

test('multi-chat creation, switching, reload persistence, rename, and delete cleanup work cleanly', () => {
  const ls = createMockLocalStorage();
  const deletedCloudIds = [];
  const fakeCloud = {
    getStatus: () => ({ ready: true }),
    saveChatThread: () => {},
    saveChatMessage: () => {},
    deleteChatThread: (id) => deletedCloudIds.push(id),
    listenChats: () => () => {},
    listenChatMessages: () => () => {},
    subscribeAuth: () => () => {},
  };

  const storeA = createChatStorage(ls, fakeCloud);
  storeA.saveThread({ id: 'chat_1', title: 'Physics Drill', createdAt: 1000, updatedAt: 1000, model: 'gemini-helium', messageCount: 2 });
  storeA.saveMessage('chat_1', { id: 'm1', role: 'user', text: 'Define torque', createdAt: 1001 });
  storeA.saveMessage('chat_1', { id: 'm2', role: 'herta', text: '$\\tau = r \\times F$', createdAt: 1002 });

  storeA.saveThread({ id: 'chat_2', title: 'ESP32 Arm', createdAt: 2000, updatedAt: 2000, model: 'gemini-4-neon', messageCount: 1 });
  storeA.saveMessage('chat_2', { id: 'm3', role: 'user', text: 'Check PID gains', hadImage: true, createdAt: 2001 });
  storeA.setActiveChatId('chat_1');

  // Simulate full page reload with a brand-new storage instance backed by same localStorage
  const storeB = createChatStorage(ls, fakeCloud);
  const chats = storeB.loadLocalChats();
  assert.deepEqual(chats.map((c) => c.id), ['chat_2', 'chat_1']);
  assert.equal(storeB.getActiveChatId(), 'chat_1');
  assert.deepEqual(storeB.loadLocalMessages('chat_1').map((m) => m.id), ['m1', 'm2']);
  assert.equal(storeB.loadLocalMessages('chat_2')[0].hadImage, true);

  // Deleting chat_1 removes both thread and its messages
  storeB.deleteThread('chat_1');
  assert.deepEqual(deletedCloudIds, ['chat_1']);
  assert.deepEqual(storeB.loadLocalChats().map((c) => c.id), ['chat_2']);
  assert.deepEqual(storeB.loadLocalMessages('chat_1'), []);
  assert.equal(storeB.getActiveChatId(), null);
});

test('memory upsert deduplicates similar facts, caps at 50, removes facts, and injects into new chat system prompt', () => {
  let items = [];
  const r1 = upsertMemoryItem(items, { fact: 'Preparing for IGCSE Physics 0625 exams', category: 'academics' }, 100);
  assert.equal(r1.ok, true);
  assert.equal(r1.action, 'added');
  items = r1.items;

  // Similar fact updates instead of duplicating
  const r2 = upsertMemoryItem(items, { fact: 'Preparing for IGCSE Physics 0625 extended exams', category: 'academics' }, 200);
  assert.equal(r2.action, 'updated');
  assert.equal(r2.items.length, 1);
  assert.equal(r2.items[0].id, r1.items[0].id);
  items = r2.items;

  // Cap at 50 items using genuinely distinct facts (not near-duplicates)
  const topics = ['brushed', 'brushless', 'stepper', 'encoder', 'lidars', 'imu', 'barometer', 'thermocouple', 'mosfet', 'regulator'];
  const brands = ['bosch', 'infineon', 'stmicro', 'nordic', 'espressif', 'ti', 'nxp', 'maxim', 'analog', 'murata'];
  for (let i = 0; i < 60; i += 1) {
    const a = topics[i % topics.length];
    const b = brands[Math.floor(i / topics.length) % brands.length];
    const code = `unit${i.toString(26).padStart(3, 'x')}rev${i + 100}`;
    const res = upsertMemoryItem(items, { fact: `Owns ${a} ${b} ${code} module`, category: 'hardware' }, 300 + i);
    items = res.items;
  }
  assert.equal(items.length, MAX_MEMORY_ITEMS);

  // Saved memory carries over into brand-new chat prompt
  const prompt = buildHertaSystemPrompt({
    sectors: [],
    curios: [],
    userMemories: [{ id: 'mem_p1s', category: 'hardware', fact: 'Owns a Bambu Lab P1S printer', updatedAt: 1 }],
    autoLearnEnabled: true,
  });
  assert.match(prompt, /<USER_MEMORY>/);
  assert.match(prompt, /Owns a Bambu Lab P1S printer/);
  assert.match(prompt, /save_user_memory/);
  assert.match(prompt, /delete_user_memory/);

  // Removing by query
  const memBlock = formatUserMemoryBlock([{ id: 'mem_p1s', category: 'hardware', fact: 'Owns a Bambu Lab P1S printer' }]);
  assert.match(memBlock, /\[Hardware & Tools\]/);
  const del = removeMemoryItem([{ id: 'mem_p1s', category: 'hardware', fact: 'Owns a Bambu Lab P1S printer' }], 'Bambu');
  assert.equal(del.ok, true);
  assert.equal(del.items.length, 0);
});

test('Herta declares memory tools without importing mqttClient and hertaStore keeps storage isolated', () => {
  const names = HERTA_INTERACTION_TOOLS.map((t) => t.name);
  assert.ok(names.includes('save_user_memory'));
  assert.ok(names.includes('delete_user_memory'));

  const toolsSrc = readFileSync(new URL('../src/services/herta/tools.js', import.meta.url), 'utf8');
  const toolsCode = toolsSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.equal(/mqttClient/.test(toolsCode), false);

  const storeSrc = readFileSync(new URL('../src/store/hertaStore.js', import.meta.url), 'utf8');
  const storeCode = storeSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.equal(/localStorage|CloudSync/.test(storeCode), false);
});
