import mqtt from 'mqtt';

/**
 * Validates a broker URL for browser-based MQTT over WebSockets.
 * Explicitly flags mixed-content `ws://` URLs on HTTPS hosts (e.g. GitHub Pages).
 */
export function validateMqttUrl(
  url,
  pageProtocol = typeof window !== 'undefined' ? window.location?.protocol || 'https:' : 'https:',
) {
  const clean = String(url || '').trim();
  if (!clean) return { valid: false, mixedContent: false, level: 'none', warning: '' };

  if (/^ws:\/\//i.test(clean)) {
    if (pageProtocol === 'https:') {
      return {
        valid: false,
        mixedContent: true,
        level: 'error',
        warning:
          'Blocked by browser mixed-content security: insecure ws:// cannot connect from HTTPS (GitHub Pages). Switch to wss://<broker-host>:<port>/mqtt (e.g. HiveMQ Cloud or EMQX Cloud).',
      };
    }
    return {
      valid: true,
      mixedContent: true,
      level: 'warn',
      warning: 'Insecure ws:// works on local HTTP only; it will be blocked on HTTPS GitHub Pages. Prefer wss://.',
    };
  }

  if (/^wss:\/\//i.test(clean)) {
    return { valid: true, mixedContent: false, level: 'ok', warning: '' };
  }

  return {
    valid: false,
    mixedContent: false,
    level: 'error',
    warning: 'Browser MQTT requires a WebSocket URL starting with wss:// (e.g. wss://broker.hivemq.com:8884/mqtt).',
  };
}

export function parseTelemetryPayload(raw) {
  const text = String(raw ?? '');
  try {
    const parsed = JSON.parse(text);
    const isValidType =
      parsed !== null &&
      (typeof parsed === 'object' || typeof parsed === 'number' || typeof parsed === 'boolean');
    if (isValidType) return { isJson: true, parsed, raw: text };
  } catch {
    /* plain string payload */
  }
  return { isJson: false, parsed: null, raw: text };
}

let client = null;

export function disconnectMqtt() {
  if (!client) return;
  const old = client;
  client = null;
  try {
    old.removeAllListeners();
    old.end(true);
  } catch {
    /* ignore disconnect errors */
  }
}

export function connectMqtt(cfg, callbacks = {}) {
  disconnectMqtt();
  const check = validateMqttUrl(cfg?.url);
  if (!check.valid) {
    throw new Error(check.warning || 'Invalid MQTT WebSocket broker URL.');
  }

  const options = {
    clientId: cfg.clientId?.trim() || `curio_herta_${Math.random().toString(16).slice(2, 10)}`,
    clean: true,
    reconnectPeriod: 5000,
    connectTimeout: 10000,
    ...(cfg.username ? { username: cfg.username } : {}),
    ...(cfg.password ? { password: cfg.password } : {}),
  };

  const c = mqtt.connect(cfg.url.trim(), options);
  client = c;

  c.on('connect', () => {
    if (client !== c) return;
    callbacks.onStatus?.('connected', null);
    const topics = Array.isArray(cfg.topics) ? cfg.topics.filter(Boolean) : [];
    topics.forEach((t) => c.subscribe(t, (err) => {
      if (err) callbacks.onError?.(`Subscribe failed (${t}): ${err.message}`);
    }));
  });

  c.on('reconnect', () => { if (client === c) callbacks.onStatus?.('reconnecting', null); });
  c.on('offline', () => { if (client === c) callbacks.onStatus?.('disconnected', null); });
  c.on('close', () => { if (client === c) callbacks.onStatus?.('disconnected', null); });
  c.on('error', (err) => {
    if (client !== c) return;
    callbacks.onStatus?.('error', err?.message || 'MQTT connection error.');
  });
  c.on('message', (topic, payloadBuf) => {
    if (client !== c) return;
    callbacks.onMessage?.(topic, payloadBuf.toString());
  });

  return c;
}

export function subscribeTopic(topic) {
  return new Promise((resolve, reject) => {
    if (!client || !client.connected) return reject(new Error('Broker is not connected.'));
    client.subscribe(topic, (err) => (err ? reject(err) : resolve(true)));
  });
}

export function unsubscribeTopic(topic) {
  return new Promise((resolve, reject) => {
    if (!client || !client.connected) return resolve(true);
    client.unsubscribe(topic, (err) => (err ? reject(err) : resolve(true)));
  });
}

/**
 * Publishes a message to the connected broker.
 * MUST ONLY be invoked by `mqttActions.confirmPendingPublish()` after manual user confirmation.
 */
export function publishApprovedMessage(topic, payload, opts = { qos: 0, retain: false }) {
  return new Promise((resolve, reject) => {
    if (!client || !client.connected) return reject(new Error('MQTT broker is not connected.'));
    client.publish(String(topic), String(payload ?? ''), opts, (err) => (err ? reject(err) : resolve(true)));
  });
}

/**
 * Software emergency HALT publish — invoked solely by operator kill-switch actions
 * (`Shift+Esc`, red `HALT` button, or armed bare `Esc`). Never replaces a hardware DC E-stop.
 */
export function publishEmergencyHalt(topic = 'esp32/cmd/halt', payload = '{"action":"HALT","emergency":true,"source":"software_estop"}') {
  return new Promise((resolve) => {
    if (!client || !client.connected) return resolve(false);
    client.publish(String(topic), String(payload), { qos: 1, retain: false }, (err) => resolve(!err));
  });
}

/** Sends a lightweight read-only heartbeat ping for watchdog RTT latency measurement. */
export function publishHeartbeatPing(topic = 'esp32/ping', payload = JSON.stringify({ type: 'ping', ts: Date.now() })) {
  return new Promise((resolve) => {
    if (!client || !client.connected) return resolve(false);
    client.publish(String(topic), String(payload), { qos: 0, retain: false }, (err) => resolve(!err));
  });
}

/** Publishes throttled read-only Curio Deck LED state JSON (`curio/deck/state`). */
export function publishDeckState(payload, topic = 'curio/deck/state') {
  return new Promise((resolve) => {
    if (!client || !client.connected) return resolve(false);
    const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
    client.publish(String(topic), body, { qos: 0, retain: false }, (err) => resolve(!err));
  });
}
