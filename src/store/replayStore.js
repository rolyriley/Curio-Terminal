import { createStore } from './createStore.js';
import { parseTelemetryCsv, generateSampleBlackBoxCsv } from '../lib/telemetryReplay.js';
import { vaultActions } from './vaultStore.js';

export const replayStore = createStore({
  active: false,
  fileName: '',
  frames: [],
  durationSec: 0,
  index: 0,
  playing: false,
  speed: 1,
  error: '',
});

let playTimer = null;

function stopTimer() {
  if (playTimer) {
    clearInterval(playTimer);
    playTimer = null;
  }
}

function startTimer() {
  stopTimer();
  const s = replayStore.getState();
  const avgDt = s.frames.length > 1
    ? Math.max(80, Math.min(1000, ((s.durationSec || 1) * 1000) / (s.frames.length - 1)))
    : 300;
  const intervalMs = Math.max(40, Math.round(avgDt / Math.max(0.25, s.speed || 1)));

  playTimer = setInterval(() => {
    const cur = replayStore.getState();
    if (!cur.active || cur.frames.length === 0) {
      stopTimer();
      replayStore.setState({ playing: false });
      return;
    }
    if (cur.index >= cur.frames.length - 1) {
      stopTimer();
      replayStore.setState({ playing: false });
      return;
    }
    replayStore.setState({ index: cur.index + 1 });
  }, intervalMs);
}

export const replayActions = {
  loadCsvText(csvText, fileName = 'telemetry.csv') {
    stopTimer();
    const parsed = parseTelemetryCsv(csvText);
    if (parsed.error || parsed.frames.length === 0) {
      replayStore.setState({ error: parsed.error || 'No valid frames found in CSV.' });
      vaultActions.toast(parsed.error || 'Invalid telemetry CSV.', 'error');
      return false;
    }
    replayStore.setState({
      active: true,
      fileName,
      frames: parsed.frames,
      durationSec: parsed.durationSec,
      index: 0,
      playing: false,
      error: '',
    });
    vaultActions.toast(`Loaded Black-Box replay: ${parsed.frames.length} frames (${parsed.durationSec}s).`, 'success');
    return true;
  },

  loadSample() {
    return replayActions.loadCsvText(generateSampleBlackBoxCsv(48), 'sample-6dof-blackbox.csv');
  },

  play() {
    const cur = replayStore.getState();
    if (!cur.active || cur.frames.length === 0) return;
    if (cur.index >= cur.frames.length - 1) replayStore.setState({ index: 0 });
    replayStore.setState({ playing: true });
    startTimer();
  },

  pause() {
    stopTimer();
    replayStore.setState({ playing: false });
  },

  togglePlay() {
    if (replayStore.getState().playing) replayActions.pause();
    else replayActions.play();
  },

  setSpeed(speed) {
    const valid = [0.25, 0.5, 1, 2].includes(Number(speed)) ? Number(speed) : 1;
    replayStore.setState({ speed: valid });
    if (replayStore.getState().playing) startTimer();
  },

  seek(idx) {
    const cur = replayStore.getState();
    if (cur.frames.length === 0) return;
    const clamped = Math.max(0, Math.min(cur.frames.length - 1, Math.floor(Number(idx) || 0)));
    replayStore.setState({ index: clamped });
  },

  step(delta) {
    replayActions.pause();
    replayActions.seek(replayStore.getState().index + delta);
  },

  clear() {
    stopTimer();
    replayStore.setState({
      active: false,
      fileName: '',
      frames: [],
      durationSec: 0,
      index: 0,
      playing: false,
      error: '',
    });
  },
};
