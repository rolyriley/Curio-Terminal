/**
 * Hardware Safety Profiles & deterministic pre-gate command validator.
 * Pure module (zero DOM/MQTT imports so it runs directly in Node tests).
 */

export const HARDWARE_ESTOP_DISCLAIMER =
  'Secondary software safety layer only — NEVER a substitute for a physical hardware DC power E-stop.';

export const EMERGENCY_HALT_TOPIC = 'esp32/cmd/halt';
export const EMERGENCY_HALT_PAYLOAD = JSON.stringify({
  action: 'HALT',
  emergency: true,
  source: 'software_estop',
});

export const SAFETY_PROFILES = Object.freeze({
  sim_only: {
    id: 'sim_only',
    label: 'Sim Only',
    allowLiveMotion: false,
    maxJointDeg: 0,
    maxVelDegPerSec: 0,
    description: 'Blocks all live MQTT motion commands.',
  },
  bench: {
    id: 'bench',
    label: 'Current-Limited Bench',
    allowLiveMotion: true,
    maxJointDeg: 45,
    maxVelDegPerSec: 25,
    description: 'Strict bench cap: ±45° joint envelope, ≤25°/s angular velocity.',
  },
  full_rig: {
    id: 'full_rig',
    label: 'Full Rig',
    allowLiveMotion: true,
    maxJointDeg: 180,
    maxVelDegPerSec: 120,
    description: 'Full configured rig envelope: ±180°, ≤120°/s.',
  },
});

const READ_ONLY_ACTIONS = new Set(['status', 'ping', 'heartbeat', 'get_state', 'info', 'halt', 'stop']);
const JOINT_KEYS = ['j1', 'j2', 'j3', 'j4', 'j5', 'j6', 'angle', 'target_deg'];
const VEL_KEYS = ['vel', 'velocity', 'speed', 'deg_s', 'max_vel', 'omega'];

export function getSafetyProfile(profileId) {
  return SAFETY_PROFILES[profileId] || SAFETY_PROFILES.sim_only;
}

export function isMotionPayload(topic, parsedPayload) {
  const lowerTopic = String(topic || '').toLowerCase();
  if (/halt|estop|e-stop/.test(lowerTopic)) return false;
  if (!parsedPayload || typeof parsedPayload !== 'object' || Array.isArray(parsedPayload)) {
    return /move|jog|servo|motor|joint|actuate|cmd/.test(lowerTopic);
  }
  const action = String(parsedPayload.action || parsedPayload.cmd || '').trim().toLowerCase();
  if (action && READ_ONLY_ACTIONS.has(action)) return false;
  if (/move|jog|goto|pose|home|servo|motor|enable_torque/.test(action)) return true;
  if (JOINT_KEYS.some((k) => k in parsedPayload)) return true;
  if (VEL_KEYS.some((k) => k in parsedPayload)) return true;
  if (Array.isArray(parsedPayload.angles) || Array.isArray(parsedPayload.joints)) return true;
  return false;
}

export function evaluateCommandSafety({
  topic = '',
  payload = '',
  profileId = 'sim_only',
  watchdogTripped = false,
  halted = false,
} = {}) {
  const profile = getSafetyProfile(profileId);
  const violations = [];

  let parsed = null;
  if (payload && typeof payload === 'object') {
    parsed = payload;
  } else {
    try {
      parsed = JSON.parse(String(payload ?? ''));
    } catch {
      parsed = null;
    }
  }

  const lowerAction = String(parsed?.action || parsed?.cmd || '').trim().toLowerCase();
  const isEmergencyHalt = lowerAction === 'halt' || /\/halt$/i.test(String(topic || '').trim());
  if (isEmergencyHalt) {
    return { allowed: true, reason: 'Emergency HALT always permitted.', violations: [], profile };
  }

  if (halted) {
    violations.push('Software HALT latch is active — reset latch after physical inspection.');
  }
  if (watchdogTripped) {
    violations.push('Heartbeat watchdog tripped (LOCKED) — wait for recovery & manually re-arm.');
  }

  const motion = isMotionPayload(topic, parsed);
  if (motion && !profile.allowLiveMotion) {
    violations.push(`Profile "${profile.label}" blocks all live MQTT motion commands.`);
  }

  if (motion && profile.allowLiveMotion && parsed && typeof parsed === 'object') {
    const checkAngle = (name, raw) => {
      const val = Number(raw);
      if (!Number.isFinite(val)) return;
      if (Math.abs(val) > profile.maxJointDeg) {
        violations.push(`${name}=${val}° exceeds ${profile.label} limit (±${profile.maxJointDeg}°).`);
      }
    };

    for (const k of JOINT_KEYS) {
      if (k in parsed) checkAngle(k, parsed[k]);
    }
    if (Array.isArray(parsed.angles)) {
      parsed.angles.forEach((v, i) => checkAngle(`angles[${i}]`, v));
    }
    if (Array.isArray(parsed.joints)) {
      parsed.joints.forEach((v, i) => checkAngle(`j${i + 1}`, v));
    }

    for (const vk of VEL_KEYS) {
      if (!(vk in parsed)) continue;
      const val = Number(parsed[vk]);
      if (Number.isFinite(val) && Math.abs(val) > profile.maxVelDegPerSec) {
        violations.push(`${vk}=${val}°/s exceeds ${profile.label} velocity cap (${profile.maxVelDegPerSec}°/s).`);
      }
    }
  }

  if (violations.length > 0) {
    return { allowed: false, reason: violations.join(' '), violations, profile };
  }
  return { allowed: true, reason: `Passed ${profile.label} safety checks.`, violations: [], profile };
}
