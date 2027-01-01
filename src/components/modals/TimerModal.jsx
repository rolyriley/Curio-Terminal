import React, { useEffect, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { timerStore, timerActions, formatMMSS } from '../../store/timerStore.js';
import { inboxActions } from '../../store/inboxStore.js';
import { computeExamPaceMetrics, formatPaceDelta, formatPaceSummaryText, formatSecShort } from '../../lib/examPace.js';

export function TimerModal() {
  const open = useStore(vaultStore, (s) => s.modal === 'timer');
  const timer = useStore(timerStore);
  const [customMin, setCustomMin] = useState('');
  const [examMin, setExamMin] = useState(String(timer.examDurationMin || 45));
  const [examQs, setExamQs] = useState(String(timer.examTotalQuestions || 40));

  useEffect(() => {
    if (!open) return;
    setExamMin(String(timer.examDurationMin || 45));
    setExamQs(String(timer.examTotalQuestions || 40));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const applyCustom = () => {
    const val = parseInt(customMin, 10);
    if (!val || val < 1 || val > 180) return vaultActions.toast('Enter 1–180 minutes.', 'warn');
    timerActions.setPreset(val, `${val}m Custom`);
    setCustomMin('');
  };

  const applyExamConfig = () => {
    const d = parseInt(examMin, 10);
    const q = parseInt(examQs, 10);
    if (!d || d < 1 || d > 300) return vaultActions.toast('Enter duration 1–300 min.', 'warn');
    if (!q || q < 1 || q > 500) return vaultActions.toast('Enter 1–500 questions/marks.', 'warn');
    timerActions.configureExam(d, q);
  };

  const elapsedSec = Math.max(0, timer.totalSec - timer.remainingSec);
  const paceMetrics = timer.mode === 'exam'
    ? computeExamPaceMetrics({
      elapsedSec,
      totalSec: timer.totalSec,
      totalQuestions: timer.examTotalQuestions,
      completedCount: timer.examCompletedCount,
      currentQ: timer.examCurrentQ,
    })
    : null;

  const handleCopySummary = async () => {
    if (!timer.examSummary) return;
    const text = formatPaceSummaryText(timer.examSummary);
    try {
      await navigator.clipboard?.writeText(text);
      vaultActions.toast('Exam pace summary copied.', 'success');
    } catch {
      vaultActions.toast('Clipboard unavailable.', 'warn');
    }
  };

  const handleSendSummaryToInbox = async () => {
    if (!timer.examSummary) return;
    const s = timer.examSummary;
    const skipped = s.skippedQs.length > 0 ? `Skipped: ${s.skippedQs.map((q) => `Q${q}`).join(', ')}` : 'No skipped Qs';
    await inboxActions.addItem({
      subject: 'Exam Pace',
      note: `Timed ${s.durationMin}m/${s.totalQuestions}Q — ${formatSecShort(s.elapsedSec)} (${s.avgSecPerQ !== null ? `${s.avgSecPerQ.toFixed(1)}s/Q` : '—'}). ${skipped}`,
    });
    vaultActions.toast('Summary sent to Scratch Inbox.', 'success');
  };

  const onExamKeyDown = (e) => {
    if (timer.mode === 'exam' && !timer.examSummary && e.key === ' ' && e.target.tagName !== 'INPUT' && e.target.tagName !== 'BUTTON') {
      e.preventDefault();
      timerActions.nextQuestion();
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 no-print" onClick={() => vaultActions.setModal(null)}>
      <div
        tabIndex={0}
        onKeyDown={onExamKeyDown}
        className="glass-strong hud-corners rounded-2xl w-full max-w-md p-5 space-y-4 animate-in outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
          <div>
            <span className="hud-label">{timer.mode === 'exam' ? 'Timed Exam Pacing' : 'Focus Sprint'}</span>
            <h2 className="text-lg font-extrabold text-white">Chrono Terminal</h2>
          </div>
          <button type="button" onClick={() => vaultActions.setModal(null)} className="btn !px-2.5 !py-1 cursor-pointer">✕</button>
        </div>

        <div className="grid grid-cols-2 gap-1 bg-void p-1 rounded-xl border border-slate-800">
          <button
            type="button"
            onClick={() => timerActions.setMode('pomodoro')}
            className={`py-1.5 rounded-lg text-xs font-mono cursor-pointer ${timer.mode === 'pomodoro' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}
          >
            Pomodoro
          </button>
          <button
            type="button"
            onClick={() => timerActions.setMode('exam')}
            className={`py-1.5 rounded-lg text-xs font-mono cursor-pointer ${timer.mode === 'exam' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}
          >
            Exam Pace
          </button>
        </div>

        {timer.mode === 'pomodoro' ? (
          <>
            <div className="text-center py-4 rounded-xl bg-void border border-violet-500/30 space-y-1">
              <div className="text-4xl font-extrabold font-mono text-cyan-300 text-glow-cyan">{formatMMSS(timer.remainingSec)}</div>
              <div className="text-[10px] font-mono text-slate-400">
                {timer.running ? `ACTIVE // ${timer.label.toUpperCase()}` : `READY // ${timer.label.toUpperCase()} (+30 XP)`}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <button type="button" onClick={() => timerActions.setPreset(25, 'Deep Study')} className="btn !text-[10px] cursor-pointer">25m Study</button>
              <button type="button" onClick={() => timerActions.setPreset(15, 'Pre-Flight Recall')} className="btn !text-[10px] cursor-pointer">15m Recall</button>
              <button type="button" onClick={() => timerActions.setPreset(5, 'Reset Break')} className="btn !text-[10px] cursor-pointer">5m Break</button>
            </div>

            <div className="flex gap-2">
              <input type="number" min={1} max={180} value={customMin} onChange={(e) => setCustomMin(e.target.value)} placeholder="Custom min (1-180)" className="input-hud font-mono text-xs flex-1" />
              <button type="button" onClick={applyCustom} className="btn cursor-pointer">Set</button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => timerActions.toggleRunning()} className="btn btn-primary !py-2 cursor-pointer">
                {timer.running ? 'Pause Sprint' : 'Start Sprint'}
              </button>
              <button type="button" onClick={() => timerActions.reset()} className="btn !py-2 cursor-pointer">Reset</button>
            </div>
          </>
        ) : timer.examSummary ? (
          <div className="space-y-3">
            <div className="p-4 rounded-xl bg-void border border-cyan-500/40 space-y-2 text-xs font-mono">
              <div className="hud-label !text-cyan-300">Exam Pace Summary</div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <span className="text-slate-500 block text-[10px]">Total Time</span>
                  <span className="text-white font-bold">{formatSecShort(timer.examSummary.elapsedSec)}</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px]">Completed</span>
                  <span className="text-white font-bold">{timer.examSummary.completedCount} / {timer.examSummary.totalQuestions}</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px]">Avg / Question</span>
                  <span className="text-cyan-300 font-bold">
                    {timer.examSummary.avgSecPerQ !== null ? `${timer.examSummary.avgSecPerQ.toFixed(1)}s` : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px]">Target / Question</span>
                  <span className="text-violet-300 font-bold">{timer.examSummary.targetSecPerQ.toFixed(1)}s</span>
                </div>
              </div>
              <div className="pt-1 border-t border-slate-800">
                <span className="text-slate-500 block text-[10px]">Skipped Questions</span>
                <span className="text-amber-300">
                  {timer.examSummary.skippedQs.length > 0
                    ? timer.examSummary.skippedQs.map((q) => `Q${q}`).join(', ')
                    : 'None'}
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={handleCopySummary} className="btn cursor-pointer">Copy Summary</button>
              <button type="button" onClick={handleSendSummaryToInbox} className="btn btn-gold cursor-pointer">Send to Scratch Inbox</button>
            </div>
            <button type="button" onClick={() => timerActions.clearExamSummary()} className="btn btn-primary w-full !py-2 cursor-pointer">
              New Exam Session
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="text-center py-3 rounded-xl bg-void border border-violet-500/30 space-y-1">
              <div className="text-3xl font-extrabold font-mono text-cyan-300 text-glow-cyan">{formatMMSS(timer.remainingSec)}</div>
              <div className="flex items-center justify-center gap-2 text-[11px] font-mono">
                <span className="text-white">Q{timer.examCurrentQ}/{timer.examTotalQuestions}</span>
                <span className="text-slate-500">•</span>
                <span className="text-violet-300">Target {paceMetrics.targetSecPerQ.toFixed(0)}s/Q</span>
                <span className="text-slate-500">•</span>
                <span className={paceMetrics.paceStatus === 'behind' ? 'text-rose-300' : paceMetrics.paceStatus === 'ahead' ? 'text-emerald-300' : 'text-cyan-300'}>
                  {formatPaceDelta(paceMetrics.deltaSec)}
                </span>
              </div>
              {timer.examSkippedQs.length > 0 && (
                <div className="text-[10px] font-mono text-amber-300">
                  Skipped: {timer.examSkippedQs.map((q) => `Q${q}`).join(', ')}
                </div>
              )}
            </div>

            <div className="grid grid-cols-[1fr_1fr_auto] gap-1.5 items-end">
              <div>
                <label className="hud-label block mb-1">Duration (min)</label>
                <input type="number" min={1} max={300} value={examMin} onChange={(e) => setExamMin(e.target.value)} className="input-hud font-mono text-xs" />
              </div>
              <div>
                <label className="hud-label block mb-1">Total Qs / Marks</label>
                <input type="number" min={1} max={500} value={examQs} onChange={(e) => setExamQs(e.target.value)} className="input-hud font-mono text-xs" />
              </div>
              <button type="button" onClick={applyExamConfig} className="btn !py-2 cursor-pointer">Set</button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => timerActions.nextQuestion()} className="btn btn-primary !py-2 cursor-pointer">
                Next Q (Space)
              </button>
              <button type="button" onClick={() => timerActions.flagSkipQuestion()} className="btn btn-gold !py-2 cursor-pointer">
                Flag Skip
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button type="button" onClick={() => timerActions.toggleRunning()} className="btn cursor-pointer">
                {timer.running ? 'Pause' : 'Start'}
              </button>
              <button type="button" onClick={() => timerActions.finishExam()} className="btn cursor-pointer">
                Finish
              </button>
              <button type="button" onClick={() => timerActions.reset()} className="btn cursor-pointer">
                Reset
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
