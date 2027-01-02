import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createTrashEntry, pushTrashEntry, popTrashEntry } from '../src/lib/softDelete.js';
import { applyShortcutOverride, resolveShortcuts, eventMatchesCombo } from '../src/lib/shortcuts.js';

test('Batch 7: soft-delete Trash Bin push and pop helpers preserve payload', () => {
  const entry = createTrashEntry('curio', { id: 'c1', title: 'Momentum' });
  const list = pushTrashEntry([], entry);
  assert.equal(list.length, 1);
  const { entry: popped, remaining } = popTrashEntry(list, entry.trashId);
  assert.equal(popped.payload.title, 'Momentum');
  assert.equal(remaining.length, 0);
});

test('Batch 7: shortcut remapper updates unlocked combos and locks Shift+Escape kill switch', () => {
  const ov = applyShortcutOverride({}, 'formulas', 'Alt+G');
  const ovBlocked = applyShortcutOverride(ov, 'killSwitch', 'Ctrl+Q');
  const resolved = resolveShortcuts(ovBlocked);
  assert.equal(resolved.find((s) => s.id === 'formulas').combo, 'Alt+G');
  assert.equal(resolved.find((s) => s.id === 'killSwitch').combo, 'Shift+Escape');
  assert.equal(eventMatchesCombo({ key: 'g', code: 'KeyG', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false }, 'Alt+G'), true);
});

test('Batch 7: PWA manifest.webmanifest uses relative paths + share_target, sw.js bypasses auth/API hosts', () => {
  const mf = JSON.parse(fs.readFileSync('public/manifest.webmanifest', 'utf8'));
  assert.equal(mf.start_url, './');
  assert.equal(mf.scope, './');
  assert.equal(mf.icons[0].src, './icon.svg');
  assert.equal(mf.share_target.action, './?share_target=1');

  const sw = fs.readFileSync('public/sw.js', 'utf8');
  assert.match(sw, /googleapis\.com/);
  assert.match(sw, /identitytoolkit/);
  assert.match(sw, /api\.openai\.com/);
  assert.match(sw, /api\.anthropic\.com/);
  assert.match(sw, /\/oauth/);
});
