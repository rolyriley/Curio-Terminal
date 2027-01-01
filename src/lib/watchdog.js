/**
 * ESP32 Heartbeat Watchdog & Dead-Man's Lock (pure state machine, zero DOM/MQTT imports).
 * Trips LOCKED after 2 consecutive missed heartbeat intervals until heartbeat recovers
 * AND the operator manually re-arms.
 */

export const DEFAULT_WATCHDOG_INTERVAL_MS = 2000;
export const WATCHDOG_MAX_MISSED = 2;
export const WATCHDOG_MAX_RTT_SAMPLES = 30;

export function createWatchdogState(intervalMs = DEFAULT_WATCHDOG_INTERVAL_MS) {
  const clamped = Math.max(500, Math.min(30000, Math.floor(Number(intervalMs) || DEFAULT_WATCHDOG_INTERVAL_MS)));
  return {
    enabled: false,
    intervalMs: clamped,
    pendingPingTs: null,
    missedCount: 0,
    locked: false,
    recovered: false,
    lastAckTs: null,
    lastRttMs: null,
    rttHistory: [],
  };
}

export function recordWatchdogPingSent(state, now = Date.now()) {
  if (!state) return createWatchdogState();
  return {
    ...state,
    pendingPingTs: state.pendingPingTs ?? now,
  };
}

export function recordWatchdogAck(state, now = Date.now(), rttOverrideMs = null) {
  const cur = state || createWatchdogState();
  const computedRtt = rttOverrideMs !== null && Number.isFinite(Number(rttOverrideMs))
    ? Math.max(0, Math.round(Number(rttOverrideMs)))
    : (cur.pendingPingTs !== null ? Math.max(0, Math.round(now - cur.pendingPingTs)) : 0);

  return {
    ...cur,
    pendingPingTs: null,
    missedCount: 0,
    recovered: cur.locked ? true : cur.recovered,
    lastAckTs: now,
    lastRttMs: computedRtt,
    rttHistory: [...(cur.rttHistory || []).slice(-(WATCHDOG_MAX_RTT_SAMPLES - 1)), computedRtt],
  };
}

export function checkWatchdogTimeout(state, now = Date.now()) {
  const cur = state || createWatchdogState();
  if (!cur.enabled || cur.pendingPingTs === null) {
    return { state: cur, trippedNow: false, missedNow: false };
  }
  if (now - cur.pendingPingTs < cur.intervalMs) {
    return { state: cur, trippedNow: false, missedNow: false };
  }
  const missedCount = (cur.missedCount || 0) + 1;
  const shouldLock = missedCount >= WATCHDOG_MAX_MISSED;
  const wasLocked = Boolean(cur.locked);
  return {
    state: {
      ...cur,
      pendingPingTs: now,
      missedCount,
      locked: wasLocked || shouldLock,
      recovered: shouldLock ? false : cur.recovered,
    },
    missedNow: true,
    trippedNow: !wasLocked && shouldLock,
  };
}

export function rearmWatchdog(state) {
  const cur = state || createWatchdogState();
  if (!cur.locked) {
    return { ok: true, state: { ...cur, missedCount: 0, recovered: false }, reason: 'Watchdog already armed.' };
  }
  if (!cur.recovered) {
    return {
      ok: false,
      state: cur,
      reason: 'Cannot re-arm while heartbeat is still offline. Wait for a valid heartbeat ACK first.',
    };
  }
  return {
    ok: true,
    state: {
      ...cur,
      locked: false,
      recovered: false,
      missedCount: 0,
      pendingPingTs: null,
    },
    reason: 'Watchdog manually re-armed after heartbeat recovery.',
  };
}
