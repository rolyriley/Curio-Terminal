import { createStore } from './createStore.js';
import { vaultActions } from './vaultStore.js';
import { computeExamPaceMetrics } from '../lib/examPace.js';

export const timerStore = createStore({
  mode: 'pomodoro',
  totalSec: 25 * 60,
  remainingSec: 25 * 60,
  running: false,
  label: 'Deep Study',
  examDurationMin: 45,
  examTotalQuestions: 40,
  examCurrentQ: 1,
  examCompletedCount: 0,
  examSkippedQs: [],
  examSummary: null,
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
  setMode(mode) {
    const nextMode = mode === 'exam' ? 'exam' : 'pomodoro';
    const cur = timerStore.getState();
    if (cur.mode === nextMode) return;
    stopInterval();
    if (nextMode === 'exam') {
      const total = Math.max(1, Math.min(300, Math.floor(cur.examDurationMin || 45))) * 60;
      timerStore.setState({
        mode: 'exam',
        totalSec: total,
        remainingSec: total,
        running: false,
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
        label: 'Deep Study',
        examSummary: null,
      });
    }
  },

  setPreset(minutes, label) {
    stopInterval();
    const total = Math.max(1, Math.min(180, Math.floor(minutes))) * 60;
    timerStore.setState({
      mode: 'pomodoro',
      totalSec: total,
      remainingSec: total,
      running: false,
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
        examSummary: buildExamSummary(finishedState),
      });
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
    timerStore.setState({ running: false, examSummary: summary });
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
      ...(cur.mode === 'exam' && cur.examSummary ? { examSummary: null, examCurrentQ: 1, examCompletedCount: 0, examSkippedQs: [] } : {}),
    });
    intervalId = setInterval(() => {
      const s = timerStore.getState();
      if (s.remainingSec <= 1) {
        stopInterval();
        if (s.mode === 'exam') {
          const summary = buildExamSummary({ ...s, remainingSec: 0 });
          timerStore.setState({ remainingSec: 0, running: false, examSummary: summary });
          vaultActions.awardXP(40, 'Exam Pace Complete');
        } else {
          timerStore.setState({ remainingSec: 0, running: false });
          vaultActions.awardXP(30, `${s.label} Complete`);
        }
      } else {
        timerStore.setState({ remainingSec: s.remainingSec - 1 });
      }
    }, 1000);
  },

  reset() {
    stopInterval();
    timerStore.setState((s) => ({
      remainingSec: s.totalSec,
      running: false,
      ...(s.mode === 'exam' ? { examCurrentQ: 1, examCompletedCount: 0, examSkippedQs: [], examSummary: null } : {}),
    }));
  },
};
