import { createStore } from './createStore.js';
import { vaultActions } from './vaultStore.js';
import { focusActions } from './focusStore.js';
import { computeExamPaceMetrics } from '../lib/examPace.js';

export const timerStore = createStore({
  mode: 'pomodoro',
  totalSec: 25 * 60,
  remainingSec: 25 * 60,
  running: false,
  label: 'Deep Study',
  subject: 'General',
  note: '',
  startedAt: null,
  examDurationMin: 45,
  examTotalQuestions: 40,
  examCurrentQ: 1,
  examCompletedCount: 0,
  examSkippedQs: [],
  examSummary: null,
});

let intervalId = null;
const completeListeners = new Set();

export function onTimerComplete(fn) {
  if (typeof fn !== 'function') return () => {};
  completeListeners.add(fn);
  return () => completeListeners.delete(fn);
}

function notifyComplete(info) {
  completeListeners.forEach((fn) => {
    try { fn(info); } catch { /* noop */ }
  });
}

function stopInterval() {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
}

function resolveSessionMode(state) {
  if (state.mode === 'exam') return 'exam';
  if (/break/i.test(String(state.label || ''))) return 'break';
  return 'pomodoro';
}

function logCurrentSession(state, { completed = false, elapsedOverrideSec = null } = {}) {
  const elapsedSec = elapsedOverrideSec !== null
    ? Math.max(0, elapsedOverrideSec)
    : Math.max(0, (state.totalSec || 0) - (state.remainingSec || 0));
  if (!completed && elapsedSec < 15) return null;
  const endedAt = Date.now();
  const actualMin = Math.round((elapsedSec / 60) * 100) / 100;
  const plannedMin = Math.max(1, Math.round(((state.totalSec || 60) / 60) * 10) / 10);
  return focusActions.logSession({
    mode: resolveSessionMode(state),
    subject: state.subject || 'General',
    plannedMin,
    actualMin: completed && actualMin < 0.01 ? plannedMin : actualMin,
    completed: Boolean(completed),
    startedAt: state.startedAt || Math.max(0, endedAt - elapsedSec * 1000),
    endedAt,
    note: state.note || (state.mode === 'exam' ? `${state.examCompletedCount}/${state.examTotalQuestions} Qs` : state.label),
  });
}

