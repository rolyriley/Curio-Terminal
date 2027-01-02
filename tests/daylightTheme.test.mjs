import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('Daylight theme defines full WCAG AA+ semantic token palette without filter: invert()', () => {
  const css = read('src/index.css');

  // Never use filter: invert() hacks
  assert.equal(/filter\s*:\s*invert\s*\(/i.test(css), false, 'Must not use filter: invert()');

  for (const token of [
    '--bg-app: #f1f5f9;',
    '--bg-sidebar: #f8fafc;',
    '--bg-header: #ffffff;',
    '--bg-card: #ffffff;',
    '--bg-inset: #f1f5f9;',
    '--bg-hover: #e2e8f0;',
    '--text-primary: #0f172a;',
    '--text-secondary: #334155;',
    '--text-muted: #475569;',
    '--border-subtle: #cbd5e1;',
    '--border-strong: #94a3b8;',
    '--badge-err-bg: #fee2e2;',
    '--badge-err-text: #991b1b;',
    '--badge-ok-bg: #dcfce7;',
    '--badge-ok-text: #166534;',
    '--badge-warn-bg: #fef3c7;',
    '--badge-warn-text: #92400e;',
    '--accent-primary-bg: #4f46e5;',
    '--color-violet-50: #1e1b4b;',
    '--color-fuchsia-100: #701a75;',
    '[data-surface="header"]',
    '[data-surface="sidebar"]',
    '[data-curio-card="true"]',
    '[data-curio-spec="true"]',
    '[data-status-badge="corrupted"]',
    '[data-status-badge="repaired"]',
    '[data-status-badge="archive"]',
    '[data-active-tab="true"]',
    '[data-chat-bubble="user"]',
    '[data-chat-bubble="herta"]',
  ]) {
    assert.ok(css.includes(token), `src/index.css missing required Daylight token/rule: ${token}`);
  }

  // Ensure default dark & amber themes stay intact
  assert.ok(css.includes('html.theme-amber body'), 'Warm Amber Night theme must remain intact');
  assert.ok(css.includes('--color-void: #09090f;'), 'Default dark Herta Terminal theme must remain intact');
});

test('Key layout, card, and chat components expose semantic theme attributes and App syncs data-theme', () => {
  assert.ok(read('src/App.jsx').includes('root.dataset.theme = theme;'));
  assert.ok(read('src/components/layout/TopBar.jsx').includes('data-surface="header"'));
  assert.ok(read('src/components/layout/MobileBottomNav.jsx').includes('data-surface="header"'));
  assert.ok(read('src/components/layout/LeftSidebar.jsx').includes('data-surface="sidebar"'));
  assert.ok(read('src/components/layout/RightDock.jsx').includes('data-surface="sidebar"'));
  assert.ok(read('src/components/layout/CenterStage.jsx').includes('data-surface="header"'));
  assert.ok(read('src/components/layout/CenterStage.jsx').includes('data-active-tab='));
  assert.ok(read('src/components/vault/CurioCard.jsx').includes('data-curio-card="true"'));
  assert.ok(read('src/components/vault/CurioCard.jsx').includes('data-curio-spec="true"'));
  assert.ok(read('src/components/vault/CurioCard.jsx').includes('data-status-badge="corrupted"'));
  assert.ok(read('src/components/vault/CurioCard.jsx').includes('data-status-badge="repaired"'));
  assert.ok(read('src/components/herta/MessageBubble.jsx').includes('data-chat-bubble='));
});
