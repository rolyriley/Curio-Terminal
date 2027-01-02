import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('src/index.css wraps .btn and mobile .btn min-height inside @layer components', () => {
  const css = read('src/index.css');

  // Ensure every top-level .btn { ... } declaration lives inside @layer components
  const layeredBtnMatch = css.match(/@layer\s+components\s*\{[\s\S]*?\.btn\s*\{[\s\S]*?display:\s*inline-flex;/);
  assert.ok(layeredBtnMatch, 'Expected .btn { display: inline-flex; } inside @layer components');

  // Confirm mobile min-height rule is also inside @layer components
  const layeredMobileBtnMatch = css.match(/@layer\s+components\s*\{\s*@media\s*\(max-width:\s*767px\)\s*\{\s*\.btn\s*\{\s*min-height:\s*44px;/);
  assert.ok(layeredMobileBtnMatch, 'Expected mobile .btn min-height inside @layer components');
});

test('TopBar enforces single-row mobile flex header and hides desktop pills below md', () => {
  const topBar = read('src/components/layout/TopBar.jsx');

  // Strict single-row header rules
  for (const token of ['w-full', 'max-w-[100vw]', 'box-border', 'overflow-hidden', 'pt-[env(safe-area-inset-top)]', 'flex items-center justify-between gap-2']) {
    assert.ok(topBar.includes(token), `TopBar <header> missing ${token}`);
  }

  // Mobile-only HALTED badge must NOT be absolute or fixed
  const haltedBadgeBlock = topBar.match(/mqttHalted \? \(\s*<button[\s\S]*?<\/button>/);
  assert.ok(haltedBadgeBlock, 'Expected mobile-only HALTED button block in TopBar');
  assert.ok(haltedBadgeBlock[0].includes('md:hidden'), 'Mobile HALTED badge must have md:hidden');
  assert.ok(haltedBadgeBlock[0].includes('shrink-0'), 'Mobile HALTED badge must have shrink-0');
  assert.ok(!/\b(absolute|fixed)\b/.test(haltedBadgeBlock[0]), 'Mobile HALTED badge must not use absolute/fixed positioning');

  // Desktop pills hidden below md/lg (no hidden sm:inline-flex left)
  assert.ok(!topBar.includes('hidden sm:inline-flex'), 'TopBar must not use hidden sm:inline-flex for desktop pills');
  assert.ok(!topBar.includes('hidden sm:inline'), 'TopBar must not use hidden sm:inline for sync label');

  // Verify key mobile controls and compact 40px sizing
  assert.ok(topBar.includes('aria-label="Toggle Menu"'), 'Missing hamburger Toggle Menu aria-label');
  assert.ok(topBar.includes('aria-label="Open Command Palette"'), 'Missing Command Palette aria-label');
  assert.ok(topBar.includes('aria-label="Sync status and account"'), 'Missing Sync status aria-label');
  assert.ok(topBar.includes('aria-label="Open Settings"'), 'Missing Settings aria-label');
  assert.ok(topBar.includes('🔍'), 'Missing mobile magnifying glass icon for Command Palette');
  assert.ok(topBar.includes('min-w-[40px] min-h-[40px]'), 'Missing 40px mobile touch target sizing');

  // Verify desktop secondary pills are hidden on < 768px
  assert.match(topBar, /TopBar HALT button[\s\S]{0,200}hidden md:inline-flex/);
  assert.match(topBar, /Local Lab Mode[\s\S]{0,200}hidden md:inline-flex/);
  assert.match(topBar, /Parts Bin[\s\S]{0,200}hidden lg:inline-flex/);
  assert.match(topBar, /Zero-Trace Sandbox[\s\S]{0,200}hidden md:inline-flex/);
  assert.match(topBar, /Exam Pace Timer[\s\S]{0,200}hidden md:inline-flex/);
});

test('Mobile More drawer and LeftSidebar expose collapsed desktop controls', () => {
  const moreNav = read('src/components/layout/MobileBottomNav.jsx');
  const sidebar = read('src/components/layout/LeftSidebar.jsx');
  const examStrip = read('src/components/layout/ExamPaceStrip.jsx');

  for (const label of ['Local Lab', 'Parts Bin', 'Sandbox', 'Settings', 'HALT', 'Reset HALT']) {
    assert.ok(moreNav.includes(label), `MobileBottomNav missing "${label}"`);
    assert.ok(sidebar.includes(label), `LeftSidebar missing "${label}"`);
  }

  assert.ok(examStrip.includes('bottom-20 md:bottom-3'), 'ExamPaceStrip should clear MobileBottomNav on mobile');
});
