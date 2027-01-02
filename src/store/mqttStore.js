import { createStore } from './createStore.js';
import { settingsStore, updateSettings } from '../services/settings.js';
import {
  validateMqttUrl, parseTelemetryPayload, connectMqtt, disconnectMqtt,
  subscribeTopic, unsubscribeTopic, publishApprovedMessage,
  publishEmergencyHalt, publishHeartbeatPing,
} from '../services/mqttClient.js';
import { vaultActions } from './vaultStore.js';
import { hertaActions } from './hertaStore.js';
import { playSFX } from '../lib/audio.js';
import { uid } from '../lib/schema.js';
import { generateDemoTelemetryPayload, buildTelemetryCsv } from '../lib/telemetryTools.js';
import {
  evaluateCommandSafety,
  EMERGENCY_HALT_TOPIC,
  EMERGENCY_HALT_PAYLOAD,
  getSafetyProfile,
} from '../lib/hardwareSafety.js';
import {
  createWatchdogState,
  recordWatchdogPingSent,
  recordWatchdogAck,
  checkWatchdogTimeout,
  rearmWatchdog as rearmWatchdogState,
} from '../lib/watchdog.js';
import {
  DEFAULT_PROTOCOL_CONTRACT,
  validatePayloadAgainstContract,
} from '../lib/protocolContract.js';
import { evaluateTrustedMacroExecution } from '../lib/trustedMacros.js';
import { macroStore } from './macroStore.js';

const MAX_LOG = 80;
const MAX_HISTORY = 40;
const MAX_SPARK = 24;
const MAX_RECORDED_ROWS = 20000;

export const mqttStore = createStore({
  status: 'disconnected',
  error: null,
  activeUrl: '',
  subscribedTopics: [],
  telemetryByTopic: {},
  messageLog: [],
  pendingPublish: null,
  pendingGraceMacro: null,
  publishHistory: [],
  demoStreaming: false,
  isRecording: false,
  recordedCount: 0,
  safetyProfile: 'sim_only',
  halted: false,
  haltReason: '',
  armed: false,
  watchdog: createWatchdogState(),
  protocolContract: DEFAULT_PROTOCOL_CONTRACT,
  contractValidationEnabled: false,
  lastValidationErrors: [],
});

const set = (p) => mqttStore.setState(p);
const get = () => mqttStore.getState();

let demoTimer = null;
let demoTick = 0;
let watchdogTimer = null;
let graceTimer = null;
let recordedRows = [];

function clearDemoTimer() {
  if (demoTimer) {
    clearInterval(demoTimer);
    demoTimer = null;
  }
}

function clearWatchdogTimer() {
  if (watchdogTimer) {
    clearInterval(watchdogTimer);
    watchdogTimer = null;
  }
}

function formatCsvFilename() {
  const iso = new Date().toISOString();
  const datePart = iso.slice(0, 10);
  const timePart = iso.slice(11, 19).replace(/:/g, '');
  return `curio-telemetry-${datePart}_${timePart}.csv`;
}

