import React, { useEffect, useRef, useState } from 'react';
import {
  SKETCH_BG,
  SKETCH_COLORS,
  pushStroke,
  undoStroke,
  clearStrokes,
  hasVisibleInk,
  renderStrokesToCtx,
} from '../../lib/sketchCanvas.js';

export function SketchPad({ onSendToHerta, onClose, compact = false, title = 'Pen Scratchpad' }) {
  const [tool, setTool] = useState('pen');
  const [color, setColor] = useState(SKETCH_COLORS[0].hex);
  const [strokes, setStrokes] = useState([]);
  const [exporting, setExporting] = useState(false);

  const canvasRef = useRef(null);
  const containerRef = useRef(null);
  const activeStrokeRef = useRef(null);
  const strokesRef = useRef([]);
  strokesRef.current = strokes;

  const paint = (list = strokesRef.current) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    const w = canvas.width / dpr;
    const h = canvas.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderStrokesToCtx(ctx, list, w, h, { bg: SKETCH_BG });
  };

  useEffect(() => {
    const resize = () => {
      const canvas = canvasRef.current;
      const box = containerRef.current;
      if (!canvas || !box) return;
      const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
      const rect = box.getBoundingClientRect();
      const w = Math.max(240, Math.floor(rect.width));
      const h = compact ? 180 : 260;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      paint(strokesRef.current);
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compact]);

  useEffect(() => {
    paint(strokes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strokes]);

  const toNormPoint = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0, pressure: 0.5 };
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    const pressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5;
    return { x, y, pressure };
  };

  const handlePointerDown = (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* noop */ }
    const pt = toNormPoint(e);
    activeStrokeRef.current = { tool, color, points: [pt] };
    paint([...strokesRef.current, activeStrokeRef.current]);
  };

  const handlePointerMove = (e) => {
    if (!activeStrokeRef.current) return;
    e.preventDefault();
    const pt = toNormPoint(e);
    activeStrokeRef.current.points.push(pt);
    paint([...strokesRef.current, activeStrokeRef.current]);
  };

  const finishStroke = (e) => {
    if (!activeStrokeRef.current) return;
    try { e.currentTarget.releasePointerCapture?.(e.pointerId); } catch { /* noop */ }
    const finished = activeStrokeRef.current;
    activeStrokeRef.current = null;
    setStrokes((prev) => pushStroke(prev, finished));
  };

  const handleExport = () => {
    if (!hasVisibleInk(strokes) || exporting) return;
    setExporting(true);
    try {
      const outW = 960;
      const outH = compact ? 540 : 600;
      const off = document.createElement('canvas');
      off.width = outW;
      off.height = outH;
      const ctx = off.getContext('2d');
      renderStrokesToCtx(ctx, strokes, outW, outH, { bg: SKETCH_BG });
      const dataUrl = outW > 0 ? off.toDataURL('image/png') : '';
      const approxBytes = Math.round(((dataUrl.split(',')[1] || '').length * 3) / 4);
      const attachment = {
        id: `sketch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name: `sketch-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.png`,
        mimeType: 'image/png',
        dataUrl,
        width: outW,
        height: outH,
        sizeBytes: approxBytes,
      };
      onSendToHerta?.(attachment);
      setStrokes(clearStrokes());
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="rounded-xl bg-void/95 border border-violet-500/40 p-2.5 space-y-2 animate-in">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5">
          <span className="hud-label !text-[9px]">{title}</span>
          <div className="flex items-center gap-0.5 bg-abyss rounded-lg p-0.5 border border-slate-800">
            <button
              type="button"
              onClick={() => setTool('pen')}
              className={`px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer ${tool === 'pen' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}
            >
              Pen
            </button>
            <button
              type="button"
              onClick={() => setTool('eraser')}
              className={`px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer ${tool === 'eraser' ? 'chip-active border' : 'text-slate-400 border border-transparent'}`}
            >
              Eraser
            </button>
          </div>
          <div className="flex items-center gap-1">
            {SKETCH_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                title={c.label}
                aria-label={`${c.label} ink`}
                onClick={() => { setColor(c.hex); setTool('pen'); }}
                className={`w-4 h-4 rounded-full border cursor-pointer transition-transform ${
                  tool === 'pen' && color === c.hex ? 'scale-110 ring-1 ring-cyan-300 border-white' : 'border-slate-600'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={strokes.length === 0}
            onClick={() => setStrokes((prev) => undoStroke(prev))}
            className="btn !py-0.5 !px-1.5 !text-[10px] cursor-pointer"
          >
            Undo
          </button>
          <button
            type="button"
            disabled={strokes.length === 0}
            onClick={() => setStrokes(clearStrokes())}
            className="btn btn-danger !py-0.5 !px-1.5 !text-[10px] cursor-pointer"
          >
            Clear
          </button>
          {onClose && (
            <button type="button" onClick={onClose} aria-label="Close scratchpad" className="btn !py-0.5 !px-1.5 !text-[10px] cursor-pointer">
              ✕
            </button>
          )}
        </div>
      </div>

      <div ref={containerRef} className="w-full rounded-lg overflow-hidden border border-slate-700/80 bg-[#0b0d17]">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className="block w-full cursor-crosshair select-none"
          style={{ touchAction: 'none' }}
        />
      </div>

      <div className="flex items-center justify-between gap-2">
        <span className="text-[9px] font-mono text-slate-500">
          Stylus pressure supported • Exports solid dark PNG
        </span>
        <button
          type="button"
          disabled={!hasVisibleInk(strokes) || exporting}
          onClick={handleExport}
          className="btn btn-primary !py-1 !px-2.5 !text-[10px] cursor-pointer"
        >
          Send Sketch to Herta
        </button>
      </div>
    </div>
  );
}
