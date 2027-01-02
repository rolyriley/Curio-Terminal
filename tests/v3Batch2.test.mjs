import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SKETCH_COLORS,
  SKETCH_PALETTE,
  SKETCH_BACKGROUNDS,
  SKETCH_TOOLS,
  snapStrokeToShape,
  hasVisibleInk,
  pushStroke,
} from '../src/lib/sketchCanvas.js';
import {
  BUILTIN_SLASH_MACROS,
  filterSlashMacros,
  sliceMessagesForFork,
  normalizeSlashMacro,
} from '../src/lib/slashMacros.js';

test('Scratchpad Pro preserves SKETCH_COLORS=3 while adding pro palette, backgrounds, tools, and shape snapping', () => {
  assert.equal(SKETCH_COLORS.length, 3);
  assert.ok(SKETCH_PALETTE.length >= 6);
  assert.deepEqual(SKETCH_BACKGROUNDS.map((b) => b.id), ['blank', 'dot', 'graph', 'iso']);
  for (const id of ['pen', 'eraser', 'line', 'arrow', 'axes', 'rect', 'circle', 'hex']) {
    assert.ok(SKETCH_TOOLS.some((t) => t.id === id), `Missing tool ${id}`);
  }

  // Shift+pen snaps to straight line at 15-degree increments
  const snapped = snapStrokeToShape({ x: 0, y: 0 }, { x: 1, y: 0.05 }, 'pen', true);
  assert.equal(snapped.kind, 'line');
  assert.equal(Math.abs(snapped.end.y) < 1e-6, true);

  // Shape primitives count as visible ink
  const s = pushStroke([], { kind: 'hex', color: '#22d3ee', start: { x: 0.2, y: 0.2 }, end: { x: 0.6, y: 0.6 } });
  assert.equal(hasVisibleInk(s), true);
});

test('/slash prompt macro filtering and custom macro normalization', () => {
  assert.ok(BUILTIN_SLASH_MACROS.length >= 5);
  assert.deepEqual(
    filterSlashMacros(BUILTIN_SLASH_MACROS, '/').map((m) => m.command),
    ['/audit', '/ms', '/dfm', '/feynman', '/calc'],
  );
  assert.deepEqual(
    filterSlashMacros(BUILTIN_SLASH_MACROS, '/df').map((m) => m.command),
    ['/dfm'],
  );
  assert.equal(filterSlashMacros(BUILTIN_SLASH_MACROS, '/dfm extra words').length, 0);
  assert.equal(filterSlashMacros(BUILTIN_SLASH_MACROS, 'hello').length, 0);

  const custom = normalizeSlashMacro({ command: 'chem', label: 'Chem Check', prompt: 'Balance this equation:' });
  assert.equal(custom.command, '/chem');
  assert.equal(custom.label, 'Chem Check');
});

test('sliceMessagesForFork clones non-synthetic history cleanly up to target message', () => {
  const msgs = [
    { id: 'welcome', synthetic: true, role: 'herta', text: 'hi' },
    { id: 'u1', role: 'user', text: 'q1' },
    { id: 'h1', role: 'herta', text: 'a1' },
    { id: 'u2', role: 'user', text: 'q2' },
    { id: 'h2', role: 'herta', text: 'a2' },
  ];
  const fork = sliceMessagesForFork(msgs, 'h1');
  assert.deepEqual(fork.map((m) => m.id), ['u1', 'h1']);
  assert.deepEqual(sliceMessagesForFork(msgs, 'missing'), []);
});
