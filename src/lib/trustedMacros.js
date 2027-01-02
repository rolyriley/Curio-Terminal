/**
 * Deterministic Trusted Macro Allowlist evaluator.
 *
 * SAFETY INVARIANT:
 *  - Macros live strictly in localStorage (`curio.trustedMacros.v1`).
 *  - Herta can NEVER create, edit, or delete macros.
 *  - Only an EXACT `macroId` match skips [CONFIRM / ABORT], and ONLY when:
 *      1) Safety profile is `bench` or `full_rig` (NEVER `sim_only`)
 *      2) ESP32 heartbeat watchdog is green (enabled, not locked, 0 missed, >= 1 ACK)
 *      3) Software HALT latch is NOT active
 *      4) Joint angles & velocity pass `evaluateCommandSafety()` for active profile
 *  - Unknown IDs or freeform commands ALWAYS fall back to [CONFIRM / ABORT].
 */
import { evaluateCommandSafety } from './hardwareSafety.js';

export const TRUSTED_MACROS_STORAGE_KEY = 'curio.trustedMacros.v1';
export const TRUSTED_MACRO_GRACE_MS = 1200;

export const DEFAULT_TRUSTED_MACROS = Object.freeze([
  {
    id: 'HOME',
    label: 'Home Pose',
    rig: '7-DOF Arm',
    topic: 'esp32/cmd/macro',
    joints: [0, 0, 0, 0, 0, 0, 0],
    maxVelDegPerSec: 20,
    description: 'Return all 7 arm joints smoothly to calibrated home.',
  },
  {
    id: 'PARK',
    label: 'Park Pose',
    rig: '7-DOF Arm',
    topic: 'esp32/cmd/macro',
    joints: [0, -30, 40, 0, 20, 0, 0],
    maxVelDegPerSec: 18,
    description: 'Low-CG folded bench rest pose within ±45° bench envelope.',
  },
  {
    id: 'ZERO_JOINTS',
    label: 'Zero Joints',
    rig: '7-DOF Arm',
    topic: 'esp32/cmd/macro',
    joints: [0, 0, 0, 0, 0, 0, 0],
    maxVelDegPerSec: 15,
    description: 'Gentle zero-angle calibration pose.',
  },
  {
    id: 'SPIDER_STAND',
    label: 'Spider Stand',
    rig: 'Spider Robot',
    topic: 'esp32/spider/macro',
    joints: [0, 25, -35, 0, 25, -35],
    maxVelDegPerSec: 22,
    description: 'Neutral quadruped/hexapod standing stance.',
  },
]);

export function sanitizeMacroId(raw) {
  return String(raw ?? '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 32);
}

export function normalizeTrustedMacro(raw) {
  const m = raw && typeof raw === 'object' ? raw : {};
  const id = sanitizeMacroId(m.id);
  if (!id) return null;
  const rig = m.rig === 'Spider Robot' ? 'Spider Robot' : '7-DOF Arm';
  const joints = Array.isArray(m.joints)
    ? m.joints.map((v) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(-180, Math.min(180, Math.round(n * 100) / 100)) : 0;
    }).slice(0, 12)
    : [];
  const rawVel = Number(m.maxVelDegPerSec);
  const maxVelDegPerSec = Number.isFinite(rawVel) && rawVel > 0 ? Math.min(120, Math.round(rawVel * 10) / 10) : 20;
  return {
    id,
    label: String(m.label || id).trim().slice(0, 40) || id,
    rig,
    topic: String(m.topic || 'esp32/cmd/macro').trim().slice(0, 96) || 'esp32/cmd/macro',
    joints,
    maxVelDegPerSec,
    description: String(m.description || '').trim().slice(0, 160),
  };
}

export function isWatchdogGreen(watchdog) {
  return Boolean(
    watchdog
    && watchdog.enabled === true
    && !watchdog.locked
    && Number(watchdog.missedCount || 0) === 0
    && Boolean(watchdog.lastAckAt),
  );
}

export function buildMacroPayload(macro) {
  return JSON.stringify({
    action: 'macro',
    macroId: macro.id,
    rig: macro.rig,
    joints: macro.joints,
    max_vel: macro.maxVelDegPerSec,
    source: 'trusted_macro',
  });
}

export function evaluateTrustedMacroExecution({
  macroId,
  allowlist = [],
  safetyProfileId = 'sim_only',
  watchdogState = null,
  halted = false,
} = {}) {
  const exactRaw = String(macroId ?? '').trim();
  if (!exactRaw) {
    return {
      bypass: false,
      fallbackToGate: true,
      blocked: false,
      reason: 'Missing macroId — falling back to manual [CONFIRM / ABORT].',
    };
  }

  // Exact match only (no fuzzy/partial matching, no freeform angle overrides)
  const macro = (Array.isArray(allowlist) ? allowlist : []).find((m) => m && m.id === exactRaw);
  if (!macro) {
    return {
      bypass: false,
      fallbackToGate: true,
      blocked: false,
      reason: `Macro "${exactRaw}" is not in the local Trusted Macros allowlist — manual [CONFIRM / ABORT] required.`,
    };
  }

  const payload = buildMacroPayload(macro);
  const topic = macro.topic || 'esp32/cmd/macro';

  if (halted) {
    return {
      bypass: false,
      fallbackToGate: false,
      blocked: true,
      macro,
      topic,
      payload,
      reason: 'Software HALT latch is active — reset latch after physical inspection.',
    };
  }

  if (safetyProfileId !== 'bench' && safetyProfileId !== 'full_rig') {
    return {
      bypass: false,
      fallbackToGate: false,
      blocked: true,
      macro,
      topic,
      payload,
      reason: `Safety profile "${safetyProfileId}" blocks trusted macro bypass — switch to Current-Limited Bench or Full Rig.`,
    };
  }

  if (!isWatchdogGreen(watchdogState)) {
    return {
      bypass: false,
      fallbackToGate: false,
      blocked: true,
      macro,
      topic,
      payload,
      reason: 'ESP32 heartbeat watchdog is NOT green (enable watchdog and confirm live ACK before running trusted macros).',
    };
  }

  const safety = evaluateCommandSafety({
    topic,
    payload,
    profileId: safetyProfileId,
    watchdogTripped: Boolean(watchdogState?.locked),
    halted,
  });

  if (!safety.allowed) {
    return {
      bypass: false,
      fallbackToGate: false,
      blocked: true,
      macro,
      topic,
      payload,
      reason: safety.reason,
    };
  }

  return {
    bypass: true,
    fallbackToGate: false,
    blocked: false,
    macro,
    topic,
    payload,
    graceMs: TRUSTED_MACRO_GRACE_MS,
    reason: `Trusted macro ${macro.id} approved (${TRUSTED_MACRO_GRACE_MS} ms grace window).`,
  };
}