export function formatMMSS(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function buildExamSummary(state) {
  const elapsedSec = Math.max(0, state.totalSec - state.remainingSec);
  const completedCount = Math.max(0, state.examCompletedCount);
  const metrics = computeExamPaceMetrics({
    elapsedSec,
    totalSec: state.totalSec,
    totalQuestions: state.examTotalQuestions,
    completedCount,
    currentQ: state.examCurrentQ,
  });
  return {
    durationMin: state.examDurationMin,
    totalQuestions: state.examTotalQuestions,
    completedCount,
    elapsedSec,
    avgSecPerQ: metrics.actualAvgSecPerQ,
    targetSecPerQ: metrics.targetSecPerQ,
    skippedQs: [...state.examSkippedQs].sort((a, b) => a - b),
    finishedAt: Date.now(),
  };
}

export const timerActions = {
  setSubject(subject) {
    const clean = String(subject || 'General').trim().slice(0, 48) || 'General';
    timerStore.setState({ subject: clean });
  },

  setNote(note) {
    timerStore.setState({ note: String(note || '').slice(0, 240) });
  },

  setMode(mode) {
    const nextMode = mode === 'exam' ? 'exam' : 'pomodoro';
    const cur = timerStore.getState();
    if (cur.mode === nextMode) return;
    if (cur.running || cur.remainingSec < cur.totalSec) logCurrentSession(cur, { completed: false });
    stopInterval();
    if (nextMode === 'exam') {
      const total = Math.max(1, Math.min(300, Math.floor(cur.examDurationMin || 45))) * 60;
      timerStore.setState({
        mode: 'exam',
        totalSec: total,
        remainingSec: total,
        running: false,
        startedAt: null,
        label: 'Exam Pace',
        examCurrentQ: 1,
        examCompletedCount: 0,
        examSkippedQs: [],
        examSummary: null,
      });
    } else {
      timerStore.setState({
        mode: 'pomodoro',
        totalSec: 25 * 60,
        remainingSec: 25 * 60,
        running: false,
        startedAt: null,
        label: 'Deep Study',
        examSummary: null,
      });
    }
  },

  setPreset(minutes, label) {
    const cur = timerStore.getState();
    if (cur.running || cur.remainingSec < cur.totalSec) logCurrentSession(cur, { completed: false });
    stopInterval();
    const total = Math.max(1, Math.min(180, Math.floor(minutes))) * 60;
    timerStore.setState({
      mode: 'pomodoro',
      totalSec: total,
      remainingSec: total,
      running: false,
      startedAt: null,
      label: label || `${minutes}m Sprint`,
      examSummary: null,
    });
  },

  configureExam(durationMin, totalQuestions) {
    stopInterval();
    const dur = Math.max(1, Math.min(300, Math.floor(Number(durationMin) || 45)));
    const totalQs = Math.max(1, Math.min(500, Math.floor(Number(totalQuestions) || 40)));
    const totalSec = dur * 60;
    timerStore.setState({
      mode: 'exam',
      examDurationMin: dur,
      examTotalQuestions: totalQs,
      totalSec,
      remainingSec: totalSec,
      running: false,
      startedAt: null,
      label: `Exam ${dur}m/${totalQs}Q`,
      examCurrentQ: 1,
      examCompletedCount: 0,
      examSkippedQs: [],
      examSummary: null,
    });
  },

  nextQuestion() {
    const cur = timerStore.getState();
    if (cur.mode !== 'exam' || cur.examSummary) return;
    const completed = Math.min(cur.examTotalQuestions, cur.examCompletedCount + 1);
    const nextQ = Math.min(cur.examTotalQuestions, cur.examCurrentQ + 1);
    const skipped = cur.examSkippedQs.filter((q) => q !== cur.examCurrentQ);
    if (completed >= cur.examTotalQuestions) {
      stopInterval();
      const finishedState = { ...cur, examCompletedCount: completed, examCurrentQ: nextQ, examSkippedQs: skipped, running: false };
      timerStore.setState({
        examCompletedCount: completed,
        examCurrentQ: nextQ,
        examSkippedQs: skipped,
        running: false,
        startedAt: null,
        examSummary: buildExamSummary(finishedState),
      });
      logCurrentSession(finishedState, { completed: true });
      notifyComplete({ mode: 'exam', label: cur.label });
      vaultActions.awardXP(40, 'Exam Pace Complete');
      return;
    }
    timerStore.setState({
      examCompletedCount: completed,
      examCurrentQ: nextQ,
      examSkippedQs: skipped,
    });
  },

  flagSkipQuestion() {
    const cur = timerStore.getState();
    if (cur.mode !== 'exam' || cur.examSummary) return;
    const q = cur.examCurrentQ;
    const skipped = cur.examSkippedQs.includes(q)
      ? cur.examSkippedQs
      : [...cur.examSkippedQs, q].sort((a, b) => a - b);
    const nextQ = cur.examCurrentQ < cur.examTotalQuestions ? cur.examCurrentQ + 1 : cur.examCurrentQ;
    timerStore.setState({
      examSkippedQs: skipped,
      examCurrentQ: nextQ,
    });
  },

  finishExam() {
    const cur = timerStore.getState();
    if (cur.mode !== 'exam') return null;
    stopInterval();
    const summary = buildExamSummary(cur);
    logCurrentSession(cur, { completed: cur.examCompletedCount > 0 || cur.remainingSec === 0 });
    timerStore.setState({ running: false, startedAt: null, examSummary: summary });
    notifyComplete({ mode: 'exam', label: cur.label });
    return summary;
  },

  clearExamSummary() {
    timerStore.setState((s) => ({
      examSummary: null,
      examCurrentQ: 1,
      examCompletedCount: 0,
      examSkippedQs: [],
      remainingSec: s.totalSec,
      running: false,
      startedAt: null,
    }));
  },

  toggleRunning() {
    const cur = timerStore.getState();
    if (cur.running) {
      stopInterval();
      timerStore.setState({ running: false });
      return;
    }
    const startSec = cur.remainingSec <= 0 ? cur.totalSec : cur.remainingSec;
    timerStore.setState({
      remainingSec: startSec,
      running: true,
      startedAt: cur.startedAt || Date.now(),
      ...(cur.mode === 'exam' && cur.examSummary ? { examSummary: null, examCurrentQ: 1, examCompletedCount: 0, examSkippedQs: [] } : {}),
    });
    intervalId = setInterval(() => {
      const s = timerStore.getState();
      if (s.remainingSec <= 1) {
        stopInterval();
        if (s.mode === 'exam') {
          const summary = buildExamSummary({ ...s, remainingSec: 0 });
          timerStore.setState({ remainingSec: 0, running: false, startedAt: null, examSummary: summary });
          logCurrentSession({ ...s, remainingSec: 0 }, { completed: true });
          notifyComplete({ mode: 'exam', label: s.label });
          vaultActions.awardXP(40, 'Exam Pace Complete');
        } else {
          timerStore.setState({ remainingSec: 0, running: false, startedAt: null });
          logCurrentSession({ ...s, remainingSec: 0 }, { completed: true });
          notifyComplete({ mode: resolveSessionMode(s), label: s.label });
          vaultActions.awardXP(30, `${s.label} Complete`);
        }
      } else {
        timerStore.setState({ remainingSec: s.remainingSec - 1 });
      }
    }, 1000);
  },

  reset() {
    const cur = timerStore.getState();
    if (cur.running || cur.remainingSec < cur.totalSec) {
      logCurrentSession(cur, { completed: false });
    }
    stopInterval();
    timerStore.setState((s) => ({
      remainingSec: s.totalSec,
      running: false,
      startedAt: null,
      ...(s.mode === 'exam' ? { examCurrentQ: 1, examCompletedCount: 0, examSkippedQs: [], examSummary: null } : {}),
    }));
  },
};
