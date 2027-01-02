import React, { useEffect, useRef, useState } from 'react';
import {
  SKETCH_BG,
  SKETCH_PALETTE,
  SKETCH_BACKGROUNDS,
  SKETCH_TOOLS,
  SKETCH_TO_LATEX_PROMPT,
  computeStrokeWidth,
  pushStroke,
  undoStroke,
  clearStrokes,
  hasVisibleInk,
  snapStrokeToShape,
  renderStrokesToCtx,
} from '../../lib/sketchCanvas.js';
import { saveSketchDraft, loadSketchDraft } from '../../services/sketchDraftStorage.js';
import { extractClipboardImageFiles } from '../../lib/imageAttach.js';

function createBlankPage(backgroundType = 'blank') {
  return {
    id: `pg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    strokes: [],
    backgroundType,
    underImageDataUrl: null,
    underOpacity: 0.75,
    underScale: 1,
  };
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read diagram image.'));
    reader.readAsDataURL(file);
  });
}

export function SketchPad({
  onSendToHerta,
  onSketchToLatex,
  onClose,
  compact = false,
  initialFullscreen = false,
  initialUnderImage = null,
  title = 'Scratchpad Pro',
}) {
  const [tool, setTool] = useState('pen');
  const [color, setColor] = useState(SKETCH_PALETTE[0].hex);
  const [fullscreen, setFullscreen] = useState(initialFullscreen);
  const [toolbarCollapsed, setToolbarCollapsed] = useState(false);
  const [pages, setPages] = useState(() => [createBlankPage('blank')]);
  const [pageIdx, setPageIdx] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [draftLoaded, setDraftLoaded] = useState(false);

  const canvasRef = useRef(null);
  const containerRef = useRef(null);
  const underImgFileRef = useRef(null);
  const activeStrokeRef = useRef(null);
  const underImgElRef = useRef(new Map());
  const saveTimerRef = useRef(null);
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const pageIdxRef = useRef(pageIdx);
  pageIdxRef.current = pageIdx;

  const currentPage = pages[pageIdx] || pages[0] || createBlankPage('blank');

  const getUnderImageEl = (dataUrl) => {
    if (!dataUrl) return null;
    const cached = underImgElRef.current.get(dataUrl);
    if (cached && cached.complete) return cached;
    if (!cached && typeof Image !== 'undefined') {
      const img = new Image();
      img.onload = () => paint();
      img.src = dataUrl;
      underImgElRef.current.set(dataUrl, img);
    }
    return null;
  };

  const paint = (overrideStroke = null) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
    const w = canvas.width / dpr;
    const h = canvas.height / dpr;
    const pg = pagesRef.current[pageIdxRef.current] || pagesRef.current[0];
    const strokes = overrideStroke ? [...(pg?.strokes || []), overrideStroke] : (pg?.strokes || []);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    renderStrokesToCtx(ctx, strokes, w, h, {
      bg: SKETCH_BG,
      backgroundType: pg?.backgroundType || 'blank',
      underImage: getUnderImageEl(pg?.underImageDataUrl),
      underOpacity: pg?.underOpacity ?? 0.75,
      underScale: pg?.underScale ?? 1,
    });
  };

  // Restore multi-page draft from IndexedDB on mount
  useEffect(() => {
    let alive = true;
    loadSketchDraft().then((saved) => {
      if (!alive) return;
      if (saved && Array.isArray(saved.pages) && saved.pages.length > 0) {
        let nextPages = saved.pages;
        let nextIdx = Math.max(0, Math.min(saved.pages.length - 1, Number(saved.activePageIndex) || 0));
        if (initialUnderImage) {
          const fresh = createBlankPage('blank');
          fresh.underImageDataUrl = initialUnderImage;
          nextPages = [...saved.pages, fresh];
          nextIdx = nextPages.length - 1;
        }
        setPages(nextPages);
        setPageIdx(nextIdx);
      } else if (initialUnderImage) {
        const fresh = createBlankPage('blank');
        fresh.underImageDataUrl = initialUnderImage;
        setPages([fresh]);
        setPageIdx(0);
      }
      setDraftLoaded(true);
    }).catch(() => {
      if (alive) setDraftLoaded(true);
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-save multi-page draft to IndexedDB (debounced)
  useEffect(() => {
    if (!draftLoaded) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveSketchDraft({ activePageIndex: pageIdx, pages });
    }, 450);
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [pages, pageIdx, draftLoaded]);

  // Resize canvas crisply for inline vs full-screen mode
  useEffect(() => {
    const resize = () => {
      const canvas = canvasRef.current;
      const box = containerRef.current;
      if (!canvas || !box) return;
      const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
      const rect = box.getBoundingClientRect();
      const w = Math.max(240, Math.floor(rect.width));
      const h = fullscreen
        ? Math.max(260, Math.floor(rect.height || (window.innerHeight - 120)))
        : (compact ? 210 : 290);
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      paint();
    };
    resize();
    const ro = typeof ResizeObserver !== 'undefined' && containerRef.current
      ? new ResizeObserver(resize)
      : null;
    if (ro && containerRef.current) ro.observe(containerRef.current);
    window.addEventListener('resize', resize);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', resize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compact, fullscreen, toolbarCollapsed]);

  useEffect(() => {
    paint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages, pageIdx]);

  // `F` toggles Full-Screen mode when Scratchpad is mounted and user isn't typing
  useEffect(() => {
    const onKey = (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) return;
      if (String(e.key || '').toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setFullscreen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const updateCurrentPage = (updater) => {
    setPages((prev) => prev.map((pg, i) => (i === pageIdxRef.current ? updater(pg) : pg)));
  };

  const toNormPoint = (ev, fallbackRect = null) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0, pressure: 0.5 };
    const rect = fallbackRect || canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (ev.clientY - rect.top) / Math.max(1, rect.height)));
    const pressure = ev.pointerType === 'pen' && ev.pressure > 0 ? ev.pressure : 0.5;
    return { x, y, pressure };
  };

  const handlePointerDown = (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* noop */ }
    const pt = toNormPoint(e);
    const isShape = tool !== 'pen' && tool !== 'eraser';
    if (isShape || e.shiftKey) {
      activeStrokeRef.current = {
        mode: 'shape',
        kind: tool === 'pen' ? 'line' : tool,
        color,
        lineWidth: computeStrokeWidth('pen', pt.pressure),
        start: pt,
        end: pt,
        tool,
        shiftHeld: Boolean(e.shiftKey),
      };
    } else {
      activeStrokeRef.current = {
        mode: 'freehand',
        tool,
        color,
        points: [pt],
      };
    }
    paint(activeStrokeRef.current);
  };

  const handlePointerMove = (e) => {
    const active = activeStrokeRef.current;
    if (!active) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    const rect = canvas?.getBoundingClientRect();
    if (active.mode === 'shape') {
      const endPt = toNormPoint(e, rect);
      const snapped = snapStrokeToShape(active.start, endPt, active.tool, Boolean(e.shiftKey || active.shiftHeld));
      active.kind = snapped.kind;
      active.end = snapped.end;
      paint(active);
      return;
    }
    const coalesced = e.nativeEvent?.getCoalescedEvents?.();
    const events = Array.isArray(coalesced) && coalesced.length > 0 ? coalesced : [e];
    for (const ev of events) {
      active.points.push(toNormPoint(ev, rect));
    }
    paint(active);
  };

  const finishStroke = (e) => {
    const active = activeStrokeRef.current;
    if (!active) return;
    try { e.currentTarget.releasePointerCapture?.(e.pointerId); } catch { /* noop */ }
    activeStrokeRef.current = null;
    const finalized = active.mode === 'shape'
      ? {
        kind: active.kind,
        color: active.color,
        lineWidth: active.lineWidth,
        start: active.start,
        end: active.end,
      }
      : { tool: active.tool, color: active.color, points: active.points };
    updateCurrentPage((pg) => ({ ...pg, strokes: pushStroke(pg.strokes, finalized) }));
  };

  const handleUnderImageFile = async (file) => {
    if (!file) return;
    try {
      const dataUrl = await fileToDataUrl(file);
      updateCurrentPage((pg) => ({ ...pg, underImageDataUrl: dataUrl }));
    } catch { /* noop */ }
  };

  const handlePasteUnder = (e) => {
    const { files } = extractClipboardImageFiles(e.clipboardData);
    if (files.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    handleUnderImageFile(files[0]);
  };

  const renderExportAttachment = () => {
    const pg = currentPage;
    const outW = 1280;
    const outH = 720;
    const off = document.createElement('canvas');
    off.width = outW;
    off.height = outH;
    const ctx = off.getContext('2d');
    renderStrokesToCtx(ctx, pg.strokes, outW, outH, {
      bg: SKETCH_BG,
      backgroundType: pg.backgroundType || 'blank',
      underImage: getUnderImageEl(pg.underImageDataUrl),
      underOpacity: pg.underOpacity ?? 0.75,
      underScale: pg.underScale ?? 1,
    });
    const dataUrl = off.toDataURL('image/png');
    const approxBytes = Math.round(((dataUrl.split(',')[1] || '').length * 3) / 4);
    return {
      id: `sketch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: `sketch-p${pageIdx + 1}-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.png`,
      mimeType: 'image/png',
      dataUrl,
      width: outW,
      height: outH,
      sizeBytes: approxBytes,
    };
  };

  const canExport = hasVisibleInk(currentPage.strokes) || Boolean(currentPage.underImageDataUrl);

  const handleSendToHerta = () => {
    if (!canExport || exporting) return;
    setExporting(true);
    try {
      const att = renderExportAttachment();
      onSendToHerta?.(att);
    } finally {
      setExporting(false);
    }
  };

  const handleSketchToLatex = () => {
    if (!canExport || exporting) return;
    setExporting(true);
    try {
      const att = renderExportAttachment();
      if (typeof onSketchToLatex === 'function') {
        onSketchToLatex(att, SKETCH_TO_LATEX_PROMPT);
      } else {
        onSendToHerta?.(att, SKETCH_TO_LATEX_PROMPT);
      }
    } finally {
      setExporting(false);
    }
  };

  const addPage = () => {
    const next = createBlankPage(currentPage.backgroundType || 'blank');
    setPages((prev) => [...prev, next]);
    setPageIdx(pages.length);
  };

  const deleteCurrentPage = () => {
    if (pages.length <= 1) {
      updateCurrentPage((pg) => ({ ...pg, strokes: clearStrokes(), underImageDataUrl: null }));
      return;
    }
    const nextPages = pages.filter((_, i) => i !== pageIdx);
    setPages(nextPages);
    setPageIdx(Math.max(0, Math.min(nextPages.length - 1, pageIdx)));
  };

  const shellClass = fullscreen
    ? 'fixed inset-0 z-[65] h-[100dvh] w-screen bg-[#0b0d17] flex flex-col p-2 sm:p-3 gap-2 overflow-hidden'
    : 'rounded-xl bg-void/95 border border-violet-500/40 p-2.5 space-y-2 animate-in';

  return (
    <div className={shellClass} onPaste={handlePasteUnder}>
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="hud-label !text-[9px]">{title}</span>
          <div className="flex items-center gap-1 bg-abyss rounded-lg px-1.5 py-0.5 border border-slate-800 text-[10px] font-mono">
            <button type="button" disabled={pageIdx <= 0} onClick={() => setPageIdx((i) => Math.max(0, i - 1))} className="px-1 text-slate-300 disabled:opacity-30 cursor-pointer">◀</button>
            <span className="text-cyan-200">{pageIdx + 1}/{pages.length}</span>
            <button type="button" disabled={pageIdx >= pages.length - 1} onClick={() => setPageIdx((i) => Math.min(pages.length - 1, i + 1))} className="px-1 text-slate-300 disabled:opacity-30 cursor-pointer">▶</button>
            <button type="button" onClick={addPage} title="Add page" className="px-1 text-emerald-300 hover:text-white cursor-pointer">+</button>
            <button type="button" onClick={deleteCurrentPage} title="Delete / clear page" className="px-1 text-rose-300 hover:text-white cursor-pointer">⌫</button>
          </div>
          {fullscreen && (
            <button
              type="button"
              onClick={() => setToolbarCollapsed((v) => !v)}
              className="btn !py-0.5 !px-2 !text-[10px] cursor-pointer"
            >
              {toolbarCollapsed ? 'Show Tools' : 'Hide Tools'}
            </button>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={currentPage.strokes.length === 0}
            onClick={() => updateCurrentPage((pg) => ({ ...pg, strokes: undoStroke(pg.strokes) }))}
            className="btn !py-0.5 !px-1.5 !text-[10px] cursor-pointer"
          >
            Undo
          </button>
          <button
            type="button"
            onClick={() => updateCurrentPage((pg) => ({ ...pg, strokes: clearStrokes(), underImageDataUrl: null }))}
            className="btn btn-danger !py-0.5 !px-1.5 !text-[10px] cursor-pointer"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => setFullscreen((v) => !v)}
            title="Toggle Full-Screen (F)"
            className={`btn !py-0.5 !px-1.5 !text-[10px] cursor-pointer ${fullscreen ? 'chip-active' : ''}`}
          >
            {fullscreen ? '⤢ Exit Full' : '⤢ Full (F)'}
          </button>
          {onClose && (
            <button type="button" onClick={onClose} aria-label="Close scratchpad" className="btn !py-0.5 !px-1.5 !text-[10px] cursor-pointer">
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Tools Bar */}
      {!toolbarCollapsed && (
        <div className="flex flex-wrap items-center justify-between gap-1.5 shrink-0 text-[10px] font-mono">
          <div className="flex flex-wrap items-center gap-1 bg-abyss rounded-lg p-0.5 border border-slate-800">
            {SKETCH_TOOLS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTool(t.id)}
                className={`px-1.5 py-0.5 rounded cursor-pointer ${tool === t.id ? 'chip-active border' : 'text-slate-400 border border-transparent hover:text-white'}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-1">
              {SKETCH_PALETTE.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  title={c.label}
                  aria-label={`${c.label} ink`}
                  onClick={() => { setColor(c.hex); if (tool === 'eraser') setTool('pen'); }}
                  className={`w-4 h-4 rounded-full border cursor-pointer transition-transform ${
                    tool !== 'eraser' && color === c.hex ? 'scale-110 ring-1 ring-cyan-300 border-white' : 'border-slate-600'
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
            </div>

            <select
              aria-label="Canvas background"
              value={currentPage.backgroundType || 'blank'}
              onChange={(e) => updateCurrentPage((pg) => ({ ...pg, backgroundType: e.target.value }))}
              className="input-hud !w-auto !py-0.5 !px-1.5 !text-[10px]"
            >
              {SKETCH_BACKGROUNDS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
            </select>

            <button
              type="button"
              onClick={() => underImgFileRef.current?.click()}
              title="Upload or Ctrl+V paste diagram onto locked under-ink layer"
              className="btn !py-0.5 !px-2 !text-[10px] cursor-pointer"
            >
              🖼 Diagram
            </button>
            <input
              ref={underImgFileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => { handleUnderImageFile(e.target.files?.[0]); e.target.value = ''; }}
            />
          </div>

          {currentPage.underImageDataUrl && (
            <div className="w-full flex flex-wrap items-center gap-2 px-2 py-1 rounded-lg bg-abyss/80 border border-slate-800 text-[9px]">
              <span className="text-cyan-300">Under Layer</span>
              <label className="flex items-center gap-1">
                <span>Opacity</span>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={currentPage.underOpacity ?? 0.75}
                  onChange={(e) => updateCurrentPage((pg) => ({ ...pg, underOpacity: Number(e.target.value) }))}
                  className="w-16 accent-cyan-400"
                />
              </label>
              <label className="flex items-center gap-1">
                <span>Scale</span>
                <input
                  type="range"
                  min={0.5}
                  max={1.5}
                  step={0.05}
                  value={currentPage.underScale ?? 1}
                  onChange={(e) => updateCurrentPage((pg) => ({ ...pg, underScale: Number(e.target.value) }))}
                  className="w-16 accent-violet-400"
                />
              </label>
              <button
                type="button"
                onClick={() => updateCurrentPage((pg) => ({ ...pg, underImageDataUrl: null }))}
                className="text-rose-300 hover:underline cursor-pointer ml-auto"
              >
                Remove Layer
              </button>
            </div>
          )}
        </div>
      )}

      {/* Drawing Surface */}
      <div
        ref={containerRef}
        className={`w-full rounded-lg overflow-hidden border border-slate-700/80 bg-[#0b0d17] ${fullscreen ? 'flex-1 min-h-0' : ''}`}
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className="block w-full h-full cursor-crosshair select-none"
          style={{ touchAction: 'none' }}
        />
      </div>

      {/* Footer Export Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <span className="text-[9px] font-mono text-slate-500">
          Coalesced stylus • Hold Shift to snap line • Ctrl+V diagram layer • Auto-saved (IDB)
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!canExport || exporting}
            onClick={handleSketchToLatex}
            className="btn !py-1 !px-2.5 !text-[10px] !border-cyan-500/45 !text-cyan-200 cursor-pointer"
          >
            ∑ Sketch → LaTeX
          </button>
          <button
            type="button"
            disabled={!canExport || exporting}
            onClick={handleSendToHerta}
            className="btn btn-primary !py-1 !px-2.5 !text-[10px] cursor-pointer"
          >
            Send Sketch to Herta
          </button>
        </div>
      </div>
    </div>
  );
}
