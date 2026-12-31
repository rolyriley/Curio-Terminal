import React from 'react';
import { useStore } from '../../store/createStore.js';
import { mqttStore, mqttActions } from '../../store/mqttStore.js';

function formatPayload(raw) {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return String(raw ?? '');
  }
}

export function SafetyGateModal() {
  const pending = useStore(mqttStore, (s) => s.pendingPublish);
  const status = useStore(mqttStore, (s) => s.status);

  if (!pending) return null;
  const connected = status === 'connected';

  return (
    <div className="fixed inset-0 z-[80] bg-black/82 backdrop-blur-md flex items-center justify-center p-4">
      <div className="glass-strong hud-corners-gold rounded-lg w-full max-w-lg border border-[#f5c451]/75 alarm-pulse p-5 space-y-4 animate-in">
        <div className="flex items-start justify-between gap-3 border-b border-[#f5c451]/25 pb-3">
          <div className="space-y-1">
            <div className="text-[10px] font-mono font-bold tracking-[0.14em] text-[#f5c451] uppercase">
              ⚠ Hardware Safety Gate // Manual Authorization Required
            </div>
            <h2 className="text-base font-bold text-white">Approve Physical MQTT Publish?</h2>
          </div>
          <span className={`px-2 py-0.5 rounded-sm text-[10px] font-mono tabular-nums border shrink-0 uppercase tracking-wider ${
            connected
              ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
              : 'bg-rose-500/15 border-rose-500/45 text-rose-200'
          }`}>
            {connected ? 'BROKER ONLINE' : 'BROKER OFFLINE'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
          <span className={`px-2 py-0.5 rounded-sm border ${
            pending.source === 'herta'
              ? 'bg-[#130f24] border-[#f5c451]/45 text-[#f5c451]'
              : 'bg-panel border-cyan-400/35 text-cyan-200'
          }`}>
            {pending.source === 'herta' ? 'SOURCE: THE HERTA PROPOSAL' : 'SOURCE: OPERATOR MANUAL PROPOSAL'}
          </span>
          <span className="text-slate-500">Auto-execution is permanently disabled.</span>
        </div>

        <div className="space-y-2.5">
          <div className="p-3 rounded-md bg-void border border-cyan-400/35">
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 mb-0.5">Exact Topic</div>
            <div className="text-sm font-mono font-bold text-[#00f0ff] break-all">{pending.topic}</div>
          </div>

          <div className="p-3 rounded-md bg-void border border-slate-400/20">
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 mb-0.5">Exact Payload</div>
            <pre className="text-xs font-mono tabular-nums text-slate-100 whitespace-pre-wrap break-all max-h-40 overflow-y-auto">
              {formatPayload(pending.payload)}
            </pre>
          </div>

          <div className="p-3 rounded-md bg-[#1a1508]/75 border border-[#f5c451]/35">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#f5c451] mb-0.5">Reason / Justification</div>
            <p className="text-xs text-amber-100/95 leading-relaxed">{pending.reason}</p>
          </div>
        </div>

        {!connected && (
          <p className="text-[11px] font-mono text-rose-200 bg-rose-950/50 border border-rose-500/40 rounded-md p-2">
            Connect to a secure wss:// broker in Hardware Telemetry before transmitting.
          </p>
        )}

        <div className="grid grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            onClick={() => mqttActions.abortPendingPublish()}
            className="btn btn-danger !py-2.5 text-xs font-bold tracking-wider cursor-pointer"
          >
            [ ABORT ]
          </button>
          <button
            type="button"
            disabled={!connected}
            onClick={() => mqttActions.confirmPendingPublish()}
            className="btn btn-gold !py-2.5 text-xs font-bold tracking-wider cursor-pointer disabled:opacity-40"
          >
            [ CONFIRM &amp; TRANSMIT ]
          </button>
        </div>
      </div>
    </div>
  );
}
