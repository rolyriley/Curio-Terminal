/**
 * Full Workspace Snapshot Export / Dry-Run Diff Preview / Safe Restore helpers.
 * Strictly EXCLUDES API keys, MQTT passwords, OAuth tokens, and raw base64 image blobs.
 */

import { normalizeGraphPrefs } from './graphConstellation.js';

export const FULL_SNAPSHOT_SCHEMA = 'curio-terminal-full-snapshot';
export const FULL_SNAPSHOT_VERSION = 3;

const SECRET_KEYS = new Set([
  'geminiApiKey',
  'openaiApiKey',
  'anthropicApiKey',
  'apiKey',
  'accessToken',
  'refreshToken',
  'idToken',
  'oauthToken',
  'password',
  'secret',
  'token',
]);

export function stripBase64Deep(value) {
  if (typeof value === 'string') {
    if (/^data:image\//i.test(value)) return '';
    if (value.length > 50000 && /^[A-Za-z0-9+/=\s]+$/.test(value)) return '';
    return value;
  }
  if (Array.isArray(value)) return value.map(stripBase64Deep);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEYS.has(k)) continue;
      out[k] = stripBase64Deep(v);
    }
    return out;
  }
  return value;
}

export function stripSecretsFromSettings(settings = {}) {
  const clean = stripBase64Deep(settings && typeof settings === 'object' ? settings : {});
  delete clean.geminiApiKey;
  delete clean.openaiApiKey;
  delete clean.anthropicApiKey;
  if (clean.mqtt && typeof clean.mqtt === 'object') {
    delete clean.mqtt.password;
  }
  return clean;
}

const COLLECTION_META = [
  ['curios', 'Curios'],
  ['sectors', 'Sectors'],
  ['queue', 'Curiosity Queue'],
  ['countdowns', 'Countdowns'],
  ['focusSessions', 'Focus Sessions'],
  ['conceptDiffs', 'Concept Diffs'],
  ['partsBin', 'Parts Bin'],
  ['dfmLogs', 'DFM Print Logs'],
  ['spatialPins', '3D Spatial Pins'],
  ['nozzlePresets', '0.6mm Nozzle Presets'],
  ['spools', 'Filament Spools'],
  ['trustedMacros', 'Trusted Macros'],
  ['pastPapers', 'Past Papers'],
  ['syllabus', 'Syllabus Checklist'],
  ['customFormulas', 'Custom Formulas'],
  ['slashMacros', 'Custom /slash Macros'],
  ['kanban', 'Kanban Cards'],
  ['reviewLogs', 'Review Logs'],
  ['scratchInbox', 'Scratch Inbox'],
];

export function buildFullWorkspaceSnapshot(state = {}) {
  return {
    schema: FULL_SNAPSHOT_SCHEMA,
    version: FULL_SNAPSHOT_VERSION,
    exportedAt: new Date().toISOString(),
    secretsExcluded: true,
    collections: {
      curios: stripBase64Deep(state.curios || []),
      sectors: stripBase64Deep(state.sectors || []),
      queue: stripBase64Deep(state.queue || []),
      countdowns: stripBase64Deep(state.countdowns || []),
      profile: stripBase64Deep(state.profile || null),
      focusSessions: stripBase64Deep(state.focusSessions || []),
      conceptDiffs: stripBase64Deep(state.conceptDiffs || []),
      partsBin: stripBase64Deep(state.partsBin || []),
      dfmLogs: stripBase64Deep(state.dfmLogs || []),
      spatialPins: stripBase64Deep(state.spatialPins || []),
      nozzlePresets: stripBase64Deep(state.nozzlePresets || []),
      spools: stripBase64Deep(state.spools || []),
      trustedMacros: stripBase64Deep(state.trustedMacros || []),
      pastPapers: stripBase64Deep(state.pastPapers || []),
      syllabus: stripBase64Deep(state.syllabus || []),
      gradeBoundaries: stripBase64Deep(state.gradeBoundaries || null),
      customFormulas: stripBase64Deep(state.customFormulas || []),
      slashMacros: stripBase64Deep(state.slashMacros || []),
      dailyObjectives: stripBase64Deep(state.dailyObjectives || null),
      kanban: stripBase64Deep(state.kanban || []),
      reviewLogs: stripBase64Deep(state.reviewLogs || []),
      scratchInbox: stripBase64Deep(state.scratchInbox || []),
      theme: state.theme || 'default',
      shortcutOverrides: stripBase64Deep(state.shortcutOverrides || {}),
      graphPrefs: state.graphPrefs ? stripBase64Deep(normalizeGraphPrefs(state.graphPrefs)) : null,
      settings: stripSecretsFromSettings(state.settings || {}),
    },
  };
}

export function analyzeSnapshotImport(snapshot, currentState = {}) {
  if (!snapshot || typeof snapshot !== 'object') {
    return { ok: false, error: 'Snapshot file is not a valid JSON object.', rows: [] };
  }
  if (snapshot.schema !== FULL_SNAPSHOT_SCHEMA || !snapshot.collections || typeof snapshot.collections !== 'object') {
    return { ok: false, error: 'Unrecognized snapshot schema (expected curio-terminal-full-snapshot).', rows: [] };
  }
  const cols = snapshot.collections;
  const rows = COLLECTION_META.map(([key, label]) => {
    const currentCount = Array.isArray(currentState[key]) ? currentState[key].length : 0;
    const incomingCount = Array.isArray(cols[key]) ? cols[key].length : 0;
    return {
      key,
      label,
      currentCount,
      incomingCount,
      delta: incomingCount - currentCount,
    };
  });
  return {
    ok: true,
    error: '',
    version: snapshot.version || FULL_SNAPSHOT_VERSION,
    exportedAt: snapshot.exportedAt || null,
    secretsExcluded: Boolean(snapshot.secretsExcluded),
    rows,
  };
}
