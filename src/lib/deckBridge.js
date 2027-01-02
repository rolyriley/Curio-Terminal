/**
 * Pure Curio Deck <-> ESP32-S3 LED MQTT Bridge payload builder & throttled publisher.
 * Publishes read-only status JSON to `curio/deck/state` (no commands / no secrets).
 */

export const DECK_STATE_TOPIC = 'curio/deck/state';

export const ESP32_S3_LED_REFERENCE = `// ESP32-S3-Zero + WS2812B (GPIO21) subscriber for Curio Deck
// Topic: curio/deck/state
// Payload: {"mode":"pomodoro|exam|repair|idle|halt","timerPct":0-100,"dueCount":N,"corruptedCount":N,"focusMinToday":N,"mqttOk":true,"watchdogOk":true}
//
// Suggested Color Mapping:
//   halt        -> Fast pulsing RED   (255, 0, 32)
//   !watchdogOk -> Slow blinking AMBER (255, 140, 0)
//   pomodoro    -> Progress arc CYAN   (0, 210, 255)
//   exam        -> Progress arc GOLD   (255, 200, 0)
//   repair      -> Solid VIOLET        (140, 90, 255)
//   idle        -> Dim emerald breathe (0, 80, 40) if dueCount==0 else soft amber`;

export function buildDeckStatePayload({
  timerMode = 'idle',
  timerRunning = false,
  timerPct = 0,
  dueCount = 0,
  corruptedCount = 0,
  focusMinToday = 0,
  mqttOk = false,
  watchdogOk = true,
  halted = false,
  activeView = '',
} = {}) {
  let mode = 'idle';
  if (halted) mode = 'halt';
  else if (timerRunning && timerMode === 'exam') mode = 'exam';
  else if (timerRunning && timerMode === 'pomodoro') mode = 'pomodoro';
  else if (activeView === 'repair') mode = 'repair';

  return {
    mode,
    timerPct: Math.max(0, Math.min(100, Math.round(Number(timerPct) || 0))),
    dueCount: Math.max(0, Math.round(Number(dueCount) || 0)),
    corruptedCount: Math.max(0, Math.round(Number(corruptedCount) || 0)),
    focusMinToday: Math.max(0, Math.round(Number(focusMinToday) || 0)),
    mqttOk: Boolean(mqttOk),
    watchdogOk: Boolean(watchdogOk),
  };
}

export function createDeckPublisher(publishFn, { throttleMs = 2000 } = {}) {
  let lastSentAt = 0;
  let lastJson = '';
  let lastMode = '';

  return {
    send(payload, nowMs = Date.now()) {
      if (typeof publishFn !== 'function' || !payload) return false;
      const json = JSON.stringify(payload);
      if (json === lastJson) return false;
      const urgent = payload.mode === 'halt' || payload.mode !== lastMode;
      if (!urgent && nowMs - lastSentAt < throttleMs) return false;
      lastSentAt = nowMs;
      lastJson = json;
      lastMode = payload.mode;
      publishFn(DECK_STATE_TOPIC, json);
      return true;
    },
    reset() {
      lastSentAt = 0;
      lastJson = '';
      lastMode = '';
    },
  };
}
