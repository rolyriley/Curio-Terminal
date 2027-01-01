import React from 'react';
import { useStore } from '../../store/createStore.js';
import { mqttStore, mqttActions } from '../../store/mqttStore.js';
import { HARDWARE_ESTOP_DISCLAIMER, getSafetyProfile } from '../../lib/hardwareSafety.js';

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
  const safetyProfile = useStore(mqttStore, (s) => s.safetyProfile);

  if (!pending) return null;
  const connected = status === 'connected';
  const profile = getSafetyProfile(safetyProfile);

  return (
    <div className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="glass-strong rounded-2xl w-full max-w-lg border-2 border-amber-400/80 alarm-pulse p-5 space-y-4 animate-in">
        <div className="flex items-start justify-between gap-3 border-b border-amber-500/30 pb-3">
          <div className="space-y-1">
            <div className="text-[11px] font-mono font-bold tracking-widest text-amber-300 uppercase">
              ⚠ Hardware Safety Gate // Manual Authorization Required
            </div>
            <h2 className="text-lg font-extrabold text-white">Approve Physical MQTT Publish?</h2>
          </div>
          <span className={`px-2 py-0.5 rounded text-[10px] font-mono border shrink-0 ${
            connected
              ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
              : 'bg-rose-500/20 border-rose-500/50 text-rose-200'
          }`}>
            {connected ? 'BROKER ONLINE' : 'BROKER OFFLINE'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono">
          <span className="px-2 py-0.5 rounded bg-violet-500/20 border border-violet-400/45 text-violet-200">
            {pending.source === 'herta' ? 'SOURCE: THE HERTA PROPOSAL' : 'SOURCE: OPERATOR MANUAL PROPOSAL'}
          </span>
          <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/40 text-cyan-200">
            PROFILE: {profile.label.toUpperCase()}
          </span>
          <span className="text-slate-400">Auto-execution is permanently disabled.</span>
        </div>

        <div className="space-y-2.5">
          <div className="p-3 rounded-xl bg-void border border-cyan-500/40">
            <div className="text-[10px] font-mono uppercase text-slate-400 mb-0.5">Exact Topic</div>
            <div className="text-sm font-mono font-bold text-cyan-300 break-all">{pending.topic}</div>
          </div>

          <div className="p-3 rounded-xl bg-void border border-slate-700">
            <div className="text-[10px] font-mono uppercase text-slate-400 mb-0.5">Exact Payload</div>
            <pre className="text-xs font-mono text-white whitespace-pre-wrap break-all max-h-40 overflow-y-auto">
              {formatPayload(pending.payload)}
            </pre>
          </div>

          <div className="p-3 rounded-xl bg-amber-950/25 border border-amber-500/35">
            <div className="text-[10px] font-mono uppercase text-amber-300 mb-0.5">Reason / Justification</div>
            <p className="text-xs text-amber-100 leading-relaxed">{pending.reason}</p>
          </div>
        </div>

        {!connected && (
          <p className="text-[11px] font-mono text-rose-200 bg-rose-950/50 border border-rose-500/45 rounded-lg p-2">
            Connect to a secure wss:// broker in Hardware Telemetry before transmitting.
          </p>
        )}

        <div className="grid grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            onClick={() => mqttActions.abortPendingPublish()}
            className="btn btn-danger !py-2.5 text-sm font-bold cursor-pointer"
          >
            [ ABORT ]
          </button>
          <button
            type="button"
            disabled={!connected}
            onClick={() => mqttActions.confirmPendingPublish()}
            className="btn !py-2.5 text-sm font-bold !bg-amber-500/25 hover:!bg-amber-500/40 !border-amber-400 !text-amber-100 cursor-pointer disabled:opacity-40"
          >
            [ CONFIRM &amp; TRANSMIT ]
          </button>
        </div>
        <p className="text-[10px] font-mono text-amber-200/80 text-center">
          {HARDWARE_ESTOP_DISCLAIMER}
        </p>
      </div>
    </div>
  );
}
