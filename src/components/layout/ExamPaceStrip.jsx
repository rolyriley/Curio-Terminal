import React from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { timerStore, timerActions, formatMMSS } from '../../store/timerStore.js';
import { computeExamPaceMetrics, formatPaceDelta } from '../../lib/examPace.js';

export function ExamPaceStrip() {
  const modal = useStore(vaultStore, (s) => s.modal);
  const timer = useStore(timerStore);

  if (timer.mode !== 'exam' || timer.examSummary || modal === 'timer') return null;
  const elapsedSec = Math.max(0, timer.totalSec - timer.remainingSec);
  const started = timer.running || elapsedSec > 0 || timer.examCompletedCount > 0 || timer.examSkippedQs.length > 0;
  if (!started) return null;

  const metrics = computeExamPaceMetrics({
    elapsedSec,
    totalSec: timer.totalSec,
    totalQuestions: timer.examTotalQuestions,
    completedCount: timer.examCompletedCount,
    currentQ: timer.examCurrentQ,
  });

  const paceTone = metrics.paceStatus === 'ahead'
    ? 'text-emerald-300 border-emerald-500/40 bg-emerald-950/40'
    : metrics.paceStatus === 'behind'
      ? 'text-rose-200 border-rose-500/45 bg-rose-950/45'
      : 'text-cyan-200 border-cyan-500/40 bg-cyan-950/40';

  const onStripKeyDown = (e) => {
    if (e.key === ' ' && e.target.tagName !== 'BUTTON') {
      e.preventDefault();
      timerActions.nextQuestion();
    }
  };

  return (
    <div
      tabIndex={0}
      onKeyDown={onStripKeyDown}
      aria-label="Exam Pace live bar"
      className="no-print fixed bottom-20 md:bottom-3 left-1/2 -translate-x-1/2 z-30 glass-strong rounded-2xl border border-violet-400/45 px-3 py-2 flex flex-wrap items-center justify-center gap-2 shadow-2xl max-w-[95vw] outline-none focus:ring-1 focus:ring-cyan-400"
    >
      <button
        type="button"
        onClick={() => vaultActions.setModal('timer')}
        className="text-xs font-mono font-bold text-cyan-300 hover:underline cursor-pointer"
        title="Open Exam Pace Timer"
      >
        {formatMMSS(timer.remainingSec)}
      </button>
      <span className="text-[11px] font-mono text-white">
        Q{timer.examCurrentQ}/{timer.examTotalQuestions}
      </span>
      <span className={`px-1.5 py-0.5 rounded-md border text-[10px] font-mono ${paceTone}`}>
        {formatPaceDelta(metrics.deltaSec)}
      </span>
      {timer.examSkippedQs.length > 0 && (
        <span className="text-[10px] font-mono text-amber-300">
          Skip: {timer.examSkippedQs.length}
        </span>
      )}
      <button
        type="button"
        onClick={() => timerActions.nextQuestion()}
        className="btn btn-primary !py-1 !px-2.5 !text-[10px] cursor-pointer"
      >
        Next Q
      </button>
      <button
        type="button"
        onClick={() => timerActions.flagSkipQuestion()}
        className="btn btn-gold !py-1 !px-2 !text-[10px] cursor-pointer"
      >
        Flag Skip
      </button>
      <button
        type="button"
        onClick={() => { timerActions.finishExam(); vaultActions.setModal('timer'); }}
        className="btn !py-1 !px-2 !text-[10px] cursor-pointer"
      >
        Finish
      </button>
    </div>
  );
}
