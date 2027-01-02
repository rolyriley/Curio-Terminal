import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  GRAPH_PREFS_STORAGE_KEY,
  CIRCLE_MODE_STORAGE_KEY,
  GRAPH_VIEW_PREFS_KEY,
  CIRCLE_PRESET_FORCES,
  DEFAULT_GRAPH_PREFS,
  normalizeGraphPrefs,
  loadGraphPrefs,
  saveGraphPrefs,
  shouldApplyCloudGraphPrefs,
  toggleCircleModePrefs,
} from '../src/lib/graphConstellation.js';
import { createGraphPrefsController } from '../src/store/graphPrefsStore.js';
import { buildFullWorkspaceSnapshot } from '../src/lib/fullSnapshot.js';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function createMockStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    dump: () => Object.fromEntries(map.entries()),
  };
}

function createMockCloud({ user = null, ready = false } = {}) {
  const saved = [];
  const authListeners = new Set();
  let cloudPrefsCb = null;
  let unsubCount = 0;

  return {
    saved,
    getStatus: () => ({ user, ready }),
    subscribeAuth(fn) {
      authListeners.add(fn);
      fn(user, { ready });
      return () => authListeners.delete(fn);
    },
    listenGraphPrefs(cb) {
      cloudPrefsCb = cb;
      return () => {
        unsubCount += 1;
        cloudPrefsCb = null;
      };
    },
    saveGraphPrefs(prefs) {
      saved.push(prefs);
    },
    emitCloudPrefs(raw) {
      cloudPrefsCb?.(raw);
    },
    setAuth(nextUser, nextReady) {
      user = nextUser;
      ready = nextReady;
      authListeners.forEach((fn) => fn(user, { ready }));
    },
    getUnsubCount: () => unsubCount,
  };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('loadGraphPrefs handles missing key, partial legacy aliases, migration, clamping, and corrupted JSON', () => {
  // Missing key returns defaults
  const empty = createMockStorage();
  assert.deepEqual(loadGraphPrefs(empty), DEFAULT_GRAPH_PREFS);

  // Partial object with legacy aliases merges defaults & clamps safely
  const partial = createMockStorage({
    [GRAPH_PREFS_STORAGE_KEY]: JSON.stringify({
      showArrows: true,
      showSectors: false,
      repulsion: 9999,
      linkDistance: 10,
      centralGravity: 0.9,
      gentleOrbit: true,
      orbitSpeed: 0.05,
      colorMode: 'invalid-mode',
      savedForces: { repulsion: 455, linkDistance: 190, centralGravity: 0.07 },
      updatedAt: 12345.9,
    }),
  });
  const loadedPartial = loadGraphPrefs(partial);
  assert.equal(loadedPartial.showArrows, true);
  assert.equal(loadedPartial.showSectors, false);
  assert.equal(loadedPartial.showTags, true);
  assert.equal(loadedPartial.repel, 900);
  assert.equal(loadedPartial.distance, 30);
  assert.equal(loadedPartial.centralGravity, 0.4);
  assert.equal(loadedPartial.orbitEnabled, true);
  assert.equal(loadedPartial.orbitSpeed, 0.001);
  assert.equal(loadedPartial.colorMode, 'sm2');
  assert.deepEqual(loadedPartial.preCircleSnapshot, { repel: 455, distance: 190, centralGravity: 0.07 });
  assert.equal(loadedPartial.updatedAt, 12345);

  // One-time migration from legacy keys when unified key is absent
  const legacy = createMockStorage({
    [CIRCLE_MODE_STORAGE_KEY]: '1',
    [GRAPH_VIEW_PREFS_KEY]: JSON.stringify({
      clockMode: true,
      orbitEnabled: true,
      orbitSpeed: 0.0003,
      breathingGlow: false,
      rightClickRepel: true,
    }),
  });
  const migrated = loadGraphPrefs(legacy);
  assert.equal(migrated.circleMode, true);
  assert.equal(migrated.repel, CIRCLE_PRESET_FORCES.repel);
  assert.equal(migrated.distance, CIRCLE_PRESET_FORCES.distance);
  assert.equal(migrated.centralGravity, CIRCLE_PRESET_FORCES.centralGravity);
  assert.equal(migrated.clockMode, true);
  assert.equal(migrated.orbitEnabled, true);
  assert.equal(migrated.orbitSpeed, 0.0003);
  assert.equal(migrated.breathingGlow, false);
  assert.equal(migrated.rightClickRepel, true);
  assert.equal(migrated.updatedAt, 0);

  // Corrupted JSON and non-object JSON fall back safely without throwing
  for (const bad of ['{bad json', 'null', '[]', '"hello"', '42']) {
    const s = createMockStorage({ [GRAPH_PREFS_STORAGE_KEY]: bad });
    assert.deepEqual(loadGraphPrefs(s), DEFAULT_GRAPH_PREFS);
  }
});

test('remounting controller while Circle mode is active preserves custom sliders (no preset clobbering)', () => {
  const storage = createMockStorage();
  const custom = normalizeGraphPrefs({
    circleMode: true,
    showSectors: false,
    showArrows: true,
    orbitEnabled: true,
    colorMode: 'subject',
    repel: 444,
    distance: 175,
    centralGravity: 0.27,
    preCircleSnapshot: { repel: 510, distance: 160, centralGravity: 0.05 },
    updatedAt: 5000,
  });
  saveGraphPrefs(custom, storage);

  // Simulate page reload / fresh mount
  const reloaded = createGraphPrefsController({ storage, cloud: createMockCloud() });
  const p = reloaded.store.getState().prefs;
  assert.equal(p.circleMode, true);
  assert.equal(p.repel, 444);
  assert.equal(p.distance, 175);
  assert.equal(p.centralGravity, 0.27);
  assert.equal(p.showSectors, false);
  assert.equal(p.showArrows, true);
  assert.equal(p.orbitEnabled, true);
  assert.equal(p.colorMode, 'subject');

  // Turning Circle mode OFF restores preCircleSnapshot even after reload
  const off = reloaded.actions.toggleCircleMode();
  assert.equal(off.circleMode, false);
  assert.equal(off.repel, 510);
  assert.equal(off.distance, 160);
  assert.equal(off.centralGravity, 0.05);
  assert.equal(off.preCircleSnapshot, null);
  reloaded.actions.dispose();
});

test('toggleCircleModePrefs snapshots custom forces ON and restores exact values OFF', () => {
  const start = normalizeGraphPrefs({ repel: 525, distance: 185, centralGravity: 0.08, showTags: false });
  const on = toggleCircleModePrefs(start, 2000);
  assert.equal(on.circleMode, true);
  assert.equal(on.repel, CIRCLE_PRESET_FORCES.repel);
  assert.equal(on.distance, CIRCLE_PRESET_FORCES.distance);
  assert.equal(on.centralGravity, CIRCLE_PRESET_FORCES.centralGravity);
  assert.deepEqual(on.preCircleSnapshot, { repel: 525, distance: 185, centralGravity: 0.08 });
  assert.equal(on.showTags, false);

  const off = toggleCircleModePrefs(on, 3000);
  assert.equal(off.circleMode, false);
  assert.equal(off.repel, 525);
  assert.equal(off.distance, 185);
  assert.equal(off.centralGravity, 0.08);
  assert.equal(off.preCircleSnapshot, null);
});

test('immediate checkbox save vs debounced slider save and flushLocal', async () => {
  const storage = createMockStorage();
  const cloud = createMockCloud();
  let tick = 1000;
  const ctrl = createGraphPrefsController({
    storage,
    cloud,
    localDebounceMs: 40,
    cloudDebounceMs: 120,
    now: () => (tick += 10),
  });

  // Immediate discrete toggle writes synchronously to localStorage
  ctrl.actions.updatePrefs({ showArrows: true, colorMode: 'recency' });
  const afterToggle = JSON.parse(storage.dump()[GRAPH_PREFS_STORAGE_KEY]);
  assert.equal(afterToggle.showArrows, true);
  assert.equal(afterToggle.colorMode, 'recency');
  assert.equal(ctrl.store.getState().saveState, 'saved');

  // Debounced slider updates in-memory state immediately but defers localStorage write
  ctrl.actions.updatePrefs({ repel: 615 }, { debounceMs: 50 });
  assert.equal(ctrl.store.getState().prefs.repel, 615);
  assert.equal(ctrl.store.getState().saveState, 'saving');
  assert.equal(JSON.parse(storage.dump()[GRAPH_PREFS_STORAGE_KEY]).repel, DEFAULT_GRAPH_PREFS.repel);

  // Wait for debounce flush
  await wait(80);
  assert.equal(ctrl.store.getState().saveState, 'saved');
  assert.equal(JSON.parse(storage.dump()[GRAPH_PREFS_STORAGE_KEY]).repel, 615);

  // flushLocal persists pending slider immediately (e.g. beforeunload)
  ctrl.actions.updatePrefs({ distance: 210 }, { debounceMs: 500 });
  assert.equal(ctrl.store.getState().saveState, 'saving');
  ctrl.actions.flushLocal();
  assert.equal(ctrl.store.getState().saveState, 'saved');
  assert.equal(JSON.parse(storage.dump()[GRAPH_PREFS_STORAGE_KEY]).distance, 210);

  // resetDefaults restores defaults immediately and survives reload
  ctrl.actions.resetDefaults();
  const resetDump = JSON.parse(storage.dump()[GRAPH_PREFS_STORAGE_KEY]);
  assert.equal(resetDump.repel, DEFAULT_GRAPH_PREFS.repel);
  assert.equal(resetDump.distance, DEFAULT_GRAPH_PREFS.distance);
  assert.equal(resetDump.showArrows, false);
  assert.equal(resetDump.colorMode, 'sm2');
  ctrl.actions.dispose();
});

test('debounced cloud sync skips anonymous users, syncs non-anonymous accounts, and enforces newest updatedAt', async () => {
  // Anonymous guest must NEVER write or listen to cloud graphPrefs
  const guestStorage = createMockStorage();
  const guestCloud = createMockCloud({ user: { uid: 'g1', isAnonymous: true }, ready: true });
  const guestCtrl = createGraphPrefsController({ storage: guestStorage, cloud: guestCloud, cloudDebounceMs: 40 });
  guestCtrl.actions.boot();
  guestCtrl.actions.updatePrefs({ showTags: false });
  await wait(70);
  assert.equal(guestCloud.saved.length, 0);
  guestCtrl.actions.dispose();

  // Signed-in non-anonymous user debounces writes and applies strictly newer cloud docs
  const userStorage = createMockStorage();
  const userCloud = createMockCloud({ user: { uid: 'u1', email: 'riley.yj.leong@gmail.com', isAnonymous: false }, ready: true });
  let clock = 5000;
  const userCtrl = createGraphPrefsController({
    storage: userStorage,
    cloud: userCloud,
    cloudDebounceMs: 50,
    now: () => clock,
  });
  userCtrl.actions.boot();

  userCtrl.actions.updatePrefs({ repel: 410 });
  userCtrl.actions.updatePrefs({ repel: 470 });
  assert.equal(userCloud.saved.length, 0, 'Cloud write must be debounced');
  await wait(80);
  assert.equal(userCloud.saved.length, 1, 'Rapid updates coalesce into one cloud write');
  assert.equal(userCloud.saved[0].repel, 470);

  // Stale or equal cloud timestamps must NOT overwrite newer local edits
  assert.equal(shouldApplyCloudGraphPrefs({ updatedAt: 5000 }, { updatedAt: 5000 }), false);
  assert.equal(shouldApplyCloudGraphPrefs({ updatedAt: 5000 }, { updatedAt: 4999 }), false);
  assert.equal(userCtrl.actions.applyCloudPrefs({ repel: 120, updatedAt: 4999 }), false);
  assert.equal(userCtrl.actions.applyCloudPrefs({ repel: 120, updatedAt: 5000 }), false);
  assert.equal(userCtrl.store.getState().prefs.repel, 470);

  // Strictly newer cloud doc wins and persists locally without redundant cloud write
  userCloud.emitCloudPrefs({ repel: 305, showArrows: true, updatedAt: 9000 });
  assert.equal(userCtrl.store.getState().prefs.repel, 305);
  assert.equal(userCtrl.store.getState().prefs.showArrows, true);
  assert.equal(JSON.parse(userStorage.dump()[GRAPH_PREFS_STORAGE_KEY]).repel, 305);
  await wait(70);
  assert.equal(userCloud.saved.length, 1, 'Applying cloud prefs must not echo a redundant write');

  // Switching to signed-out detaches cloud listener cleanly
  userCloud.setAuth(null, false);
  assert.ok(userCloud.getUnsubCount() >= 1);
  userCtrl.actions.dispose();
});

test('full workspace snapshot includes graphPrefs without secrets and KnowledgeGraphView exposes footer UI', () => {
  const snap = buildFullWorkspaceSnapshot({
    curios: [],
    sectors: [],
    graphPrefs: { showArrows: true, repel: 455, distance: 170, centralGravity: 0.22, apiKey: 'LEAK-GUARD' },
    settings: { geminiApiKey: 'AIza-SECRET', theme: 'daylight' },
  });
  assert.equal(snap.collections.graphPrefs.showArrows, true);
  assert.equal(snap.collections.graphPrefs.repel, 455);
  assert.equal(snap.collections.graphPrefs.distance, 170);
  assert.equal(snap.collections.graphPrefs.centralGravity, 0.22);
  assert.equal(JSON.stringify(snap).includes('LEAK-GUARD'), false);
  assert.equal(JSON.stringify(snap).includes('AIza-SECRET'), false);

  const view = read('src/components/graph/KnowledgeGraphView.jsx');
  assert.ok(view.includes('Auto-saved'), 'Missing Auto-saved indicator');
  assert.ok(view.includes('Reset Defaults'), 'Missing Reset Defaults button');
  assert.ok(view.includes('data-graph-autosave="true"'), 'Missing Daylight semantic autosave attribute');
  assert.equal(view.includes('CIRCLE_PRESET_FORCES'), false, 'KnowledgeGraphView must NOT apply CIRCLE_PRESET_FORCES on mount');
  assert.ok(read('src/index.css').includes('html.theme-daylight [data-graph-autosave="true"]'), 'Missing Daylight autosave rule');
});
