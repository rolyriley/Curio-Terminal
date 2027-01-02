import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { timerStore, timerActions, formatMMSS } from '../../store/timerStore.js';
import { focusStore } from '../../store/focusStore.js';
import { objectivesStore, objectivesActions } from '../../store/objectivesStore.js';
import { mqttStore } from '../../store/mqttStore.js';
import { settingsStore } from '../../services/settings.js';
import { gcalStore, listEvents } from '../../services/googleCalendar.js';
import { publishDeckState } from '../../services/mqttClient.js';
import { computeFocusStats } from '../../lib/focusStats.js';
import { isCurioDue } from '../../lib/sm2.js';
import { STARTER_FORMULAS } from '../../lib/starterFormulas.js';
import { RichMathText } from '../common/RichMathText.js';
import { buildDeckStatePayload, createDeckPublisher } from '../../lib/deckBridge.js';

export function CurioDeckView() {
  const timer = useStore(timerStore);
  const curios = useStore(vaultStore, (s) => s.curios);
  const focusSessions = useStore(focusStore, (s) => s.sessions);
  const objectives = useStore(objectivesStore, (s) => s.items);
  const mqtt = useStore(mqttStore);
  const settings = useStore(settingsStore);
  const gcal = useStore(gcalStore);

  const [nightDim, setNightDim] = useState(false);
  const [wakeLockOn, setWakeLockOn] = useState(false);
  const [tile2Mode, setTile2Mode] = useState('repair'); // 'repair' | 'formula'
  const [cardIdx, setCardIdx] = useState(0);
  const [cardRevealed, setCardRevealed] = useState(false);
  const [nextEvent, setNextEvent] = useState(null);
  const [nowTick, setNowTick] = useState(Date.now());
  const wakeLockRef = useRef(null);
  const publisherRef = useRef(null);

  if (!publisherRef.current) {
    publisherRef.current = createDeckPublisher((topic, json) => {
      publishDeckState(json, topic);
    }, { throttleMs: 2500 });
  }

  const dueCurios = useMemo(() => curios.filter((c) => isCurioDue(c)), [curios]);
  const corruptedCount = useMemo(() => curios.filter((c) => c.drillable !== false && c.status !== 'repaired').length, [curios]);
  const focusStats = useMemo(() => computeFocusStats(focusSessions), [focusSessions]);

  const totalSec = Math.max(1, (timer.mode === 'exam' ? timer.examTotalMin : timer.focusMin || 25) * 60);
  const timerPct = Math.max(0, Math.min(100, Math.round(((totalSec - timer.remainingSec) / totalSec) * 100)));

  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  // Poll next Google Calendar event if connected
  useEffect(() => {
    if (!gcal.connected || gcal.expired) {
      setNextEvent(null);
      return undefined;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const nowIso = new Date().toISOString();
        const maxIso = new Date(Date.now() + 36 * 3600000).toISOString();
        const events = await listEvents({ timeMin: nowIso, timeMax: maxIso, maxResults: 5 });
        if (!cancelled) setNextEvent(events?.[0] || null);
      } catch {
        if (!cancelled) setNextEvent(null);
      }
    };
    load();
    const id = setInterval(load, 5 * 60000);
    return () => { cancelled = true; clearInterval(id); };
  }, [gcal.connected, gcal.expired]);

  // Throttled ESP32-S3 LED state bridge over MQTT (`curio/deck/state`)
  useEffect(() => {
    if (mqtt.status !== 'connected' || settings.deck?.mqttLedBridge === false) return;
    const payload = buildDeckStatePayload({
      timerMode: timer.mode,
      timerRunning: timer.running,
      timerPct,
      dueCount: dueCurios.length,
      corruptedCount,
      focusMinToday: focusStats.todayMinutes,
      mqttOk: mqtt.status === 'connected',
      watchdogOk: !mqtt.watchdog?.locked,
      halted: mqtt.halted,
      activeView: 'deck',
    });
    publisherRef.current?.send(payload);
  }, [timer.mode, timer.running, timerPct, dueCurios.length, corruptedCount, focusStats.todayMinutes, mqtt.status, mqtt.watchdog?.locked, mqtt.halted, settings.deck?.mqttLedBridge]);

  const toggleWakeLock = async () => {
    try {
      if (wakeLockOn) {
        await wakeLockRef.current?.release();
        wakeLockRef.current = null;
        setWakeLockOn(false);
        return;
      }
      if (!navigator.wakeLock?.request) {
        vaultActions.toast('Screen Wake Lock not supported on this browser.', 'warn');
        return;
      }
      wakeLockRef.current = await navigator.wakeLock.request('screen');
      setWakeLockOn(true);
      wakeLockRef.current.addEventListener('release', () => setWakeLockOn(false));
    } catch {
      vaultActions.toast('Could not acquire Wake Lock.', 'warn');
    }
  };

  useEffect(() => () => { wakeLockRef.current?.release?.().catch(() => {}); }, []);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen?.();
    } catch { /* ignore */ }
  };

  const exitDeck = () => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('deck');
      window.history.replaceState({}, '', url.pathname + url.search);
    } catch { /* ignore */ }
    vaultActions.exitDeck();
  };

  const activeCard = dueCurios[cardIdx % Math.max(1, dueCurios.length)] || curios[0] || null;
  const activeFormula = STARTER_FORMULAS[cardIdx % STARTER_FORMULAS.length];

  const eventCountdown = useMemo(() => {
    if (!nextEvent?.start) return null;
    const ms = new Date(nextEvent.start).getTime() - nowTick;
    if (!Number.isFinite(ms)) return null;
    if (ms <= 0) return 'NOW';
    const mins = Math.round(ms / 60000);
    if (mins < 60) return `in ${mins}m`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `in ${h}h ${m}m`;
  }, [nextEvent, nowTick]);

  return (
    <div className={`min-h-[100dvh] h-[100dvh] w-screen bg-void text-slate-100 p-3 sm:p-4 flex flex-col gap-3 overflow-auto ${nightDim ? 'brightness-[0.58] sepia-[0.25]' : ''}`}>
      {/* Minimal corner control bar */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
        <div className="flex items-center gap-2">
          <span className="text-cyan-300 font-extrabold tracking-widest">CURIO DECK</span>
          <span className="text-slate-500 hidden sm:inline">4:3 / 16:9 Kiosk Mode</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={toggleWakeLock} className={`btn !py-1 !text-[11px] cursor-pointer ${wakeLockOn ? 'chip-active' : ''}`}>
            {wakeLockOn ? '☀ Awake' : '○ Wake Lock'}
          </button>
          <button type="button" onClick={toggleFullscreen} className="btn !py-1 !text-[11px] cursor-pointer">⛶ Full</button>
          <button type="button" onClick={() => setNightDim((v) => !v)} className={`btn !py-1 !text-[11px] cursor-pointer ${nightDim ? 'chip-active' : ''}`}>
            🌙 Dim
          </button>
          <button type="button" onClick={exitDeck} className="btn btn-danger !py-1 !text-[11px] cursor-pointer">
            Exit Deck
          </button>
        </div>
      </div>

      {/* 4-Tile Kiosk Grid */}
      <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 grid-rows-4 md:grid-rows-2 gap-3 max-w-[1600px] w-full mx-auto">
        {/* Tile 1: Oversized Timer */}
        <section className="glass-strong hud-corners rounded-2xl p-4 sm:p-6 flex flex-col justify-between border border-cyan-500/35">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-cyan-300 font-bold uppercase">{timer.mode === 'exam' ? 'Exam Pace' : 'Focus Sprint'}</span>
            <span className="px-2 py-0.5 rounded-full bg-void border border-slate-700 text-emerald-300">
              {focusStats.todayMinutes}m today • {focusStats.dailyStreak}d streak
            </span>
          </div>
          <div className="text-center py-2">
            <div className="text-5xl sm:text-7xl font-extrabold font-mono tracking-tight text-white tabular-nums">
              {formatMMSS(timer.remainingSec)}
            </div>
            <div className="h-2.5 mt-3 rounded-full bg-void overflow-hidden border border-slate-800">
              <div className="h-full bg-gradient-to-r from-cyan-400 to-violet-500 transition-all" style={{ width: `${timerPct}%` }} />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button type="button" onClick={() => timerActions.toggleRunning()} className="btn btn-primary min-h-[46px] text-sm cursor-pointer">
              {timer.running ? '⏸ Pause' : '▶ Start'}
            </button>
            <button type="button" onClick={() => timerActions.reset()} className="btn min-h-[46px] text-sm cursor-pointer">
              ↺ Reset
            </button>
            <button
              type="button"
              onClick={() => timerActions.setMode(timer.mode === 'exam' ? 'pomodoro' : 'exam')}
              className="btn min-h-[46px] text-xs cursor-pointer"
            >
              ⇄ {timer.mode === 'exam' ? 'Sprint' : 'Exam'}
            </button>
          </div>
        </section>

        {/* Tile 2: Due Counter + Interactive Card / Formula Flipper */}
        <section className="glass-strong hud-corners rounded-2xl p-4 sm:p-6 flex flex-col justify-between border border-violet-500/35">
          <div className="flex items-center justify-between gap-2 text-xs font-mono">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-200 font-bold">
                Due {dueCurios.length}
              </span>
              <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-200">
                Corrupt {corruptedCount}
              </span>
            </div>
            <div className="flex gap-1">
              <button type="button" onClick={() => { setTile2Mode('repair'); setCardRevealed(false); }} className={`px-2 py-0.5 rounded border cursor-pointer ${tile2Mode === 'repair' ? 'chip-active' : 'border-slate-700 text-slate-400'}`}>Card</button>
              <button type="button" onClick={() => { setTile2Mode('formula'); setCardRevealed(false); }} className={`px-2 py-0.5 rounded border cursor-pointer ${tile2Mode === 'formula' ? 'chip-active' : 'border-slate-700 text-slate-400'}`}>Formula</button>
            </div>
          </div>

          <div
            role="button"
            tabIndex={0}
            onClick={() => setCardRevealed((v) => !v)}
            onKeyDown={(e) => { if (e.key === ' ') setCardRevealed((v) => !v); }}
            className="flex-1 my-3 p-4 rounded-xl bg-void border border-slate-800 flex flex-col items-center justify-center text-center cursor-pointer overflow-y-auto"
          >
            {tile2Mode === 'formula' ? (
              <div className="space-y-2">
                <div className="text-xs font-mono text-cyan-300">{activeFormula.subject} • {activeFormula.title}</div>
                <div className="text-base sm:text-xl text-white overflow-x-auto max-w-full">
                  <RichMathText text={`$$${activeFormula.latex}$$`} />
                </div>
              </div>
            ) : activeCard ? (
              <div className="space-y-2">
                <div className="text-lg sm:text-2xl font-extrabold text-white">{activeCard.title}</div>
                {cardRevealed ? (
                  <div className="text-sm font-mono text-cyan-100 max-w-full overflow-x-auto">
                    <RichMathText text={activeCard.examSpec || activeCard.lore || '—'} />
                  </div>
                ) : (
                  <div className="text-xs font-mono text-slate-400">Tap to reveal Exam Spec</div>
                )}
              </div>
            ) : (
              <div className="text-sm font-mono text-emerald-300">All caught up — zero due Curios!</div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setCardRevealed((v) => !v)} className="btn min-h-[44px] cursor-pointer">
              {cardRevealed ? 'Hide' : 'Reveal'}
            </button>
            <button type="button" onClick={() => { setCardIdx((i) => i + 1); setCardRevealed(false); }} className="btn btn-primary min-h-[44px] cursor-pointer">
              Next →
            </button>
          </div>
        </section>

        {/* Tile 3: Next Calendar Event + Daily 3 Objectives */}
        <section className="glass-strong hud-corners rounded-2xl p-4 sm:p-6 flex flex-col justify-between border border-emerald-500/30">
          <div className="space-y-2">
            <div className="text-xs font-mono font-bold text-emerald-300 uppercase">Next Calendar Event</div>
            {nextEvent ? (
              <div className="p-3 rounded-xl bg-void border border-emerald-500/35">
                <div className="text-base font-bold text-white truncate">{nextEvent.summary}</div>
                <div className="text-xs font-mono text-emerald-300 mt-0.5">
                  {eventCountdown} • {new Date(nextEvent.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </div>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-void border border-slate-800 text-xs font-mono text-slate-400">
                {gcal.connected ? 'No upcoming events in the next 36h.' : 'Calendar disconnected — connect in Settings.'}
              </div>
            )}
          </div>

          <div className="space-y-1.5 pt-3 border-t border-slate-800">
            <div className="text-[11px] font-mono text-slate-400 uppercase">Today&apos;s 3 Objectives</div>
            {(objectives || []).map((obj, idx) => (
              <label key={obj.id || idx} className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(obj.done)}
                  onChange={() => objectivesActions.toggleItem(idx)}
                  className="w-4 h-4 accent-emerald-400"
                />
                <span className={obj.done ? 'line-through text-slate-500 truncate' : 'text-slate-100 truncate'}>
                  {obj.text || 'Unset objective'}
                </span>
              </label>
            ))}
          </div>
        </section>

        {/* Tile 4: Hardware Heartbeat, Safety Profile & Active LLM */}
        <section className="glass-strong hud-corners rounded-2xl p-4 sm:p-6 flex flex-col justify-between border border-amber-500/30 font-mono">
          <div className="text-xs font-bold text-amber-300 uppercase">System Status &amp; Hardware Bridge</div>
          <div className="grid grid-cols-2 gap-2.5 my-2">
            <div className="p-3 rounded-xl bg-void border border-slate-800">
              <div className="text-[10px] text-slate-500">MQTT Link</div>
              <div className={`text-sm font-bold uppercase ${mqtt.status === 'connected' ? 'text-emerald-300' : 'text-slate-300'}`}>
                {mqtt.status}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-void border border-slate-800">
              <div className="text-[10px] text-slate-500">Watchdog</div>
              <div className={`text-sm font-bold ${mqtt.halted ? 'text-rose-300' : mqtt.watchdog?.locked ? 'text-amber-300' : 'text-emerald-300'}`}>
                {mqtt.halted ? 'HALTED' : mqtt.watchdog?.locked ? 'LOCKED' : 'GREEN'}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-void border border-slate-800">
              <div className="text-[10px] text-slate-500">Safety Profile</div>
              <div className="text-xs font-bold text-cyan-300 truncate">{mqtt.safetyProfile || 'sim_only'}</div>
            </div>
            <div className="p-3 rounded-xl bg-void border border-slate-800">
              <div className="text-[10px] text-slate-500">Active LLM</div>
              <div className="text-xs font-bold text-violet-200 truncate">{settings.geminiModel || 'gemini-helium'}</div>
            </div>
          </div>
          <div className="text-[10px] text-slate-400 flex justify-between">
            <span>LED Topic: <code>curio/deck/state</code></span>
            <span>{settings.deck?.mqttLedBridge === false ? 'Bridge OFF' : 'Bridge ON'}</span>
          </div>
        </section>
      </div>
    </div>
  );
}
