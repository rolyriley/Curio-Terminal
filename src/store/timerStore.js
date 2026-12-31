import { createStore } from './createStore.js';
import { vaultActions } from './vaultStore.js';

export const timerStore = createStore({
  totalSec: 25 * 60,
  remainingSec: 25 * 60,
  running: false,
  label: 'Deep Study',
});

let intervalId = null;

function stopInterval() {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
}

export function formatMMSS(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export const timerActions = {
  setPreset(minutes, label) {
    stopInterval();
    const total = Math.max(1, Math.min(180, Math.floor(minutes))) * 60;
    timerStore.setState({ totalSec: total, remainingSec: total, running: false, label: label || `${minutes}m Sprint` });
  },

  toggleRunning() {
    const cur = timerStore.getState();
    if (cur.running) {
      stopInterval();
      timerStore.setState({ running: false });
      return;
    }
    const startSec = cur.remainingSec <= 0 ? cur.totalSec : cur.remainingSec;
    timerStore.setState({ remainingSec: startSec, running: true });
    intervalId = setInterval(() => {
      const s = timerStore.getState();
      if (s.remainingSec <= 1) {
        stopInterval();
        timerStore.setState({ remainingSec: 0, running: false });
        vaultActions.awardXP(30, `${s.label} Complete`);
      } else {
        timerStore.setState({ remainingSec: s.remainingSec - 1 });
      }
    }, 1000);
  },

  reset() {
    stopInterval();
    timerStore.setState((s) => ({ remainingSec: s.totalSec, running: false }));
  },
};
