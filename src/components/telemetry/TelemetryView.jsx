import React, { useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { mqttStore, mqttActions } from '../../store/mqttStore.js';
import { settingsStore } from '../../services/settings.js';
import { validateMqttUrl } from '../../services/mqttClient.js';
import { vaultActions } from '../../store/vaultStore.js';
import { HARDWARE_ESTOP_DISCLAIMER, SAFETY_PROFILES } from '../../lib/hardwareSafety.js';
import { TelemetryCard } from './TelemetryCard.jsx';
import { TelemetryReplayBar } from './TelemetryReplayBar.jsx';
import { ProtocolContractPanel } from './ProtocolContractPanel.jsx';
import { TrustedMacrosPanel } from './TrustedMacrosPanel.jsx';
import { UsbSerialPanel } from './UsbSerialPanel.jsx';
import { MotionGearboxPanel } from './MotionGearboxPanel.jsx';
import { WorkshopBenchPanel } from './WorkshopBenchPanel.jsx';

const STATUS_STYLE = {
  connected: 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300',
  connecting: 'bg-amber-500/15 border-amber-500/45 text-amber-200',
  reconnecting: 'bg-amber-500/15 border-amber-500/45 text-amber-200',
  error: 'bg-rose-500/15 border-rose-500/45 text-rose-200',
  disconnected: 'bg-slate-800 border-slate-700 text-slate-300',
};

function LatencySparkline({ values = [] }) {
  if (!values || values.length < 2) {
    return <div className="h-8 flex items-center text-[10px] font-mono text-slate-500">Awaiting heartbeat RTT samples…</div>;
  }
  const min = Math.min(...values);
  const max = Math.max(...values, min + 1);
  const w = 220;
  const h = 32;
  const pts = values
    .map((v, i) => `${((i / Math.max(1, values.length - 1)) * w).toFixed(1)},${(h - 3 - ((v - min) / (max - min)) * (h - 6)).toFixed(1)}`)
    .join(' ');
  return (
    <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
      <polyline fill="none" stroke="#22d3ee" strokeWidth="1.6" points={pts} />
    </svg>
  );
}

export function TelemetryView() {
  const status = useStore(mqttStore, (s) => s.status);
  const error = useStore(mqttStore, (s) => s.error);
  const telemetryByTopic = useStore(mqttStore, (s) => s.telemetryByTopic);
  const messageLog = useStore(mqttStore, (s) => s.messageLog);
  const publishHistory = useStore(mqttStore, (s) => s.publishHistory);
  const demoStreaming = useStore(mqttStore, (s) => s.demoStreaming);
  const isRecording = useStore(mqttStore, (s) => s.isRecording);
  const recordedCount = useStore(mqttStore, (s) => s.recordedCount);
  const safetyProfile = useStore(mqttStore, (s) => s.safetyProfile);
  const halted = useStore(mqttStore, (s) => s.halted);
  const haltReason = useStore(mqttStore, (s) => s.haltReason);
  const armed = useStore(mqttStore, (s) => s.armed);
  const watchdog = useStore(mqttStore, (s) => s.watchdog);
  const mqttCfg = useStore(settingsStore, (s) => s.mqtt);

  const [subTab, setSubTab] = useState('mqtt'); // 'mqtt' | 'serial' | 'motion' | 'workshop'
  const [newTopic, setNewTopic] = useState('');
  const [cmdTopic, setCmdTopic] = useState('esp32/cmd');
  const [cmdPayload, setCmdPayload] = useState('{"action":"status"}');
  const [cmdReason, setCmdReason] = useState('Manual diagnostics check');
  const [logTab, setLogTab] = useState('audit');

  const urlCheck = validateMqttUrl(mqttCfg.url);
  const cards = Object.values(telemetryByTopic).sort((a, b) => b.updatedAt - a.updatedAt);
  const isBrokerActive = status === 'connected' || status === 'connecting' || status === 'reconnecting';
  const activeProfile = SAFETY_PROFILES[safetyProfile] || SAFETY_PROFILES.sim_only;

  const handlePropose = (e) => {
    e.preventDefault();
    mqttActions.proposePublish({ topic: cmdTopic, payload: cmdPayload, reason: cmdReason, source: 'manual' });
  };

  return (
    <div className="h-full overflow-y-auto p-3 sm:p-4 space-y-4">
      {/* Sub-navigation across Hardware Bench modules */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
        <div className="flex flex-wrap gap-1.5">
          {[
            ['mqtt', '📡 MQTT Bridge'],
            ['serial', '🔌 USB Serial'],
            ['motion', '⚙ Motion & Gearbox'],
            ['workshop', '🧰 Workshop Bench'],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-mono border cursor-pointer ${subTab === id ? 'chip-active' : 'bg-void border-slate-800 text-slate-400 hover:text-white'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => vaultActions.setModal('code-pad')} className="btn !py-1 !text-[11px] cursor-pointer">
          &lt;/&gt; Code Pad
        </button>
      </div>

      {subTab === 'serial' && <UsbSerialPanel />}
      {subTab === 'motion' && <MotionGearboxPanel />}
      {subTab === 'workshop' && <WorkshopBenchPanel />}
      {subTab === 'mqtt' && (
      <>
      {/* Safety Disclaimer & Profiles + Emergency Kill Switch */}
      <div className={`glass rounded-2xl p-3.5 border space-y-3 ${halted || watchdog.locked ? 'border-rose-500/70 bg-rose-950/25' : 'border-amber-500/35'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono">
          <span className="text-amber-200 font-bold">⚠ {HARDWARE_ESTOP_DISCLAIMER}</span>
          <span className="text-slate-400">Global kill switch: <code>Shift+Esc</code>{armed ? ' • Esc (armed)' : ''}</span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="hud-label mr-1">Profile</span>
            {Object.values(SAFETY_PROFILES).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => mqttActions.setSafetyProfile(p.id)}
                title={p.description}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-mono border cursor-pointer ${
                  safetyProfile === p.id ? 'chip-active' : 'bg-void border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => mqttActions.setArmed(!armed)}
              className={`btn !py-1 !text-[10px] cursor-pointer ${
                armed
                  ? '!border-amber-400 !bg-amber-500/25 !text-amber-100 font-bold'
                  : ''
              }`}
            >
              {armed ? '◉ ARMED (Esc=HALT)' : '◌ Arm Motion'}
            </button>

            {halted && (
              <button
                type="button"
                onClick={() => mqttActions.resetHaltLatch()}
                className="btn !py-1 !text-[10px] !border-cyan-400/50 !text-cyan-200 cursor-pointer"
              >
                Reset HALT Latch
              </button>
            )}

            <button
              type="button"
              onClick={() => mqttActions.triggerEmergencyHalt('Telemetry EMERGENCY HALT button')}
              title={HARDWARE_ESTOP_DISCLAIMER}
              className="btn !py-1.5 !px-3 !text-[11px] font-extrabold !bg-rose-600 hover:!bg-rose-500 !border-rose-400 !text-white cursor-pointer"
            >
              ■ EMERGENCY HALT
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
          <span>Active cap: {activeProfile.description}</span>
          {halted && <span className="text-rose-300 font-bold">LATCHED: {haltReason || 'Emergency HALT'}</span>}
        </div>
      </div>

      {/* Connection Bar */}
      <div className="glass rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`px-2.5 py-0.5 rounded-lg text-[10px] font-mono border uppercase ${STATUS_STYLE[status] || STATUS_STYLE.disconnected}`}>
              {status}
            </span>
            {demoStreaming && (
              <span className="px-2 py-0.5 rounded-lg text-[10px] font-mono border bg-cyan-500/15 border-cyan-400/50 text-cyan-200 flex items-center gap-1 shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
                DEMO 2Hz
              </span>
            )}
            <span className="text-xs font-mono text-slate-300 truncate">
              {mqttCfg.url || (demoStreaming ? 'Simulated ESP32 Telemetry (local)' : 'No broker URL configured')}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {isBrokerActive ? (
              <button type="button" onClick={() => mqttActions.disconnect()} className="btn btn-danger cursor-pointer">Disconnect</button>
            ) : (
              <button type="button" onClick={() => mqttActions.connect()} className="btn btn-primary cursor-pointer">Connect wss://</button>
            )}
            <button
              type="button"
              disabled={isBrokerActive && !demoStreaming}
              onClick={() => mqttActions.toggleDemoStream()}
              className={`btn cursor-pointer ${demoStreaming ? '!border-cyan-400/60 !bg-cyan-500/15 !text-cyan-200' : ''}`}
            >
              {demoStreaming ? 'Stop Demo' : 'Demo Stream'}
            </button>
            {isRecording ? (
              <button
                type="button"
                onClick={() => mqttActions.stopAndExportCsv()}
                className="btn btn-danger cursor-pointer flex items-center gap-1.5"
              >
                <span className="w-2 h-2 rounded-full bg-rose-400 animate-pulse" />
                ■ Stop &amp; Export CSV ({recordedCount})
              </button>
            ) : (
              <button
                type="button"
                onClick={() => mqttActions.startRecording()}
                className="btn cursor-pointer"
              >
                ● Record CSV
              </button>
            )}
            <button type="button" onClick={() => vaultActions.setModal('settings')} className="btn cursor-pointer">Broker Settings</button>
            {cards.length > 0 && (
              <button type="button" onClick={() => mqttActions.clearTelemetry()} className="btn cursor-pointer">Clear</button>
            )}
          </div>
        </div>

        {(urlCheck.level === 'error' || urlCheck.level === 'warn') && (
          <div className={`p-2.5 rounded-xl border text-[11px] font-mono ${
            urlCheck.level === 'error'
              ? 'bg-rose-950/50 border-rose-500/50 text-rose-200'
              : 'bg-amber-950/50 border-amber-500/50 text-amber-200'
          }`}>
            ⚠ {urlCheck.warning}
          </div>
        )}

        {error && urlCheck.level !== 'error' && (
          <div className="p-2.5 rounded-xl bg-rose-950/50 border border-rose-500/45 text-[11px] font-mono text-rose-200">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          {mqttCfg.topics.map((t) => (
            <span key={t} className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-void border border-cyan-500/35 text-[11px] font-mono text-cyan-200">
              <span>{t}</span>
              <button type="button" onClick={() => mqttActions.removeTopic(t)} className="text-slate-500 hover:text-rose-400 cursor-pointer">×</button>
            </span>
          ))}
          <form onSubmit={(e) => { e.preventDefault(); mqttActions.addTopic(newTopic); setNewTopic(''); }} className="flex gap-1">
            <input
              value={newTopic}
              onChange={(e) => setNewTopic(e.target.value)}
              placeholder="+ subscribe topic"
              className="input-hud !w-40 !py-1 !text-[11px] font-mono"
            />
            <button type="submit" className="btn !py-1 !text-[10px] cursor-pointer">Sub</button>
          </form>
        </div>
      </div>

      {/* Heartbeat Watchdog & Latency Sparkline */}
      <div className={`glass rounded-2xl p-4 space-y-2.5 border ${watchdog.locked ? 'border-rose-500/60 bg-rose-950/20' : 'border-slate-800'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="hud-label">Heartbeat Watchdog</span>
            {watchdog.locked ? (
              <span className="px-2 py-0.5 rounded bg-rose-500/20 border border-rose-400/60 text-[10px] font-mono font-bold text-rose-200">
                LOCKED (WATCHDOG TRIPPED)
              </span>
            ) : (
              <span className={`px-2 py-0.5 rounded border text-[10px] font-mono ${watchdog.enabled ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-void border-slate-800 text-slate-400'}`}>
                {watchdog.enabled ? `ACTIVE • missed ${watchdog.missedCount}/2` : 'OFF'}
              </span>
            )}
            {watchdog.lastRttMs !== null && (
              <span className="text-xs font-mono text-cyan-300 font-bold">{watchdog.lastRttMs} ms RTT</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
            <label className="flex items-center gap-1 text-slate-400">
              <span>Interval (ms)</span>
              <input
                type="number"
                min={500}
                max={30000}
                step={250}
                value={watchdog.intervalMs}
                onChange={(e) => mqttActions.setWatchdogInterval(e.target.value)}
                className="input-hud !w-20 !py-0.5 !px-1.5 !text-[10px] font-mono"
              />
            </label>
            <button
              type="button"
              onClick={() => (watchdog.enabled ? mqttActions.stopWatchdog() : mqttActions.startWatchdog())}
              className={`btn !py-1 !text-[10px] cursor-pointer ${watchdog.enabled ? 'chip-active' : ''}`}
            >
              {watchdog.enabled ? 'Disable' : 'Enable'}
            </button>
            <button
              type="button"
              onClick={() => mqttActions.simulateHeartbeatAck(12 + Math.round(Math.random() * 24))}
              className="btn !py-1 !text-[10px] cursor-pointer"
              title="Record a simulated heartbeat pong ACK for local testing"
            >
              Test ACK
            </button>
            {watchdog.locked && (
              <button
                type="button"
                onClick={() => mqttActions.rearmWatchdog()}
                disabled={!watchdog.recovered}
                className="btn btn-gold !py-1 !text-[10px] cursor-pointer disabled:opacity-40"
              >
                Manual Re-Arm
              </button>
            )}
          </div>
        </div>
        <LatencySparkline values={watchdog.rttHistory} />
      </div>

      {/* Black-Box Replay Scrubber */}
      <TelemetryReplayBar />

      {/* Live Telemetry Cards */}
      {cards.length === 0 ? (
        <div className="glass hud-corners rounded-2xl p-8 text-center space-y-3">
          <div className="text-2xl">📡</div>
          <h3 className="text-base font-bold text-white">Awaiting ESP32 / Sensor Telemetry</h3>
          <p className="text-xs text-slate-400 max-w-lg mx-auto leading-relaxed">
            Configure a TLS WebSocket broker (<code className="text-cyan-300">wss://&lt;host&gt;:8884/mqtt</code> — HiveMQ Cloud, EMQX Cloud, or TLS Mosquitto) in Settings. Incoming JSON payloads like{' '}
            <code className="text-violet-300">{`{"temp_c":34.2,"voltage":11.8,"rpm":4200}`}</code> auto-render live cards with sparklines.
          </p>
          <div className="pt-1">
            <button
              type="button"
              onClick={() => mqttActions.startDemoStream()}
              className="btn !border-cyan-400/50 !text-cyan-200 bg-cyan-500/10 hover:bg-cyan-500/20 cursor-pointer"
            >
              Start 2 Hz Demo Stream
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-3">
          {cards.map((entry) => <TelemetryCard key={entry.topic} entry={entry} />)}
        </div>
      )}

      {/* ESP32 <-> Web Protocol Contract Generator */}
      <ProtocolContractPanel />

      {/* Trusted Macros Allowlist (localStorage only) */}
      <TrustedMacrosPanel />

      {/* Bottom Split: Command Proposer + Audit/Stream */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={handlePropose} className="glass rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <span className="hud-label !text-amber-300">Safety-Gated Control</span>
              <h3 className="text-sm font-bold text-white">Manual Command Proposer</h3>
            </div>
            <span className="text-[10px] font-mono text-slate-400">Requires [CONFIRM]</span>
          </div>
          <div>
            <label className="hud-label block mb-1">Topic</label>
            <input required value={cmdTopic} onChange={(e) => setCmdTopic(e.target.value)} className="input-hud font-mono text-xs" />
          </div>
          <div>
            <label className="hud-label block mb-1">Payload</label>
            <textarea rows={2} value={cmdPayload} onChange={(e) => setCmdPayload(e.target.value)} className="input-hud font-mono text-xs" />
          </div>
          <div>
            <label className="hud-label block mb-1">Reason</label>
            <input value={cmdReason} onChange={(e) => setCmdReason(e.target.value)} className="input-hud text-xs" />
          </div>
          <button type="submit" className="btn btn-gold w-full !py-2 font-bold cursor-pointer">
            Propose via Safety Gate
          </button>
        </form>

        <div className="glass rounded-2xl p-4 flex flex-col gap-3 min-h-60 max-h-80">
          <div className="flex items-center justify-between gap-2">
            <div className="flex gap-1 bg-void p-0.5 rounded-lg border border-slate-800">
              <button type="button" onClick={() => setLogTab('audit')} className={`px-2.5 py-1 rounded-md text-[10px] font-mono cursor-pointer ${logTab === 'audit' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}>
                Safety Audit ({publishHistory.length})
              </button>
              <button type="button" onClick={() => setLogTab('stream')} className={`px-2.5 py-1 rounded-md text-[10px] font-mono cursor-pointer ${logTab === 'stream' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}>
                Raw Stream ({messageLog.length})
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 font-mono text-[10px]">
            {logTab === 'audit' ? (
              publishHistory.length === 0 ? (
                <p className="text-slate-500 py-4 text-center">No commands proposed yet.</p>
              ) : publishHistory.map((h) => (
                <div key={h.id} className="p-2 rounded-lg bg-void border border-slate-800 space-y-0.5">
                  <div className="flex justify-between">
                    <span className="text-cyan-300 font-bold truncate">{h.topic}</span>
                    <span className={h.outcome === 'CONFIRMED' ? 'text-emerald-300' : h.outcome === 'ABORTED' ? 'text-amber-300' : 'text-rose-300'}>
                      {h.outcome}
                    </span>
                  </div>
                  <div className="text-slate-300 truncate">{h.payload}</div>
                  <div className="text-slate-500">{String(h.source || 'SYS').toUpperCase()} • {new Date(h.ts).toLocaleTimeString()}</div>
                </div>
              ))
            ) : (
              messageLog.length === 0 ? (
                <p className="text-slate-500 py-4 text-center">No incoming messages yet.</p>
              ) : messageLog.map((m) => (
                <div key={m.id} className="p-1.5 rounded bg-void border border-slate-800/80 flex gap-2">
                  <span className="text-slate-500 shrink-0">{new Date(m.ts).toLocaleTimeString()}</span>
                  <span className="text-cyan-300 shrink-0">{m.topic}</span>
                  <span className="text-slate-200 truncate">{m.raw}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
      </>
      )}
    </div>
  );
}
