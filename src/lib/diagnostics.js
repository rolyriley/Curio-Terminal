/**
 * Pure DOM-tolerant automated Self-Diagnostic & Health Check engine.
 * NEVER prints or exposes API keys, OAuth access tokens, or MQTT passwords.
 */
import { HERTA_INTERACTION_TOOLS } from '../services/herta/tools.js';
import {
  toGeminiFunctionDeclarations,
  toOpenAiTools,
  toAnthropicTools,
} from '../services/llmAdapter.js';

function sortedToolNames(arr) {
  return [...new Set((arr || []).filter(Boolean))].sort();
}

export function checkToolSchemaParity() {
  const base = sortedToolNames(HERTA_INTERACTION_TOOLS.map((t) => t.name));
  const gemDecls = toGeminiFunctionDeclarations(HERTA_INTERACTION_TOOLS)?.[0]?.functionDeclarations || [];
  const gem = sortedToolNames(gemDecls.map((t) => t.name));
  const oai = sortedToolNames(toOpenAiTools(HERTA_INTERACTION_TOOLS).map((t) => t.function?.name));
  const ant = sortedToolNames(toAnthropicTools(HERTA_INTERACTION_TOOLS).map((t) => t.name));

  const sig = (a) => a.join(',');
  const match = sig(base) === sig(gem) && sig(base) === sig(oai) && sig(base) === sig(ant);
  return {
    match,
    count: base.length,
    detail: match
      ? `All 3 adapters match (${base.length} tools)`
      : `Mismatch: base=${base.length}, gemini=${gem.length}, openai=${oai.length}, anthropic=${ant.length}`,
  };
}

export function runSystemDiagnostics(ctx = {}) {
  const checks = [];
  const add = (id, label, status, detail) => checks.push({ id, label, status, detail });

  // 1. Firestore / CloudSync connectivity
  const syncKey = ctx.syncStatus?.key || (ctx.cloudReady ? 'synced' : 'local');
  const syncLabel = ctx.syncStatus?.label || syncKey;
  if (syncKey === 'synced' || ctx.cloudReady) {
    add('firestore', 'Firestore Cloud Sync', 'pass', `Connected (${syncLabel})`);
  } else if (syncKey === 'error' || syncKey === 'offline') {
    add('firestore', 'Firestore Cloud Sync', 'fail', `Unavailable (${syncLabel})`);
  } else {
    add('firestore', 'Firestore Cloud Sync', 'warn', `Running in local/guest mode (${syncLabel})`);
  }

  // 2. IndexedDB offline queue
  const pendingCount = Number(ctx.offlinePendingCount) || 0;
  add(
    'offlineQueue',
    'Offline Mutation Queue',
    pendingCount === 0 ? 'pass' : 'warn',
    pendingCount === 0 ? 'Queue clean (0 pending writes)' : `${pendingCount} queued write${pendingCount === 1 ? '' : 's'} awaiting sync`,
  );

  // 3. API keys configured — boolean/label check only (ZERO key leakage!)
  const s = ctx.settings || {};
  const configured = [];
  if (typeof s.geminiApiKey === 'string' && s.geminiApiKey.trim().length > 0) configured.push('Gemini');
  if (typeof s.openaiApiKey === 'string' && s.openaiApiKey.trim().length > 0) configured.push('OpenAI/Compat');
  if (typeof s.anthropicApiKey === 'string' && s.anthropicApiKey.trim().length > 0) configured.push('Anthropic');
  add(
    'apiKeys',
    'LLM Provider Keys (localStorage)',
    configured.length > 0 ? 'pass' : 'warn',
    configured.length > 0 ? `Configured: ${configured.join(', ')} (values hidden)` : 'No API keys configured yet',
  );

  // 4. Google Calendar OAuth token TTL (sessionStorage only, never prints token)
  const gcal = ctx.calendarStatus || {};
  if (gcal.connected && !gcal.expired) {
    add('calendar', 'Google Calendar OAuth TTL', 'pass', `Active (${gcal.minutesRemaining ?? '?'}m remaining${gcal.readOnly ? ', read-only' : ''})`);
  } else {
    add('calendar', 'Google Calendar OAuth TTL', 'warn', gcal.expired ? 'Token expired — reconnect in Calendar tab' : 'Not connected');
  }

  // 5. Tool-schema parity across Gemini / OpenAI / Anthropic
  const parity = checkToolSchemaParity();
  add('toolParity', '3-Adapter LLM Tool Parity', parity.match ? 'pass' : 'fail', parity.detail);

  // 6. WebGL / 3D Hologram Lab availability
  const webglOk = typeof ctx.webglAvailable === 'boolean'
    ? ctx.webglAvailable
    : (() => {
      try {
        if (typeof document === 'undefined') return false;
        const c = document.createElement('canvas');
        return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
      } catch {
        return false;
      }
    })();
  add('webgl', 'WebGL / 3D Viewport', webglOk ? 'pass' : 'warn', webglOk ? 'WebGL context available' : 'WebGL unavailable in this environment');

  // 7. Web Serial API availability
  const serialOk = typeof ctx.webSerialAvailable === 'boolean'
    ? ctx.webSerialAvailable
    : (typeof navigator !== 'undefined' && Boolean(navigator.serial));
  add('webSerial', 'Web Serial API', serialOk ? 'pass' : 'warn', serialOk ? 'navigator.serial supported' : 'Not supported (use Chrome/Edge desktop or Simulate Stream)');

  // 8. PWA Service Worker registration
  const pwaOk = typeof ctx.pwaReady === 'boolean'
    ? ctx.pwaReady
    : (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && Boolean(navigator.serviceWorker?.controller));
  add('pwa', 'PWA Service Worker', pwaOk ? 'pass' : 'warn', pwaOk ? 'Static shell SW active' : 'SW supported/registering (reload after install)');

  // 9. MQTT Safety Gate & Watchdog
  const mqtt = ctx.mqttState || {};
  const halted = Boolean(mqtt.halted);
  const wdLocked = Boolean(mqtt.watchdog?.locked);
  add(
    'mqttSafety',
    'MQTT Safety Gate & Watchdog',
    halted || wdLocked ? 'warn' : 'pass',
    halted
      ? `HALT latch active (${mqtt.haltReason || 'manual'})`
      : wdLocked
        ? 'Watchdog locked (awaiting heartbeat)'
        : `Gate armed-ready • Profile: ${mqtt.safetyProfile || 'sim_only'}`,
  );

  const summary = {
    pass: checks.filter((c) => c.status === 'pass').length,
    warn: checks.filter((c) => c.status === 'warn').length,
    fail: checks.filter((c) => c.status === 'fail').length,
  };
  return { summary, checks, ranAt: Date.now() };
}
