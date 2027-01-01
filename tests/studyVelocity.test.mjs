import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCanonicalHistory,
  toGeminiContents,
  buildOpenAiPayload,
  buildAnthropicPayload,
} from '../src/services/llmAdapter.js';
import {
  SKETCH_COLORS,
  computeStrokeWidth,
  pushStroke,
  undoStroke,
  clearStrokes,
  hasVisibleInk,
} from '../src/lib/sketchCanvas.js';
import {
  normalizeInboxItem,
  toFirestoreInboxItem,
  sortInboxItems,
  buildInboxBatchPrompt,
} from '../src/services/inbox/inboxModel.js';
import { createInboxStorage } from '../src/services/inbox/inboxStorage.js';
import {
  computeExamPaceMetrics,
  formatPaceDelta,
  formatPaceSummaryText,
} from '../src/lib/examPace.js';

function createMockLS() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

test('4-image past-paper audit turn serializes cleanly across Gemini, OpenAI, and Anthropic', () => {
  const imgs = ['AAAA', 'BBBB', 'CCCC', 'DDDD'].map((d) => ({
    type: 'image',
    mime_type: 'image/png',
    data: d,
  }));
  const canonical = buildCanonicalHistory([], [
    { type: 'text', text: 'Grade these 4 pages' },
    ...imgs,
  ]);

  const gem = toGeminiContents(canonical);
  const gemImgs = gem[0].parts.filter((p) => p.inlineData);
  assert.equal(gemImgs.length, 4);
  assert.deepEqual(gemImgs.map((p) => p.inlineData.data), ['AAAA', 'BBBB', 'CCCC', 'DDDD']);

  const oai = buildOpenAiPayload({ model: 'gpt-4o-mini', messages: canonical, tools: [] });
  const oaiImgs = oai.messages[0].content.filter((b) => b.type === 'image_url');
  assert.equal(oaiImgs.length, 4);
  assert.equal(oaiImgs[3].image_url.url, 'data:image/png;base64,DDDD');

  const ant = buildAnthropicPayload({ model: 'claude-sonnet-4-20250514', messages: canonical, tools: [] });
  const antImgs = ant.messages[0].content.filter((b) => b.type === 'image');
  assert.equal(antImgs.length, 4);
  assert.equal(antImgs[2].source.data, 'CCCC');
  assert.equal('temperature' in ant, false);
});

test('sketchCanvas stroke helpers handle pen, eraser, undo, clear, and visibility checks', () => {
  assert.equal(SKETCH_COLORS.length, 3);
  assert.ok(computeStrokeWidth('eraser', 0.5) > computeStrokeWidth('pen', 0.5));

  let s = [];
  assert.equal(hasVisibleInk(s), false);
  s = pushStroke(s, { tool: 'eraser', color: '#000', points: [{ x: 0.1, y: 0.1, pressure: 0.5 }] });
  assert.equal(hasVisibleInk(s), false);
  s = pushStroke(s, { tool: 'pen', color: '#22d3ee', points: [{ x: 0.2, y: 0.2, pressure: 0.7 }] });
  assert.equal(hasVisibleInk(s), true);
  s = undoStroke(s);
  assert.equal(hasVisibleInk(s), false);
  s = clearStrokes();
  assert.equal(s.length, 0);
});

test('Scratch Inbox strips base64 from Firestore payloads, persists metadata locally, and builds batch prompt', () => {
  const b64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
  const item = normalizeInboxItem({
    id: 'ibx_1',
    note: `Forgot factor of 2 in ${b64}`,
    subject: 'Physics',
    status: 'pending',
    hadImage: true,
    createdAt: 5000,
  });
  const fsDoc = toFirestoreInboxItem(item);
  assert.equal(JSON.stringify(fsDoc).includes('data:image/'), false);
  assert.equal(JSON.stringify(fsDoc).includes('iVBORw0KGgo'), false);
  assert.equal(fsDoc.hadImage, true);
  assert.equal(fsDoc.imageCount, 1);

  const cloudSaved = [];
  const ls = createMockLS();
  const storage = createInboxStorage(ls, {
    getStatus: () => ({ ready: true }),
    saveScratchInboxItem: (it) => cloudSaved.push(it),
    deleteScratchInboxItem: () => {},
  });
  storage.saveItem(item);
  assert.equal(cloudSaved.length, 1);
  assert.equal(storage.loadLocal()[0].subject, 'Physics');

  const sorted = sortInboxItems([
    { id: 'done', status: 'processed', createdAt: 9999 },
    { id: 'p1', status: 'pending', createdAt: 100 },
    { id: 'p2', status: 'pending', createdAt: 200 },
  ]);
  assert.deepEqual(sorted.map((x) => x.id), ['p2', 'p1', 'done']);

  const prompt = buildInboxBatchPrompt([item], { attachedImageCount: 1 });
  assert.match(prompt, /\[Physics\]/);
  assert.match(prompt, /1 local screenshot/);
  assert.match(prompt, /Negative Curio/);
});

test('Exam Pace calculator computes target/avg pace, status deltas, and concise summary text', () => {
  const ahead = computeExamPaceMetrics({
    elapsedSec: 300,
    totalSec: 2700,
    totalQuestions: 40,
    completedCount: 10,
    currentQ: 11,
  });
  assert.equal(ahead.targetSecPerQ, 67.5);
  assert.equal(ahead.actualAvgSecPerQ, 30);
  assert.equal(ahead.paceStatus, 'ahead');
  assert.match(formatPaceDelta(ahead.deltaSec), /ahead/);

  const behind = computeExamPaceMetrics({
    elapsedSec: 1200,
    totalSec: 2700,
    totalQuestions: 40,
    completedCount: 10,
    currentQ: 11,
  });
  assert.equal(behind.paceStatus, 'behind');
  assert.match(formatPaceDelta(behind.deltaSec), /behind/);

  const text = formatPaceSummaryText({
    durationMin: 45,
    totalQuestions: 40,
    completedCount: 38,
    elapsedSec: 2650,
    avgSecPerQ: 69.7,
    targetSecPerQ: 67.5,
    skippedQs: [7, 19],
  });
  assert.match(text, /38\/40 Qs/);
  assert.match(text, /69\.7s\/Q/);
  assert.match(text, /Q7, Q19/);
});
