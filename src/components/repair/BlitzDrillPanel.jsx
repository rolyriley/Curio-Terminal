import React, { useEffect, useMemo, useState } from 'react';
import { vaultActions } from '../../store/vaultStore.js';
import { RichText } from '../common/RichText.jsx';

const HIGH_SCORE_KEY = 'curio.blitzHighScore.v1';

function readHighScore() {
  try {
    const raw = typeof window !== 'undefined' ? Number(window.localStorage?.getItem(HIGH_SCORE_KEY) || 0) : 0;
    return Number.isFinite(raw) ? raw : 0;
  } catch {
    return 0;
  }
}

function saveHighScore(n) {
  try {
    if (typeof window !== 'undefined') window.localStorage?.setItem(HIGH_SCORE_KEY, String(n));
  } catch { /* noop */ }
}

export function BlitzDrillPanel({ pool = [], onExit }) {
  const [phase, setPhase] = useState('ready'); // ready | running | done
  const [timeLeft, setTimeLeft] = useState(60);
  const [idx, setIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const [highScore, setHighScore] = useState(readHighScore);

  const deck = useMemo(() => {
    const sorted = [...pool].sort((a, b) => {
      const aDue = a.status !== 'repaired' ? 0 : 1;
      const bDue = b.status !== 'repaired' ? 0 : 1;
      return aDue - bDue || (a.nextReviewAt || 0) - (b.nextReviewAt || 0);
    });
    return sorted;
  }, [pool]);

  useEffect(() => {
    if (phase !== 'running') return undefined;
    const id = setInterval(() => {
      setTimeLeft((t) => {
        if (t <= 1) {
          clearInterval(id);
          setPhase('done');
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [phase]);

  useEffect(() => {
    if (phase === 'done' && score > highScore) {
      setHighScore(score);
      saveHighScore(score);
    }
  }, [phase, score, highScore]);

  const card = deck.length > 0 ? deck[idx % deck.length] : null;

  const start = () => {
    if (deck.length === 0) return vaultActions.toast('Add at least one drillable Curio first.', 'warn');
    setPhase('running');
    setTimeLeft(60);
    setIdx(0);
    setRevealed(false);
    setScore(0);
    setStreak(0);
    setBestStreak(0);
    setSkipped(0);
  };

  const nextCard = () => {
    setIdx((i) => i + 1);
    setRevealed(false);
  };

  const handlePass = () => {
    const nextStreak = streak + 1;
    setScore((s) => s + 1);
    setStreak(nextStreak);
    if (nextStreak > bestStreak) setBestStreak(nextStreak);
    nextCard();
  };

  const handleSkip = () => {
    setStreak(0);
    setSkipped((s) => s + 1);
    nextCard();
  };

  const pct = Math.max(0, Math.min(100, (timeLeft / 60) * 100));

  return (
    <div className="glass hud-corners rounded-2xl p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <span className="hud-label !text-amber-300">Speed Recall Warm-Up</span>
          <h2 className="text-lg font-extrabold text-white">60-Second Blitz Drill</h2>
        </div>
        <div className="flex items-center gap-2 text-xs font-mono">
          <span className="px-2 py-0.5 rounded bg-violet-500/20 border border-violet-500/40 text-violet-200">Best: {highScore}</span>
          <button type="button" onClick={onExit} className="btn !py-1 !px-2.5 !text-[10px] cursor-pointer">Exit Blitz</button>
        </div>
      </div>

      {phase === 'ready' && (
        <div className="py-8 text-center space-y-4">
          <p className="text-sm text-slate-300 max-w-md mx-auto">
            Rapid-fire recall across <strong>{deck.length}</strong> due/drillable Curio{deck.length === 1 ? '' : 's'}. Beat your 60-second high score before deep grading!
          </p>
          <button type="button" onClick={start} className="btn btn-primary !px-6 !py-3 text-sm glow-cyan cursor-pointer">
            ⚡ Start 60s Blitz
          </button>
        </div>
      )}

      {phase === 'running' && card && (
        <div className="space-y-3">
          <div className="space-y-1">
            <div className="flex justify-between text-xs font-mono">
              <span className={timeLeft <= 10 ? 'text-rose-300 font-bold animate-pulse' : 'text-cyan-300 font-bold'}>
                {timeLeft}s remaining
              </span>
              <span className="text-amber-300">Score {score} • Streak {streak}x</span>
            </div>
            <div className="h-2 w-full rounded-full bg-void overflow-hidden border border-slate-800">
              <div
                className={`h-full transition-all duration-500 ${timeLeft <= 10 ? 'bg-rose-500' : 'bg-gradient-to-r from-violet-500 to-cyan-400'}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>

          <div
            role="button"
            tabIndex={0}
            onClick={() => setRevealed((v) => !v)}
            onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setRevealed((v) => !v); } }}
            className="min-h-40 p-5 rounded-xl bg-void border border-violet-500/40 hover:border-cyan-400/60 flex flex-col justify-center gap-3 cursor-pointer select-none"
          >
            <div className="text-lg sm:text-xl font-extrabold text-white text-center">{card.title}</div>
            {revealed ? (
              <div className="p-3 rounded-lg bg-abyss border border-cyan-500/35 text-xs sm:text-sm font-mono text-cyan-100">
                <RichText text={card.examSpec || card.lore || 'No spec recorded.'} />
              </div>
            ) : (
              <p className="text-center text-xs font-mono text-slate-400">Tap to reveal target spec…</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={handleSkip} className="btn btn-gold !py-3 font-bold cursor-pointer">
              Skip →
            </button>
            <button type="button" onClick={handlePass} className="btn !py-3 font-bold !bg-emerald-500/20 !border-emerald-400/60 !text-emerald-200 hover:!bg-emerald-500/30 cursor-pointer">
              ✓ Got It (+1)
            </button>
          </div>
        </div>
      )}

      {phase === 'done' && (
        <div className="py-6 text-center space-y-4 font-mono">
          <div className="text-3xl font-extrabold text-cyan-300 text-glow-cyan">{score} pts</div>
          <div className="flex flex-wrap justify-center gap-3 text-xs">
            <span className="px-3 py-1 rounded-lg bg-void border border-slate-800 text-amber-300">Best Streak: {bestStreak}x</span>
            <span className="px-3 py-1 rounded-lg bg-void border border-slate-800 text-slate-300">Skipped: {skipped}</span>
            <span className="px-3 py-1 rounded-lg bg-void border border-violet-500/40 text-violet-200">High Score: {highScore}</span>
          </div>
          <div className="flex justify-center gap-2">
            <button type="button" onClick={start} className="btn btn-primary cursor-pointer">⚡ Run Again</button>
            <button type="button" onClick={onExit} className="btn cursor-pointer">Back to Repair</button>
          </div>
        </div>
      )}
    </div>
  );
}
