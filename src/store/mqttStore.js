import { createStore } from './createStore.js';
import { settingsStore, updateSettings } from '../services/settings.js';
import {
  validateMqttUrl, parseTelemetryPayload, connectMqtt, disconnectMqtt,
  subscribeTopic, unsubscribeTopic, publishApprovedMessage,
} from '../services/mqttClient.js';
import { vaultActions } from './vaultStore.js';
import { hertaActions } from './hertaStore.js';
import { playSFX } from '../lib/audio.js';
import { uid } from '../lib/schema.js';
import { generateDemoTelemetryPayload, buildTelemetryCsv } from '../lib/telemetryTools.js';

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
  publishHistory: [],
  demoStreaming: false,
  isRecording: false,
  recordedCount: 0,
});

const set = (p) => mqttStore.setState(p);
const get = () => mqttStore.getState();

let demoTimer = null;
let demoTick = 0;
let recordedRows = [];

function clearDemoTimer() {
  if (demoTimer) {
    clearInterval(demoTimer);
    demoTimer = null;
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
    };
  });
}

function appendAudit(entry) {
  set((s) => ({ publishHistory: [{ ...entry, id: uid('aud'), ts: Date.now() }, ...s.publishHistory.slice(0, MAX_HISTORY - 1)] }));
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
    set({ status: 'disconnected', error: null });
    vaultActions.toast('MQTT broker disconnected.', 'info');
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
    set({ telemetryByTopic: {}, messageLog: [] });
  },

  /** Opens the mandatory Safety Gate modal — NEVER publishes directly. */
  proposePublish({ topic, payload, reason = '', source = 'herta' }) {
    const cleanTopic = String(topic || '').trim();
    const cleanPayload = typeof payload === 'string' ? payload : JSON.stringify(payload ?? '');
    if (!cleanTopic) return vaultActions.toast('Topic is required to propose a command.', 'warn');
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
  },

  /** ONLY caller of publishApprovedMessage — invoked solely by SafetyGateModal confirm button. */
  async confirmPendingPublish() {
    const pending = get().pendingPublish;
    if (!pending) return;
    if (get().status !== 'connected') {
      vaultActions.toast('Cannot transmit: MQTT broker is disconnected.', 'error');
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

  getTelemetrySummary() {
    const s = get();
    const topics = Object.values(s.telemetryByTopic).slice(0, 10);
    return {
      status: `${s.status}${s.demoStreaming ? ' (demo stream active)' : ''}`,
      url: s.activeUrl,
      topics: topics.map((t) => `  - ${t.topic}: ${t.raw.slice(0, 120)}`).join('\n'),
    };
  },
};

hertaActions.registerBridges({
  proposeMqttPublish: (proposal) => mqttActions.proposePublish(proposal),
  getMqttSummary: () => mqttActions.getTelemetrySummary(),
});
