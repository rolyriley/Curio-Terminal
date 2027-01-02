import React, { useEffect, useRef, useState } from 'react';
import { parseSerialPlotterLine, buildSerialCsv } from '../../lib/serialParser.js';
import { vaultActions } from '../../store/vaultStore.js';

const BAUD_RATES = [9600, 57600, 115200, 921600];
const PLOT_COLORS = ['#22d3ee', '#a78bfa', '#34d399', '#fbbf24', '#fb7185', '#60a5fa'];

export function UsbSerialPanel() {
  const supported = typeof navigator !== 'undefined' && Boolean(navigator.serial);
  const [baud, setBaud] = useState(115200);
  const [connected, setConnected] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [txLine, setTxLine] = useState('');
  const [logs, setLogs] = useState([]);
  const [series, setSeries] = useState({}); // key -> number[]

  const portRef = useRef(null);
  const readerRef = useRef(null);
  const canvasRef = useRef(null);
  const simRef = useRef(null);
  const tickRef = useRef(0);

  const pushLine = (raw) => {
    const clean = String(raw || '').trim();
    if (!clean) return;
    const ts = new Date().toLocaleTimeString();
    const values = parseSerialPlotterLine(clean);
    setLogs((prev) => [...prev.slice(-199), { ts, raw: clean, values }]);
    if (values) {
      setSeries((prev) => {
        const next = { ...prev };
        for (const [k, v] of Object.entries(values)) {
          next[k] = [...(next[k] || []).slice(-119), v];
        }
        return next;
      });
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = canvas.width;
    const H = canvas.height;
    ctx.fillStyle = '#09090f';
    ctx.fillRect(0, 0, W, H);
    // Grid
    ctx.strokeStyle = 'rgba(139,92,246,0.16)';
    ctx.lineWidth = 1;
    for (let y = 0; y <= H; y += H / 4) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    const keys = Object.keys(series);
    if (keys.length === 0) {
      ctx.fillStyle = '#64748b';
      ctx.font = '12px monospace';
      ctx.fillText('Awaiting key:val or JSON numeric lines…', 14, H / 2);
      return;
    }
    let min = Infinity;
    let max = -Infinity;
    keys.forEach((k) => {
      series[k].forEach((v) => {
        if (v < min) min = v;
        if (v > max) max = v;
      });
    });
    if (!Number.isFinite(min) || !Number.isFinite(max)) return;
    if (Math.abs(max - min) < 1e-6) { min -= 1; max += 1; }
    keys.forEach((k, idx) => {
      const pts = series[k];
      if (pts.length < 2) return;
      ctx.strokeStyle = PLOT_COLORS[idx % PLOT_COLORS.length];
      ctx.lineWidth = 2;
      ctx.beginPath();
      pts.forEach((v, i) => {
        const x = (i / Math.max(1, 119)) * W;
        const y = H - 10 - ((v - min) / (max - min)) * (H - 20);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    });
    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px monospace';
    ctx.fillText(`min ${min.toFixed(2)}`, 6, H - 4);
    ctx.fillText(`max ${max.toFixed(2)}`, 6, 12);
  }, [series]);

  useEffect(() => () => {
    if (simRef.current) clearInterval(simRef.current);
  }, []);

  const connectSerial = async () => {
    if (!supported) return;
    try {
      const port = await navigator.serial.requestPort();
      await port.open({ baudRate: baud });
      portRef.current = port;
      setConnected(true);
      vaultActions.toast(`Web Serial connected (${baud} baud).`, 'success');
      const decoder = new TextDecoderStream();
      port.readable.pipeTo(decoder.writable).catch(() => {});
      const reader = decoder.readable.getReader();
      readerRef.current = reader;
      let buf = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        const lines = buf.split(/\r?\n/);
        buf = lines.pop() || '';
        lines.forEach(pushLine);
      }
    } catch (err) {
      vaultActions.toast(err?.message || 'Serial connection closed/failed.', 'warn');
    } finally {
      setConnected(false);
    }
  };

  const disconnectSerial = async () => {
    try {
      await readerRef.current?.cancel();
      await portRef.current?.close();
    } catch { /* ignore */ }
    readerRef.current = null;
    portRef.current = null;
    setConnected(false);
  };

  const sendLine = async (e) => {
    e.preventDefault();
    if (!txLine.trim()) return;
    if (simulating) {
      pushLine(`ECHO:${txLine.trim()}`);
      setTxLine('');
      return;
    }
    if (!portRef.current?.writable) {
      return vaultActions.toast('Connect a USB serial port first.', 'warn');
    }
    try {
      const writer = portRef.current.writable.getWriter();
      await writer.write(new TextEncoder().encode(`${txLine}\n`));
      writer.releaseLock();
      pushLine(`> ${txLine}`);
      setTxLine('');
    } catch (err) {
      vaultActions.toast(err?.message || 'Send failed.', 'error');
    }
  };

  const toggleSim = () => {
    if (simulating) {
      clearInterval(simRef.current);
      simRef.current = null;
      setSimulating(false);
      return;
    }
    setSimulating(true);
    simRef.current = setInterval(() => {
      const t = tickRef.current++ * 0.25;
      const target = Math.sin(t) * 45;
      const actual = Math.sin(t - 0.18) * 43 + (Math.random() - 0.5) * 2;
      pushLine(`target:${target.toFixed(2)},actual:${actual.toFixed(2)}`);
    }, 150);
  };

  const exportCsv = () => {
    const csv = buildSerialCsv(logs);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `curio-serial-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3">
      {!supported && (
        <div className="p-3 rounded-xl bg-amber-950/45 border border-amber-500/45 text-xs font-mono text-amber-200">
          Web Serial API is unavailable in this browser (use Chrome / Edge desktop over HTTPS or localhost). You can still test the waveform plotter with <strong>Simulate Stream</strong>.
        </div>
      )}

      <div className="glass rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <select value={baud} onChange={(e) => setBaud(Number(e.target.value))} className="input-hud !w-28 !py-1.5 text-xs font-mono">
            {BAUD_RATES.map((b) => <option key={b} value={b}>{b} baud</option>)}
          </select>
          {connected ? (
            <button type="button" onClick={disconnectSerial} className="btn btn-danger !text-xs cursor-pointer">Disconnect</button>
          ) : (
            <button type="button" disabled={!supported} onClick={connectSerial} className="btn btn-primary !text-xs cursor-pointer">Connect USB</button>
          )}
          <button type="button" onClick={toggleSim} className={`btn !text-xs cursor-pointer ${simulating ? 'chip-active' : ''}`}>
            {simulating ? '■ Stop Sim' : '▶ Simulate Stream'}
          </button>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={exportCsv} disabled={logs.length === 0} className="btn !text-xs cursor-pointer">Export CSV</button>
          <button type="button" onClick={() => { setLogs([]); setSeries({}); }} className="btn !text-xs cursor-pointer">Clear</button>
        </div>
      </div>

      {/* Live Canvas Waveform Plotter */}
      <div className="glass rounded-2xl p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
          <span className="text-cyan-300 font-bold">Live Waveform Plotter</span>
          <div className="flex flex-wrap gap-2">
            {Object.keys(series).map((k, idx) => (
              <span key={k} className="flex items-center gap-1 text-slate-300">
                <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ background: PLOT_COLORS[idx % PLOT_COLORS.length] }} />
                {k}: {series[k][series[k].length - 1]?.toFixed?.(2)}
              </span>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto max-w-full">
          <canvas ref={canvasRef} width={720} height={190} className="w-full max-w-full h-44 rounded-xl border border-slate-800 bg-void" />
        </div>
      </div>

      {/* Timestamped Console & TX Box */}
      <div className="glass rounded-2xl p-3 space-y-2">
        <div className="h-48 overflow-y-auto rounded-xl bg-void border border-slate-800 p-2 font-mono text-[11px] space-y-0.5">
          {logs.length === 0 ? (
            <div className="text-slate-500">Serial console idle. Supports <code>key:val,k2:v2</code> and JSON lines.</div>
          ) : logs.map((l, i) => (
            <div key={i} className="text-slate-200 break-all">
              <span className="text-slate-500 mr-2">{l.ts}</span>
              <span>{l.raw}</span>
            </div>
          ))}
        </div>
        <form onSubmit={sendLine} className="flex gap-2">
          <input
            value={txLine}
            onChange={(e) => setTxLine(e.target.value)}
            placeholder="Send command line (newline appended)..."
            className="input-hud font-mono text-xs flex-1"
          />
          <button type="submit" className="btn btn-primary !text-xs cursor-pointer">Send</button>
        </form>
      </div>
    </div>
  );
}
