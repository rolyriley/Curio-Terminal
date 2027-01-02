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
    '--bg-app: #f8fafc;',
    '--bg-sidebar: #f8fafc;',
    '--bg-header: #ffffff;',
    '--bg-card: #ffffff;',
    '--bg-inset: #f1f5f9;',
    '--bg-hover: #e2e8f0;',
    '--text-primary: #0f172a;',
    '--text-secondary: #334155;',
    '--text-muted: #64748b;',
    '--border-subtle: #e2e8f0;',
    '--border-strong: #cbd5e1;',
    '--badge-err-bg: #fee2e2;',
    '--badge-err-text: #b91c1c;',
    '--badge-ok-bg: #dcfce7;',
    '--badge-ok-text: #15803d;',
    '--badge-warn-bg: #fef3c7;',
    '--badge-warn-text: #92400e;',
    '--accent-primary-bg: #4f46e5;',
    '--color-violet-50: #1e1b4b;',
    '--color-fuchsia-100: #701a75;',
    '[data-surface="app"]',
    '[data-surface="header"]',
    '[data-surface="sidebar"]',
    '[data-curio-card="true"]',
    '[data-curio-spec="true"]',
    '[data-curio-tag="true"]',
    '[data-inspect-cta="inspect"]',
    '[data-status-badge="corrupted"]',
    '[data-status-badge="repaired"]',
    '[data-status-badge="archive"]',
    '[data-active-tab="true"]',
    '[data-active-vault="true"]',
    '[data-graph-counter="true"]',
    '[data-toast="true"]',
    '[data-chat-bubble="user"]',
    '[data-chat-bubble="herta"]',
  ]) {
    assert.ok(css.includes(token), `src/index.css missing required Daylight token/rule: ${token}`);
  }

  // Ensure default dark & amber themes stay intact
  assert.ok(css.includes('html.theme-amber body'), 'Warm Amber Night theme must remain intact');
  assert.ok(css.includes('--color-void: #09090f;'), 'Default dark Herta Terminal theme must remain intact');
  assert.ok(css.includes('background-image: none;'), 'Daylight body must kill dark radial/grid overlay');
});

test('Key layout, card, and chat components expose semantic theme attributes and App syncs data-theme', () => {
  assert.ok(read('src/App.jsx').includes('root.dataset.theme = theme;'));
  assert.ok(read('src/App.jsx').includes('data-surface="app"'));
  assert.ok(read('src/components/layout/TopBar.jsx').includes('data-surface="header"'));
  assert.ok(read('src/components/layout/TopBar.jsx').includes('data-active-preset='));
  assert.ok(read('src/components/layout/MobileBottomNav.jsx').includes('data-surface="header"'));
  assert.ok(read('src/components/layout/LeftSidebar.jsx').includes('data-surface="sidebar"'));
  assert.ok(read('src/components/layout/LeftSidebar.jsx').includes('data-active-vault='));
  assert.ok(read('src/components/layout/LeftSidebar.jsx').includes('data-sidebar-card="true"'));
  assert.ok(read('src/components/layout/RightDock.jsx').includes('data-surface="sidebar"'));
  assert.ok(read('src/components/layout/CenterStage.jsx').includes('data-surface="header"'));
  assert.ok(read('src/components/layout/CenterStage.jsx').includes('data-active-tab='));
  assert.ok(read('src/components/vault/CurioCard.jsx').includes('data-curio-card="true"'));
  assert.ok(read('src/components/vault/CurioCard.jsx').includes('data-curio-spec="true"'));
  assert.ok(read('src/components/vault/CurioCard.jsx').includes('data-curio-tag="true"'));
  assert.ok(read('src/components/vault/CurioCard.jsx').includes('data-inspect-cta='));
  assert.ok(read('src/components/vault/CurioCard.jsx').includes('data-status-badge="corrupted"'));
  assert.ok(read('src/components/vault/CurioCard.jsx').includes('data-status-badge="repaired"'));
  assert.ok(read('src/components/common/ToastStack.jsx').includes('data-toast="true"'));
  assert.ok(read('src/components/herta/MessageBubble.jsx').includes('data-chat-bubble='));
});

test('KnowledgeGraphView, Analytics SVG charts, and sw.js support crisp Daylight rendering and fresh deploys', () => {
  const graph = read('src/components/graph/KnowledgeGraphView.jsx');
  assert.ok(graph.includes('settingsStore'), 'KnowledgeGraphView must subscribe to settingsStore');
  assert.ok(graph.includes("backgroundColor: '#f8fafc'"), 'Graph Daylight background must be #f8fafc');
  assert.ok(graph.includes('radial-gradient(#cbd5e1 1.2px, transparent 1.2px)'), 'Graph Daylight dot grid missing');
  assert.ok(graph.includes('rgba(255, 255, 255, 0.92)'), 'Graph Daylight white label pills missing');
  assert.ok(graph.includes("'#0f172a'"), 'Graph Daylight dark label ink missing');
  assert.ok(graph.includes("'#94a3b8'"), 'Graph Daylight link color missing');
  assert.ok(graph.includes("'#4f46e5'"), 'Graph Daylight highlight color missing');
  assert.ok(graph.includes('data-graph-counter="true"'), 'Graph counter semantic attribute missing');

  const analytics = read('src/components/analytics/AnalyticsView.jsx');
  assert.ok(analytics.includes('settingsStore'), 'AnalyticsView must subscribe to settingsStore');
  assert.ok(analytics.includes("isDaylight ? '#e2e8f0' : '#1e293b'"), 'Analytics zero bar must be light in Daylight');
  assert.ok(analytics.includes("isDaylight ? '#475569' : '#94a3b8'"), 'Analytics axis labels must darken in Daylight');

  const papers = read('src/components/analytics/PastPapersPanel.jsx');
  assert.ok(papers.includes('settingsStore'), 'PastPapersPanel must subscribe to settingsStore');
  assert.ok(papers.includes("isDaylight ? '#0f172a' : '#e2e8f0'"), 'PastPapers trend labels must darken in Daylight');

  const sw = read('public/sw.js');
  assert.ok(sw.includes('curio-terminal-shell-v4'), 'Service worker cache version must be bumped to v4');
  assert.ok(sw.includes("req.mode === 'navigate'"), 'Service worker must use network-first for HTML navigations');
});
