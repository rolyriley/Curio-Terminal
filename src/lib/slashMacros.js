/**
 * Built-in & custom `/slash` prompt macros for Herta Chat input.
 * Pure module (zero DOM/Firebase imports).
 */
export const SLASH_MACROS_STORAGE_KEY = 'curio.slashMacros.v1';

export const BUILTIN_SLASH_MACROS = Object.freeze([
  {
    id: 'builtin_audit',
    command: '/audit',
    label: 'Strict Examiner Audit',
    prompt: 'Grade the attached past-paper question + working like a strict Cambridge IGCSE examiner. Give exact marks, classify dropped marks (Careless / Forgotten / Unlearned), and propose draft Curios.',
    builtin: true,
  },
  {
    id: 'builtin_ms',
    command: '/ms',
    label: 'Mark-Scheme Keywords',
    prompt: 'Distill this topic into strict Cambridge IGCSE mark-scheme bullet keywords, acceptable phrasing, and common "reject" phrases: ',
    builtin: true,
  },
  {
    id: 'builtin_dfm',
    command: '/dfm',
    label: '0.6 mm DFM Critique',
    prompt: 'Critique this part/mechanism for 0.6 mm nozzle FDM printing (PETG / PETG-CF): overhangs, wall thickness multiples, clearance fits, anisotropy, and fastener access.',
    builtin: true,
  },
  {
    id: 'builtin_feynman',
    command: '/feynman',
    label: 'First-Principles Feynman',
    prompt: 'Strip away jargon and explain the underlying physics/math mechanism from first principles, then quiz me with one sharp diagnostic question about: ',
    builtin: true,
  },
  {
    id: 'builtin_calc',
    command: '/calc',
    label: 'Worked Calculation + Units',
    prompt: 'Solve step-by-step showing equation, substitution, SI unit tracking, and final answer to appropriate significant figures: ',
    builtin: true,
  },
]);

export function normalizeSlashMacro(raw) {
  const m = raw && typeof raw === 'object' ? raw : {};
  let cmd = String(m.command || '').trim().toLowerCase().replace(/\s+/g, '-');
  if (!cmd) return null;
  if (!cmd.startsWith('/')) cmd = `/${cmd}`;
  const prompt = String(m.prompt || '').trim();
  if (!prompt) return null;
  return {
    id: String(m.id || `mac_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`),
    command: cmd.slice(0, 24),
    label: String(m.label || cmd).trim().slice(0, 48) || cmd,
    prompt: prompt.slice(0, 1000),
    builtin: Boolean(m.builtin),
  };
}

export function toFirestoreSlashMacro(m) {
  const n = normalizeSlashMacro(m);
  if (!n) return {};
  return {
    command: n.command,
    label: n.label,
    prompt: n.prompt,
  };
}

export function filterSlashMacros(macros = [], draft = '') {
  const raw = String(draft || '');
  if (!raw.startsWith('/')) return [];
  const token = raw.split(/\s+/)[0].toLowerCase();
  if (raw.includes(' ')) return [];
  const q = token.slice(1);
  return (Array.isArray(macros) ? macros : []).filter((m) => (
    !q
    || m.command.toLowerCase().includes(q)
    || m.label.toLowerCase().includes(q)
  ));
}

export function sliceMessagesForFork(messages = [], targetMessageId) {
  const real = (Array.isArray(messages) ? messages : []).filter((m) => m && !m.synthetic);
  const idx = real.findIndex((m) => m.id === targetMessageId);
  if (idx < 0) return [];
  return real.slice(0, idx + 1);
}
