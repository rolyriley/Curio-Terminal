import test from 'node:test';
import assert from 'node:assert/strict';
import { DECK_STATE_TOPIC, buildDeckStatePayload, createDeckPublisher } from '../src/lib/deckBridge.js';

test('Batch 8: buildDeckStatePayload derives mode accurately', () => {
  const halted = buildDeckStatePayload({ halted: true, timerRunning: true, timerMode: 'pomodoro', timerPct: 45 });
  assert.equal(halted.mode, 'halt');
  assert.equal(halted.timerPct, 45);

  const pomo = buildDeckStatePayload({ timerRunning: true, timerMode: 'pomodoro', timerPct: 120, dueCount: 3, focusMinToday: 50, mqttOk: true, watchdogOk: true });
  assert.equal(pomo.mode, 'pomodoro');
  assert.equal(pomo.timerPct, 100);
  assert.equal(pomo.dueCount, 3);

  const exam = buildDeckStatePayload({ timerRunning: true, timerMode: 'exam', timerPct: 22 });
  assert.equal(exam.mode, 'exam');
});

test('Batch 8: createDeckPublisher throttles, deduplicates, and sends immediately on halt/mode change', () => {
  const sent = [];
  const pub = createDeckPublisher((topic, json) => sent.push({ topic, payload: JSON.parse(json) }), { throttleMs: 2000 });

  const base = buildDeckStatePayload({ timerRunning: true, timerMode: 'pomodoro', timerPct: 10 });
  assert.equal(pub.send(base, 1000), true);
  assert.equal(sent[0].topic, DECK_STATE_TOPIC);

  // Dedupe identical payload
  assert.equal(pub.send(base, 5000), false);

  // Throttled update within 2000ms for same mode
  assert.equal(pub.send({ ...base, timerPct: 12 }, 1500), false);

  // Allowed after throttle expires
  assert.equal(pub.send({ ...base, timerPct: 12 }, 3200), true);

  // Immediate bypass on halt / mode change even 50ms later
  assert.equal(pub.send({ ...base, mode: 'halt' }, 3250), true);
  assert.equal(sent.length, 3);
  assert.equal(sent[2].payload.mode, 'halt');
});
