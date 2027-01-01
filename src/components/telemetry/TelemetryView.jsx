import React, { useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { mqttStore, mqttActions } from '../../store/mqttStore.js';
import { settingsStore } from '../../services/settings.js';
import { validateMqttUrl } from '../../services/mqttClient.js';
import { vaultActions } from '../../store/vaultStore.js';
import { TelemetryCard } from './TelemetryCard.jsx';

const STATUS_STYLE = {
  connected: 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300',
  connecting: 'bg-amber-500/15 border-amber-500/45 text-amber-200',
  reconnecting: 'bg-amber-500/15 border-amber-500/45 text-amber-200',
  error: 'bg-rose-500/15 border-rose-500/45 text-rose-200',
  disconnected: 'bg-slate-800 border-slate-700 text-slate-300',
};

export function TelemetryView() {
  const status = useStore(mqttStore, (s) => s.status);
  const error = useStore(mqttStore, (s) => s.error);
  const telemetryByTopic = useStore(mqttStore, (s) => s.telemetryByTopic);
  const messageLog = useStore(mqttStore, (s) => s.messageLog);
  const publishHistory = useStore(mqttStore, (s) => s.publishHistory);
  const demoStreaming = useStore(mqttStore, (s) => s.demoStreaming);
  const isRecording = useStore(mqttStore, (s) => s.isRecording);
  const recordedCount = useStore(mqttStore, (s) => s.recordedCount);
  const mqttCfg = useStore(settingsStore, (s) => s.mqtt);

  const [newTopic, setNewTopic] = useState('');
  const [cmdTopic, setCmdTopic] = useState('esp32/cmd');
  const [cmdPayload, setCmdPayload] = useState('{"action":"status"}');
  const [cmdReason, setCmdReason] = useState('Manual diagnostics check');
  const [logTab, setLogTab] = useState('audit');

  const urlCheck = validateMqttUrl(mqttCfg.url);
  const cards = Object.values(telemetryByTopic).sort((a, b) => b.updatedAt - a.updatedAt);
  const isBrokerActive = status === 'connected' || status === 'connecting' || status === 'reconnecting';

  const handlePropose = (e) => {
    e.preventDefault();
    mqttActions.proposePublish({ topic: cmdTopic, payload: cmdPayload, reason: cmdReason, source: 'manual' });
  };

  return (
    <div className="h-full overflow-y-auto p-4 space-y-4">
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
                  <div className="text-slate-500">{h.source.toUpperCase()} • {new Date(h.ts).toLocaleTimeString()}</div>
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
    </div>
  );
}