function handleIncoming(topic, raw) {
  const parsedInfo = parseTelemetryPayload(raw);
  const now = Date.now();
  const isPlainObj = parsedInfo.isJson && parsedInfo.parsed && typeof parsedInfo.parsed === 'object' && !Array.isArray(parsedInfo.parsed);
  const isHeartbeat = /\/(pong|heartbeat)$/i.test(String(topic || ''))
    || parsedInfo.parsed?.type === 'pong'
    || parsedInfo.parsed?.type === 'heartbeat';

  let validationErrors = null;
  if (get().contractValidationEnabled && isPlainObj && !isHeartbeat) {
    const check = validatePayloadAgainstContract(parsedInfo.parsed, get().protocolContract?.telemetryFields || []);
    validationErrors = check.errors;
  }

  let nextRecordedCount = get().recordedCount;
  if (get().isRecording) {
    if (recordedRows.length < MAX_RECORDED_ROWS) {
      recordedRows.push({
        ts: now,
        isoTime: new Date(now).toISOString(),
        topic,
        raw: parsedInfo.raw,
        parsed: isPlainObj ? parsedInfo.parsed : null,
      });
    }
    nextRecordedCount = recordedRows.length;
  }

  set((s) => {
    const prev = s.telemetryByTopic[topic];
    const numericHistory = { ...(prev?.numericHistory || {}) };
    if (isPlainObj) {
      Object.entries(parsedInfo.parsed).forEach(([k, v]) => {
        if (typeof v === 'number' && Number.isFinite(v)) {
          numericHistory[k] = [...(numericHistory[k] || []).slice(-(MAX_SPARK - 1)), v];
        }
      });
    } else if (parsedInfo.isJson && typeof parsedInfo.parsed === 'number' && Number.isFinite(parsedInfo.parsed)) {
      numericHistory.value = [...(numericHistory.value || []).slice(-(MAX_SPARK - 1)), parsedInfo.parsed];
    }

    const nextEntry = {
      topic,
      raw: parsedInfo.raw,
      isJson: parsedInfo.isJson,
      parsed: parsedInfo.parsed,
      updatedAt: now,
      count: (prev?.count || 0) + 1,
      numericHistory,
    };
    const logItem = { id: uid('mq'), topic, raw: parsedInfo.raw, ts: now };
    return {
      telemetryByTopic: { ...s.telemetryByTopic, [topic]: nextEntry },
      messageLog: [logItem, ...s.messageLog.slice(0, MAX_LOG - 1)],
      ...(s.isRecording ? { recordedCount: nextRecordedCount } : {}),
      ...(isHeartbeat ? { watchdog: recordWatchdogAck(s.watchdog, now, parsedInfo.parsed?.rtt_ms ?? null) } : {}),
      ...(validationErrors !== null ? { lastValidationErrors: validationErrors } : {}),
    };
  });
}

function appendAudit(entry) {
  set((s) => ({ publishHistory: [{ ...entry, id: uid('aud'), ts: Date.now() }, ...s.publishHistory.slice(0, MAX_HISTORY - 1)] }));
}

function runWatchdogTick() {
  const cur = get();
  if (!cur.watchdog.enabled) {
    clearWatchdogTimer();
    return;
  }
  const now = Date.now();
  const checked = checkWatchdogTimeout(cur.watchdog, now);
  let nextWd = checked.state;

  if (cur.status === 'connected') {
    publishHeartbeatPing('esp32/ping', JSON.stringify({ type: 'ping', ts: now }));
    nextWd = recordWatchdogPingSent(nextWd, now);
  }

  set({
    watchdog: nextWd,
    ...(checked.trippedNow ? { armed: false } : {}),
  });

  if (checked.trippedNow) {
    appendAudit({
      topic: 'system/watchdog',
      payload: JSON.stringify({ missedCount: nextWd.missedCount, intervalMs: nextWd.intervalMs }),
      reason: '2 consecutive heartbeat timeouts — dead-man lock engaged.',
      source: 'system',
      outcome: 'WATCHDOG_TRIP',
    });
    playSFX('alert');
    vaultActions.toast('Watchdog tripped: LOCKED after 2 missed heartbeats. Manual re-arm required.', 'error');
  }
}

function restartWatchdogTimer() {
  clearWatchdogTimer();
  const wd = get().watchdog;
  if (!wd.enabled) return;
  const interval = Math.max(500, Number(wd.intervalMs) || 2000);
  watchdogTimer = setInterval(runWatchdogTick, interval);
}

