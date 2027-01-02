/**
 * Default keyboard shortcut registry & remapper helpers.
 * `Shift+Esc` (global hardware kill switch) is locked and cannot be remapped.
 */

export const DEFAULT_SHORTCUTS = Object.freeze([
  { id: 'commandPalette', label: 'Command Palette', combo: 'Ctrl+K', locked: false },
  { id: 'scratchInbox', label: 'Scratch Inbox', combo: 'Alt+N', locked: false },
  { id: 'formulas', label: 'Formula Drawer & Periodic Table', combo: 'Alt+F', locked: false },
  { id: 'calculator', label: 'Scientific Calculator & Logic Gates', combo: 'Alt+C', locked: false },
  { id: 'ptt', label: 'Push-to-Talk Voice Toggle', combo: 'Alt+Space', locked: false },
  { id: 'shortcutHelp', label: 'Shortcut Cheat Sheet', combo: '?', locked: false },
  { id: 'killSwitch', label: 'EMERGENCY HALT Kill Switch', combo: 'Shift+Escape', locked: true },
]);

export function formatKeyEventCombo(e) {
  if (!e) return '';
  const parts = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey && e.key !== '?') parts.push('Shift');
  let key = e.code === 'Space' ? 'Space' : String(e.key || '');
  if (key.length === 1) key = key.toUpperCase();
  if (key === 'CONTROL' || key === 'ALT' || key === 'SHIFT' || key === 'META') return '';
  parts.push(key);
  return parts.join('+');
}

export function eventMatchesCombo(e, combo) {
  if (!e || !combo) return false;
  const target = String(combo).trim();
  if (target === '?') {
    return e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey;
  }
  const actual = formatKeyEventCombo(e);
  return actual.toLowerCase() === target.toLowerCase();
}

export function resolveShortcuts(overrides = {}) {
  return DEFAULT_SHORTCUTS.map((def) => {
    if (def.locked) return { ...def };
    const ov = overrides && typeof overrides[def.id] === 'string' ? overrides[def.id].trim() : '';
    return { ...def, combo: ov || def.combo };
  });
}

export function applyShortcutOverride(overrides = {}, id, newCombo) {
  const def = DEFAULT_SHORTCUTS.find((s) => s.id === id);
  if (!def || def.locked) return { ...(overrides || {}) };
  const clean = String(newCombo || '').trim();
  const next = { ...(overrides || {}) };
  if (!clean || clean === def.combo) delete next[id];
  else next[id] = clean;
  return next;
}
