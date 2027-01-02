/**
 * Zero-dependency Web Audio API procedural Ambient Focus Mixer.
 * Channels: Brown Noise, Pink Noise, Soft Rain — muted by default.
 * Supports smooth fadeOut when Pomodoro / Exam Pace timer completes.
 */

let audioCtx = null;
let masterGain = null;
const channelGains = { brown: null, pink: null, rain: null };
let started = false;
const volumes = { brown: 0, pink: 0, rain: 0 };

function createNoiseBuffer(ctx, type) {
  const sampleRate = ctx.sampleRate || 44100;
  const length = sampleRate * 3;
  const buf = ctx.createBuffer(1, length, sampleRate);
  const data = buf.getChannelData(0);

  if (type === 'brown') {
    let last = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
  } else if (type === 'pink') {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
      b6 = white * 0.115926;
    }
  } else {
    // Soft rain (filtered crisp white droplets)
    for (let i = 0; i < length; i += 1) {
      data[i] = (Math.random() * 2 - 1) * 0.25;
    }
  }
  return buf;
}

function ensureGraph() {
  if (started) return true;
  if (typeof window === 'undefined') return false;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return false;
  audioCtx = new Ctx();
  masterGain = audioCtx.createGain();
  masterGain.gain.value = 1;
  masterGain.connect(audioCtx.destination);

  ['brown', 'pink', 'rain'].forEach((name) => {
    const src = audioCtx.createBufferSource();
    src.buffer = createNoiseBuffer(audioCtx, name);
    src.loop = true;

    const gain = audioCtx.createGain();
    gain.gain.value = volumes[name];

    if (name === 'rain') {
      const bp = audioCtx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1600;
      bp.Q.value = 0.55;
      src.connect(bp);
      bp.connect(gain);
    } else if (name === 'brown') {
      const lp = audioCtx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 320;
      src.connect(lp);
      lp.connect(gain);
    } else {
      const lp = audioCtx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1800;
      src.connect(lp);
      lp.connect(gain);
    }

    gain.connect(masterGain);
    src.start();
    channelGains[name] = gain;
  });

  started = true;
  return true;
}

export function setAmbientChannel(channel, volume01) {
  if (!(channel in volumes)) return;
  const v = Math.max(0, Math.min(1, Number(volume01) || 0));
  volumes[channel] = v;
  if (v > 0) {
    if (!ensureGraph()) return;
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    if (masterGain) {
      masterGain.gain.cancelScheduledValues(audioCtx.currentTime);
      masterGain.gain.setValueAtTime(1, audioCtx.currentTime);
    }
  }
  if (channelGains[channel] && audioCtx) {
    channelGains[channel].gain.setTargetAtTime(v * 0.55, audioCtx.currentTime, 0.08);
  }
}

export function getAmbientLevels() {
  return { ...volumes };
}

export function muteAllAmbient() {
  ['brown', 'pink', 'rain'].forEach((ch) => setAmbientChannel(ch, 0));
}

export function fadeOutAmbient(durationSec = 2.0) {
  if (!audioCtx || !masterGain) return;
  const now = audioCtx.currentTime;
  masterGain.gain.cancelScheduledValues(now);
  masterGain.gain.setValueAtTime(masterGain.gain.value, now);
  masterGain.gain.linearRampToValueAtTime(0.0001, now + Math.max(0.2, durationSec));
  setTimeout(() => {
    ['brown', 'pink', 'rain'].forEach((ch) => {
      volumes[ch] = 0;
      if (channelGains[ch] && audioCtx) {
        channelGains[ch].gain.setValueAtTime(0, audioCtx.currentTime);
      }
    });
  }, Math.max(250, durationSec * 1000 + 80));
}