export const mqttActions = {
  connect() {
    mqttActions.stopDemoStream({ silent: true });
    const cfg = settingsStore.getState().mqtt;
    const check = validateMqttUrl(cfg.url);
    if (!check.valid) {
      set({ status: 'error', error: check.warning || 'Configure a valid wss:// MQTT broker URL in Settings.' });
      vaultActions.toast(check.warning || 'Invalid MQTT URL.', 'error');
      return false;
    }
    set({ status: 'connecting', error: null, activeUrl: cfg.url, subscribedTopics: [...cfg.topics] });
    try {
      connectMqtt(cfg, {
        onStatus: (status, error) => set({ status, error }),
        onError: (msg) => vaultActions.toast(msg, 'warn'),
        onMessage: handleIncoming,
      });
      return true;
    } catch (err) {
      set({ status: 'error', error: err?.message || 'Failed to initiate MQTT connection.' });
      return false;
    }
  },

  maybeAutoConnect() {
    const cfg = settingsStore.getState().mqtt;
    if (!cfg.autoConnect || !cfg.url) return;
    const check = validateMqttUrl(cfg.url);
    if (check.valid && !check.mixedContent) mqttActions.connect();
  },

  disconnect() {
    disconnectMqtt();
    set({ status: 'disconnected', error: null, armed: false });
    vaultActions.toast('MQTT broker disconnected.', 'info');
  },

  setSafetyProfile(profileId) {
    const profile = getSafetyProfile(profileId);
    set((s) => ({
      safetyProfile: profile.id,
      armed: profile.allowLiveMotion ? s.armed : false,
    }));
    vaultActions.toast(`Safety profile switched to ${profile.label}.`, 'info');
  },

  setArmed(val) {
    const next = Boolean(val);
    if (!next) {
      set({ armed: false });
      return true;
    }
    const cur = get();
    const profile = getSafetyProfile(cur.safetyProfile);
    if (!profile.allowLiveMotion) {
      vaultActions.toast(`Cannot arm in "${profile.label}" profile — switch to Bench or Full Rig first.`, 'warn');
      return false;
    }
    if (cur.halted) {
      vaultActions.toast('Cannot arm while HALT latch is active — reset latch after physical inspection.', 'error');
      return false;
    }
    if (cur.watchdog.locked) {
      vaultActions.toast('Cannot arm while watchdog is LOCKED — wait for heartbeat recovery & manually re-arm.', 'error');
      return false;
    }
    set({ armed: true });
    vaultActions.toast(`Motion controls ARMED (${profile.label}). Esc triggers software HALT.`, 'warn');
    return true;
  },

  triggerEmergencyHalt(reason = 'Operator HALT') {
    if (graceTimer) {
      clearTimeout(graceTimer);
      graceTimer = null;
    }
    const wasConnected = get().status === 'connected';
    set({
      pendingPublish: null,
      pendingGraceMacro: null,
      halted: true,
      haltReason: String(reason || 'Operator HALT'),
      armed: false,
    });
    if (wasConnected) {
      publishEmergencyHalt(EMERGENCY_HALT_TOPIC, EMERGENCY_HALT_PAYLOAD);
    }
    appendAudit({
      topic: EMERGENCY_HALT_TOPIC,
      payload: EMERGENCY_HALT_PAYLOAD,
      reason: `${reason}${wasConnected ? ' (published to broker)' : ' (broker offline — latched locally)'}`,
      source: 'estop',
      outcome: 'EMERGENCY_HALT',
    });
    playSFX('alert');
    vaultActions.toast(`EMERGENCY HALT latched (${reason}). Secondary software layer — use hardware DC E-stop for safety.`, 'error');
  },

  resetHaltLatch() {
    set({ halted: false, haltReason: '' });
    vaultActions.toast('Software HALT latch cleared. Confirm physical workspace before re-arming.', 'info');
  },

  startWatchdog() {
    const now = Date.now();
    const connected = get().status === 'connected';
    set((s) => {
      let wd = { ...s.watchdog, enabled: true };
      if (connected) wd = recordWatchdogPingSent(wd, now);
      return { watchdog: wd };
    });
    if (connected) {
      publishHeartbeatPing('esp32/ping', JSON.stringify({ type: 'ping', ts: now }));
    }
    restartWatchdogTimer();
    vaultActions.toast(`Heartbeat watchdog enabled (${get().watchdog.intervalMs} ms).`, 'info');
  },

  stopWatchdog() {
    clearWatchdogTimer();
    set((s) => ({ watchdog: { ...s.watchdog, enabled: false, pendingPingTs: null } }));
    vaultActions.toast('Heartbeat watchdog disabled.', 'info');
  },

  setWatchdogInterval(ms) {
    const clamped = Math.max(500, Math.min(30000, Math.floor(Number(ms) || 2000)));
    set((s) => ({ watchdog: { ...s.watchdog, intervalMs: clamped } }));
    if (get().watchdog.enabled) restartWatchdogTimer();
  },

  rearmWatchdog() {
    const res = rearmWatchdogState(get().watchdog);
    set({ watchdog: res.state });
    vaultActions.toast(res.reason, res.ok ? 'success' : 'error');
    return res.ok;
  },

  simulateHeartbeatAck(rttMs = 18) {
    const now = Date.now();
    set((s) => ({ watchdog: recordWatchdogAck(s.watchdog, now, rttMs) }));
    vaultActions.toast(`Heartbeat ACK recorded (${Math.round(Number(rttMs) || 0)} ms).`, 'info');
  },

  setProtocolContract(contract) {
    if (!contract || typeof contract !== 'object') return;
    set({ protocolContract: contract });
  },

  setContractValidationEnabled(enabled) {
    const on = Boolean(enabled);
    set({ contractValidationEnabled: on, ...(on ? {} : { lastValidationErrors: [] }) });
  },

  startDemoStream() {
    const st = get().status;
    if (st === 'connected' || st === 'connecting' || st === 'reconnecting') {
      vaultActions.toast('Disconnect the live MQTT broker before starting Demo Stream.', 'warn');
      return false;
    }
    clearDemoTimer();
    demoTick = 0;
    // NEVER alter mqttStore.status — real Safety Gate stays offline when no broker is connected.
    set({ demoStreaming: true });
    const emit = () => {
      const sample = generateDemoTelemetryPayload(demoTick);
      demoTick += 1;
      handleIncoming(sample.topic, JSON.stringify(sample.payload));
    };
    emit();
    demoTimer = setInterval(emit, 500);
    vaultActions.toast('Demo Stream started (2 Hz simulated ESP32 6-DOF arm).', 'info');
    return true;
  },

  stopDemoStream({ silent = false } = {}) {
    const wasRunning = Boolean(demoTimer || get().demoStreaming);
    clearDemoTimer();
    if (get().demoStreaming) set({ demoStreaming: false });
    if (wasRunning && !silent) vaultActions.toast('Demo Stream stopped.', 'info');
  },

  toggleDemoStream() {
    if (get().demoStreaming) mqttActions.stopDemoStream();
    else mqttActions.startDemoStream();
  },

  startRecording() {
    recordedRows = [];
    set({ isRecording: true, recordedCount: 0 });
    vaultActions.toast('Recording incoming telemetry for CSV export.', 'info');
  },

  stopAndExportCsv() {
    const rows = recordedRows;
    recordedRows = [];
    set({ isRecording: false, recordedCount: 0 });
    if (rows.length === 0) {
      vaultActions.toast('No telemetry payloads recorded yet.', 'warn');
      return 0;
    }
    const csv = buildTelemetryCsv(rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = formatCsvFilename();
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    vaultActions.toast(`Exported ${rows.length} telemetry row${rows.length === 1 ? '' : 's'} to CSV.`, 'success');
    return rows.length;
  },

  async addTopic(topic) {
    const clean = String(topic || '').trim();
    if (!clean) return;
    const cur = settingsStore.getState().mqtt.topics;
    if (!cur.includes(clean)) updateSettings({ mqtt: { topics: [...cur, clean] } });
    if (!get().subscribedTopics.includes(clean)) {
      set((s) => ({ subscribedTopics: [...s.subscribedTopics, clean] }));
    }
    if (get().status === 'connected') {
      try {
        await subscribeTopic(clean);
        vaultActions.toast(`Subscribed to ${clean}`, 'success');
      } catch (err) {
        vaultActions.toast(`Subscribe failed: ${err.message}`, 'error');
      }
    }
  },

  async removeTopic(topic) {
    const cur = settingsStore.getState().mqtt.topics.filter((t) => t !== topic);
    updateSettings({ mqtt: { topics: cur } });
    set((s) => ({ subscribedTopics: s.subscribedTopics.filter((t) => t !== topic) }));
    await unsubscribeTopic(topic);
  },

  clearTelemetry() {
    set({ telemetryByTopic: {}, messageLog: [], lastValidationErrors: [] });
  },

  /** Opens the mandatory Safety Gate modal — NEVER publishes directly. */
  proposePublish({ topic, payload, reason = '', source = 'herta' }) {
    const cleanTopic = String(topic || '').trim();
    const cleanPayload = typeof payload === 'string' ? payload : JSON.stringify(payload ?? '');
    if (!cleanTopic) {
      vaultActions.toast('Topic is required to propose a command.', 'warn');
      return false;
    }
    const cur = get();
    const safety = evaluateCommandSafety({
      topic: cleanTopic,
      payload: cleanPayload,
      profileId: cur.safetyProfile,
      watchdogTripped: cur.watchdog.locked,
      halted: cur.halted,
    });
    if (!safety.allowed) {
      appendAudit({
        topic: cleanTopic,
        payload: cleanPayload,
        reason: safety.reason,
        source: source === 'manual' ? 'manual' : 'herta',
        outcome: 'BLOCKED',
      });
      playSFX('alert');
      vaultActions.toast(safety.reason, 'error');
      return false;
    }
    set({
      pendingPublish: {
        id: uid('gate'),
        topic: cleanTopic,
        payload: cleanPayload,
        reason: String(reason || 'No reason provided.').trim(),
        source: source === 'manual' ? 'manual' : 'herta',
        createdAt: Date.now(),
      },
    });
    playSFX('alert');
    return true;
  },

  /** ONLY caller of publishApprovedMessage — invoked solely by SafetyGateModal confirm button. */
  async confirmPendingPublish() {
    const pending = get().pendingPublish;
    if (!pending) return;
    if (get().status !== 'connected') {
      vaultActions.toast('Cannot transmit: MQTT broker is disconnected.', 'error');
      return;
    }
    const cur = get();
    const safety = evaluateCommandSafety({
      topic: pending.topic,
      payload: pending.payload,
      profileId: cur.safetyProfile,
      watchdogTripped: cur.watchdog.locked,
      halted: cur.halted,
    });
    if (!safety.allowed) {
      appendAudit({ ...pending, outcome: 'BLOCKED', reason: safety.reason });
      set({ pendingPublish: null });
      playSFX('alert');
      vaultActions.toast(safety.reason, 'error');
      return;
    }
    try {
      await publishApprovedMessage(pending.topic, pending.payload);
      appendAudit({ ...pending, outcome: 'CONFIRMED' });
      set({ pendingPublish: null });
      playSFX('click');
      vaultActions.toast(`Transmitted to ${pending.topic}`, 'success');
    } catch (err) {
      appendAudit({ ...pending, outcome: 'FAILED', error: err?.message });
      set({ pendingPublish: null });
      vaultActions.toast(`Publish failed: ${err?.message}`, 'error');
    }
  },

  abortPendingPublish() {
    const pending = get().pendingPublish;
    if (!pending) return;
    appendAudit({ ...pending, outcome: 'ABORTED' });
    set({ pendingPublish: null });
    vaultActions.toast(`Aborted command to ${pending.topic}`, 'info');
  },

  cancelPendingGraceMacro() {
    const pending = get().pendingGraceMacro;
    if (graceTimer) {
      clearTimeout(graceTimer);
      graceTimer = null;
    }
    if (!pending) return false;
    set({ pendingGraceMacro: null });
    appendAudit({
      topic: pending.topic,
      payload: pending.payload,
      reason: `Trusted macro ${pending.macroId} canceled during 1.2s grace window.`,
      source: 'trusted_macro',
      outcome: 'ABORTED',
    });
    vaultActions.toast(`Canceled macro ${pending.macroId}.`, 'info');
    return true;
  },

  executeTrustedMacro(macroId) {
    const cur = get();
    const allowlist = macroStore.getState().macros;
    const verdict = evaluateTrustedMacroExecution({
      macroId,
      allowlist,
      safetyProfileId: cur.safetyProfile,
      watchdogState: cur.watchdog,
      halted: cur.halted,
    });

    if (verdict.fallbackToGate) {
      mqttActions.proposePublish({
        topic: 'esp32/cmd/macro',
        payload: JSON.stringify({ action: 'macro', macroId: String(macroId || '').trim() }),
        reason: verdict.reason,
        source: 'herta',
      });
      return {
        ok: true,
        status: 'PENDING_USER_CONFIRMATION',
        message: verdict.reason,
      };
    }

    if (verdict.blocked) {
      appendAudit({
        topic: verdict.topic || 'esp32/cmd/macro',
        payload: verdict.payload || JSON.stringify({ macroId }),
        reason: verdict.reason,
        source: 'trusted_macro',
        outcome: 'BLOCKED',
      });
      playSFX('alert');
      vaultActions.toast(verdict.reason, 'error');
      return { ok: false, status: 'BLOCKED', error: verdict.reason };
    }

    if (graceTimer) clearTimeout(graceTimer);
    const pending = {
      id: uid('mac'),
      macroId: verdict.macro.id,
      label: verdict.macro.label,
      rig: verdict.macro.rig,
      topic: verdict.topic,
      payload: verdict.payload,
      expiresAt: Date.now() + verdict.graceMs,
      graceMs: verdict.graceMs,
    };
    set({ pendingGraceMacro: pending });

    graceTimer = setTimeout(async () => {
      graceTimer = null;
      const latest = get();
      if (!latest.pendingGraceMacro || latest.pendingGraceMacro.id !== pending.id) return;
      if (latest.halted || latest.watchdog.locked || (latest.safetyProfile !== 'bench' && latest.safetyProfile !== 'full_rig')) {
        set({ pendingGraceMacro: null });
        appendAudit({
          topic: pending.topic,
          payload: pending.payload,
          reason: 'Safety state changed during grace window — macro aborted.',
          source: 'trusted_macro',
          outcome: 'BLOCKED',
        });
        vaultActions.toast(`Macro ${pending.macroId} blocked: safety state changed.`, 'error');
        return;
      }
      if (latest.status !== 'connected') {
        set({ pendingGraceMacro: null });
        appendAudit({
          topic: pending.topic,
          payload: pending.payload,
          reason: 'Broker offline after grace window.',
          source: 'trusted_macro',
          outcome: 'FAILED',
        });
        vaultActions.toast(`Macro ${pending.macroId} skipped: MQTT broker disconnected.`, 'warn');
        return;
      }
      try {
        await publishApprovedMessage(pending.topic, pending.payload);
        set({ pendingGraceMacro: null });
        appendAudit({
          topic: pending.topic,
          payload: pending.payload,
          reason: `Trusted macro ${pending.macroId} (${pending.rig}) executed after 1.2s grace.`,
          source: 'trusted_macro',
          outcome: 'TRUSTED_MACRO_EXECUTED',
        });
        playSFX('click');
        vaultActions.toast(`Executed ${pending.macroId} → ${pending.topic}`, 'success');
      } catch (err) {
        set({ pendingGraceMacro: null });
        appendAudit({
          topic: pending.topic,
          payload: pending.payload,
          reason: err?.message || 'Publish failed',
          source: 'trusted_macro',
          outcome: 'FAILED',
        });
        vaultActions.toast(`Macro ${pending.macroId} failed: ${err?.message}`, 'error');
      }
    }, verdict.graceMs);

    return {
      ok: true,
      status: 'GRACE_PERIOD_STARTED',
      macroId: verdict.macro.id,
      graceMs: verdict.graceMs,
      message: `Running ${verdict.macro.id} in 1.2s (cancelable via toast or Shift+Esc).`,
    };
  },

  getTelemetrySummary() {
    const s = get();
    const topics = Object.values(s.telemetryByTopic).slice(0, 10);
    return {
      status: `${s.status}${s.demoStreaming ? ' (demo stream active)' : ''} [profile=${s.safetyProfile}${s.halted ? ', HALTED' : ''}${s.watchdog.locked ? ', WATCHDOG_LOCKED' : ''}]`,
      url: s.activeUrl,
      topics: topics.map((t) => `  - ${t.topic}: ${t.raw.slice(0, 120)}`).join('\n'),
    };
  },
};

hertaActions.registerBridges({
  proposeMqttPublish: (proposal) => mqttActions.proposePublish(proposal),
  runTrustedMacro: (macroId) => mqttActions.executeTrustedMacro(macroId),
  getMqttSummary: () => mqttActions.getTelemetrySummary(),
});
