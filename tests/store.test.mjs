import test from 'node:test';
import assert from 'node:assert/strict';
import { shallowEqual } from '../src/store/createStore.js';
import { DEFAULT_GEMINI_MODEL, updateSettings, settingsStore } from '../src/services/settings.js';

test('shallowEqual compares non-plain objects by reference', () => {
  const b1 = new ArrayBuffer(16);
  const b2 = new ArrayBuffer(16);
  assert.equal(shallowEqual(b1, b1), true);
  assert.equal(shallowEqual(b1, b2), false);

  const d1 = new Date(1000);
  const d2 = new Date(1000);
  assert.equal(shallowEqual(d1, d1), true);
  assert.equal(shallowEqual(d1, d2), false);

  assert.equal(shallowEqual(new Map([['a', 1]]), new Map([['a', 1]])), false);
  assert.equal(shallowEqual(new Set([1]), new Set([1])), false);
});

test('shallowEqual compares plain objects and arrays shallowly', () => {
  assert.equal(shallowEqual({ a: 1, b: 'x' }, { a: 1, b: 'x' }), true);
  assert.equal(shallowEqual({ a: 1, b: 'x' }, { a: 1, b: 'y' }), false);
  assert.equal(shallowEqual({ a: 1 }, { a: 1, b: undefined }), false);
  assert.equal(shallowEqual(Object.assign(Object.create(null), { k: 1 }), { k: 1 }), true);

  assert.equal(shallowEqual([1, 2, 3], [1, 2, 3]), true);
  assert.equal(shallowEqual([1, 2], [1, 2, 3]), false);
  assert.equal(shallowEqual([1, 2], [1, 9]), false);
  assert.equal(shallowEqual([], {}), false);
});

test('settings auto-migrates retired Gemini model IDs to DEFAULT_GEMINI_MODEL', () => {
  updateSettings({ geminiModel: 'gemini-2.5-flash' });
  assert.equal(settingsStore.getState().geminiModel, DEFAULT_GEMINI_MODEL);
  updateSettings({ geminiModel: 'gemini-2.0-flash' });
  assert.equal(settingsStore.getState().geminiModel, DEFAULT_GEMINI_MODEL);
  updateSettings({ geminiModel: 'gemini-3.5-flash-lite' });
  assert.equal(settingsStore.getState().geminiModel, 'gemini-3.5-flash-lite');
});
