// Subtle sci-fi HUD SFX via the Web Audio API (replaces the Tone.js CDN dependency).
// MUTED BY DEFAULT: nothing plays unless profile.soundEnabled === true.

let ctx = null;
let enabled = false;

export function setAudioEnabled(v) {
  enabled = Boolean(v);
}

function getCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

const NOTE = { A3: 220, C5: 523.25, E5: 659.25, G5: 783.99, B5: 987.77, C6: 1046.5, E6: 1318.5 };

function tone(ac, freq, start, dur, type = 'triangle', gain = 0.05) {
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(gain, start + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(start);
  osc.stop(start + dur + 0.02);
}

const PATTERNS = {
  click: [['C6', 0, 0.06]],
  forge: [['E5', 0, 0.1], ['B5', 0.07, 0.12]],
  repair: [['G5', 0, 0.1], ['C6', 0.08, 0.14]],
  levelup: [['C5', 0, 0.1], ['E5', 0.08, 0.1], ['G5', 0.16, 0.1], ['C6', 0.24, 0.22]],
  miss: [['A3', 0, 0.16, 'sawtooth']],
  alert: [['E6', 0, 0.08, 'square'], ['E6', 0.14, 0.08, 'square']],
  message: [['G5', 0, 0.05], ['E6', 0.05, 0.07]],
};

export function playSFX(type) {
  if (!enabled) return;
  try {
    const ac = getCtx();
    if (!ac) return;
    const now = ac.currentTime + 0.01;
    (PATTERNS[type] || PATTERNS.click).forEach(([n, t, d, wave]) => tone(ac, NOTE[n], now + t, d, wave));
  } catch {
    /* audio is optional */
  }
}
