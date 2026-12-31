import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ForceGraph2D from 'react-force-graph-2d';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { buildGraphData, idOf } from './graphBuilder.js';

const DEFAULT_OPTS = {
  showSectors: true, showTags: true, showGhosts: true, showModels: true,
  showOrphans: true, showArrows: false, showLabels: true,
  repel: 380, distance: 125,
};

const getRadius = (n) => {
  if (n.type === 'sector') return 11 + Math.min((n.degree || 0) * 1.0, 9);
  if (n.type === 'model') return 9.5;
  if (n.type === 'tag') return 5;
  if (n.type === 'ghost') return 6;
  return 7 + Math.min((n.degree || 0) * 1.0, 8);
};

function drawHexagon(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = (Math.PI / 3) * i - Math.PI / 6;
    const px = x + r * Math.cos(a);
    const py = y + r * Math.sin(a);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export function KnowledgeGraphView({ onOpenModel }) {
  const sectors = useStore(vaultStore, (s) => s.sectors);
  const curios = useStore(vaultStore, (s) => s.curios);
  const localRootId = useStore(vaultStore, (s) => s.graphLocalRootId);
  const localDepth = useStore(vaultStore, (s) => s.graphLocalDepth);
  const highlightedIds = useStore(vaultStore, (s) => s.highlightedNodeIds);
  const highlightQuery = useStore(vaultStore, (s) => s.highlightQuery);
  const focusNodeId = useStore(vaultStore, (s) => s.focusNodeId);
  const focusTick = useStore(vaultStore, (s) => s.focusTick);

  const containerRef = useRef(null);
  const fgRef = useRef(null);
  const positionsRef = useRef(new Map());
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [opts, setOpts] = useState(DEFAULT_OPTS);
  const [showSettings, setShowSettings] = useState(false);
  const [search, setSearch] = useState('');
  const [hoverId, setHoverId] = useState(null);
  const [wireMode, setWireMode] = useState(false);
  const [wireSourceId, setWireSourceId] = useState(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const update = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const graphData = useMemo(() => {
    const built = buildGraphData({
      sectors, curios, opts, localRootId, localDepth, positions: positionsRef.current,
    });
    return {
      nodes: built.nodes.map((n) => ({ ...n })),
      links: built.links.map((l) => ({ ...l })),
    };
  }, [sectors, curios, opts, localRootId, localDepth]);

  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;
    fg.d3Force('charge')?.strength(-opts.repel);
    fg.d3Force('link')?.distance(opts.distance);
    fg.d3ReheatSimulation();
  }, [opts.repel, opts.distance]);

  useEffect(() => {
    if (!focusTick || !focusNodeId || !fgRef.current) return;
    const target = graphData.nodes.find((n) => n.id === focusNodeId);
    if (target && Number.isFinite(target.x) && Number.isFinite(target.y)) {
      fgRef.current.centerAt(target.x, target.y, 600);
      fgRef.current.zoom(2.4, 600);
    }
  }, [focusTick, focusNodeId, graphData.nodes]);

  const neighborSet = useMemo(() => {
    if (!hoverId) return null;
    const set = new Set([hoverId]);
    graphData.links.forEach((l) => {
      const s = idOf(l.source);
      const t = idOf(l.target);
      if (s === hoverId) set.add(t);
      if (t === hoverId) set.add(s);
    });
    return set;
  }, [hoverId, graphData.links]);

  const highlightSet = useMemo(() => new Set(highlightedIds), [highlightedIds]);
  const q = search.trim().toLowerCase();

  const paintNode = useCallback((node, ctx, globalScale) => {
    positionsRef.current.set(node.id, { x: node.x, y: node.y });
    const r = getRadius(node);
    const matchesSearch = Boolean(q && node.label.toLowerCase().includes(q));
    const isHertaHit = highlightSet.has(node.id);
    const isWireSrc = wireSourceId === node.id;
    const isHover = hoverId === node.id;
    const isDimmed = (neighborSet && !neighborSet.has(node.id))
      || (q && !matchesSearch)
      || (highlightSet.size > 0 && !isHertaHit && !q);

    ctx.save();
    ctx.globalAlpha = isDimmed ? 0.14 : 1;

    if (isHertaHit || matchesSearch || isWireSrc || isHover) {
      ctx.beginPath();
      ctx.arc(node.x, node.y, r + 4.5, 0, Math.PI * 2);
      ctx.strokeStyle = isHertaHit ? 'rgba(245,196,81,0.75)' : isWireSrc || matchesSearch ? 'rgba(0,240,255,0.85)' : 'rgba(139,92,246,0.65)';
      ctx.lineWidth = Math.max(0.8, 1.4 / Math.sqrt(Math.max(0.6, globalScale)));
      ctx.stroke();
    }

    if (node.type === 'tag') {
      ctx.save();
      ctx.translate(node.x, node.y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = node.color;
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.strokeStyle = '#06070b';
      ctx.lineWidth = 1.2 / Math.max(0.6, globalScale);
      ctx.strokeRect(-r, -r, r * 2, r * 2);
      ctx.restore();
    } else if (node.type === 'ghost') {
      ctx.beginPath();
      ctx.setLineDash([2.5, 2.5]);
      ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
      ctx.fillStyle = '#0c0e16';
      ctx.fill();
      ctx.strokeStyle = isHover ? '#00f0ff' : '#64748b';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (node.type === 'model') {
      drawHexagon(ctx, node.x, node.y, r);
      ctx.fillStyle = 'rgba(0,240,255,0.16)';
      ctx.fill();
      ctx.strokeStyle = '#00f0ff';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = '#cffafe';
      ctx.font = '700 6px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('3D', node.x, node.y + 0.4);
    } else {
      ctx.beginPath();
      ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
      ctx.fillStyle = node.type === 'sector' ? '#0c0e16' : node.color;
      ctx.fill();
      ctx.lineWidth = node.type === 'sector' ? 2 : 1.5;
      ctx.strokeStyle = isHertaHit ? '#f5c451' : (node.type === 'sector' ? node.color : (node.ringColor || '#06070b'));
      ctx.stroke();
      if (node.hasModel) {
        ctx.beginPath();
        ctx.arc(node.x + r * 0.72, node.y - r * 0.72, 2.6, 0, Math.PI * 2);
        ctx.fillStyle = '#00f0ff';
        ctx.fill();
        ctx.strokeStyle = '#06070b';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }

    const showThisLabel = opts.showLabels && (!isDimmed || isHover)
      && (node.type === 'tag' ? globalScale > 0.9 || isHover || matchesSearch : globalScale > 0.58 || node.type === 'sector' || matchesSearch || isHertaHit);

    if (showThisLabel) {
      const sqrtScale = Math.sqrt(Math.max(0.55, globalScale));
      const isTag = node.type === 'tag';
      const fontSize = Math.max(isTag ? 6.5 : 8, (isTag ? 8.8 : 10.5) / sqrtScale);
      const fontFamily = node.type === 'sector' || isTag || node.type === 'model' ? '"JetBrains Mono", monospace' : '"Inter", sans-serif';
      const weight = node.type === 'sector' ? '600' : '500';
      const maxChars = isTag ? 18 : 26;
      const label = node.label.length > maxChars ? `${node.label.slice(0, maxChars - 2)}…` : node.label;

      ctx.font = `${weight} ${fontSize}px ${fontFamily}`;
      const padX = Math.max(2.6, 4.5 / sqrtScale);
      const padY = Math.max(1.4, 2.2 / sqrtScale);
      const pillW = ctx.measureText(label).width + padX * 2;
      const pillH = fontSize + padY * 2;
      const pillY = node.y + r + Math.max(2.5, 4 / sqrtScale);

      drawRoundedRect(ctx, node.x - pillW / 2, pillY, pillW, pillH, Math.max(2, 3 / sqrtScale));
      ctx.fillStyle = isTag ? 'rgba(6, 7, 11, 0.86)' : 'rgba(6, 7, 11, 0.90)';
      ctx.fill();
      ctx.lineWidth = Math.max(0.5, 0.8 / sqrtScale);
      ctx.strokeStyle = isHertaHit
        ? 'rgba(245,196,81,0.75)'
        : matchesSearch
          ? 'rgba(0,240,255,0.75)'
          : isTag
            ? 'rgba(45,212,191,0.28)'
            : node.type === 'model'
              ? 'rgba(0,240,255,0.35)'
              : 'rgba(148,163,184,0.24)';
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isHertaHit
        ? '#f5c451'
        : matchesSearch
          ? '#00f0ff'
          : isTag
            ? '#5eead4'
            : node.type === 'ghost'
              ? '#94a3b8'
              : '#e2e8f0';
      ctx.fillText(label, node.x, pillY + pillH / 2 + 0.3);
    }
    ctx.restore();
  }, [q, highlightSet, wireSourceId, neighborSet, hoverId, opts.showLabels]);

  const paintPointerArea = useCallback((node, color, ctx) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(node.x, node.y, getRadius(node) + 5, 0, Math.PI * 2);
    ctx.fill();
  }, []);

  const handleNodeClick = useCallback((node) => {
    if (!node) return;
    if (wireMode) {
      if (node.type !== 'curio') return vaultActions.toast('Wire Mode connects Curio nodes — click a Curio circle.', 'warn');
      if (!wireSourceId) setWireSourceId(node.id);
      else {
        vaultActions.toggleCurioWireLink(wireSourceId, node.id);
        setWireSourceId(null);
      }
      return;
    }
    if (node.type === 'curio') vaultActions.setInspectCurioId(node.curioId);
    else if (node.type === 'ghost') vaultActions.forgeFromGhostTitle(node.ghostTitle);
    else if (node.type === 'sector') {
      vaultActions.setVaultFilter({ vaultSector: node.sectorId });
      vaultActions.setCenterTab('vault');
    } else if (node.type === 'model') {
      const owner = curios.find((c) => c.id === node.curioId);
      if (onOpenModel && owner) onOpenModel(owner);
      else vaultActions.setCenterTab('lab');
    }
  }, [wireMode, wireSourceId, curios, onOpenModel]);

  const localRoot = localRootId ? curios.find((c) => c.id === localRootId) : null;

  return (
    <div ref={containerRef} className="relative w-full h-full overflow-hidden hud-tech-grid">
      {size.width > 0 && size.height > 0 && (
        <ForceGraph2D
          ref={fgRef}
          width={size.width}
          height={size.height}
          graphData={graphData}
          backgroundColor="rgba(0,0,0,0)"
          nodeCanvasObject={paintNode}
          nodePointerAreaPaint={paintPointerArea}
          onNodeHover={(n) => setHoverId(n ? n.id : null)}
          onNodeClick={handleNodeClick}
          linkColor={(l) => {
            const s = idOf(l.source);
            const t = idOf(l.target);
            const hi = !neighborSet || (neighborSet.has(s) && neighborSet.has(t));
            if (l.kind === 'model') return hi ? 'rgba(0,240,255,0.65)' : 'rgba(0,240,255,0.08)';
            if (l.kind === 'curio' || l.kind === 'wiki') return hi ? 'rgba(139,92,246,0.50)' : 'rgba(139,92,246,0.07)';
            if (l.kind === 'tag') return hi ? 'rgba(45,212,191,0.24)' : 'rgba(45,212,191,0.04)';
            return hi ? 'rgba(148,163,184,0.22)' : 'rgba(148,163,184,0.04)';
          }}
          linkWidth={(l) => (l.kind === 'model' || l.kind === 'curio' || l.kind === 'wiki' ? 1.4 : 0.9)}
          linkLineDash={(l) => (l.kind === 'ghost' ? [4, 4] : null)}
          linkDirectionalArrowLength={(l) => (opts.showArrows && l.directed ? 5 : 0)}
          linkDirectionalArrowRelPos={0.82}
          cooldownTicks={140}
        />
      )}

      {/* Top HUD Controls */}
      <div className="absolute top-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="flex flex-wrap items-center gap-1.5 pointer-events-auto">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Highlight node..."
            className="input-hud !w-44 !py-1.5 !text-xs backdrop-blur-md"
          />
          <button
            type="button"
            onClick={() => { setWireMode((v) => !v); setWireSourceId(null); }}
            className={`btn !py-1.5 cursor-pointer ${wireMode ? 'chip-active glow-cyan' : ''}`}
          >
            {wireMode ? (wireSourceId ? '🔗 Pick Node 2' : '🔗 Pick Node 1') : '🔗 Wire Nodes'}
          </button>
          <button type="button" onClick={() => setShowSettings((v) => !v)} className={`btn !py-1.5 cursor-pointer ${showSettings ? 'chip-active' : ''}`}>
            ⚙ Forces
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pointer-events-auto">
          {highlightSet.size > 0 && (
            <div className="px-2.5 py-1 rounded-md bg-[#130f24]/95 border border-[#f5c451]/55 text-[11px] font-mono tabular-nums text-[#f5c451] flex items-center gap-2">
              <span>Herta Focus: &ldquo;{highlightQuery}&rdquo; ({highlightSet.size})</span>
              <button type="button" onClick={() => vaultActions.clearGraphHighlight()} className="hover:text-white cursor-pointer">✕</button>
            </div>
          )}
          {localRoot && (
            <div className="px-2.5 py-1 rounded-md bg-panel/95 border border-cyan-400/40 text-[11px] font-mono tabular-nums text-cyan-100 flex items-center gap-2">
              <span className="truncate max-w-32">Local: {localRoot.title}</span>
              <button type="button" onClick={() => vaultActions.cycleLocalGraphDepth()} className="underline text-[#00f0ff] cursor-pointer">Depth: {localDepth}</button>
              <button type="button" onClick={() => vaultActions.exitLocalGraph()} className="hover:text-white cursor-pointer">Exit</button>
            </div>
          )}
        </div>
      </div>

      {/* Settings Popover */}
      {showSettings && (
        <div className="absolute top-14 left-3 glass-strong hud-corners rounded-md p-3 w-56 space-y-2.5 z-10 text-xs font-mono">
          {[
            ['showSectors', 'Sector Hubs'], ['showTags', '#Tag Diamonds'], ['showModels', '3D Model Nodes'],
            ['showGhosts', 'Ghost [[Links]]'], ['showOrphans', 'Orphan Nodes'], ['showArrows', 'Wiki Arrows'], ['showLabels', 'Node Labels'],
          ].map(([k, lbl]) => (
            <label key={k} className="flex items-center justify-between text-slate-300 cursor-pointer">
              <span>{lbl}</span>
              <input type="checkbox" checked={opts[k]} onChange={(e) => setOpts((o) => ({ ...o, [k]: e.target.checked }))} />
            </label>
          ))}
          <div className="pt-2 border-t border-slate-400/15 space-y-2">
            <label className="block">
              <div className="flex justify-between text-[10px] tabular-nums text-slate-400"><span>Repulsion</span><span>{opts.repel}</span></div>
              <input type="range" min="80" max="900" value={opts.repel} onChange={(e) => setOpts((o) => ({ ...o, repel: Number(e.target.value) }))} className="w-full" />
            </label>
            <label className="block">
              <div className="flex justify-between text-[10px] tabular-nums text-slate-400"><span>Link Distance</span><span>{opts.distance}</span></div>
              <input type="range" min="50" max="260" value={opts.distance} onChange={(e) => setOpts((o) => ({ ...o, distance: Number(e.target.value) }))} className="w-full" />
            </label>
          </div>
        </div>
      )}

      {/* Bottom Stats & Zoom */}
      <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between pointer-events-none">
        <div className="px-2.5 py-1 rounded-md glass hud-corners text-[10px] font-mono tabular-nums text-slate-300">
          {graphData.nodes.length} nodes • {graphData.links.length} links
        </div>
        <div className="flex items-center gap-1 pointer-events-auto">
          <button type="button" onClick={() => fgRef.current?.zoom((fgRef.current.zoom() || 1) * 1.25, 220)} className="btn !px-2 !py-1 cursor-pointer">+</button>
          <button type="button" onClick={() => fgRef.current?.zoom((fgRef.current.zoom() || 1) * 0.8, 220)} className="btn !px-2 !py-1 cursor-pointer">−</button>
          <button type="button" onClick={() => fgRef.current?.zoomToFit(400, 40)} className="btn !px-2 !py-1 cursor-pointer">Fit</button>
          <button type="button" onClick={() => fgRef.current?.d3ReheatSimulation()} className="btn !px-2 !py-1 cursor-pointer">Reheat</button>
        </div>
      </div>

      {/* Empty Overlay */}
      {curios.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center p-6 pointer-events-none">
          <div className="glass hud-corners rounded-lg p-6 max-w-sm text-center space-y-3 pointer-events-auto">
            <span className="hud-label text-cyan-300">Knowledge Graph Empty</span>
            <p className="text-xs text-slate-400">Forge a Curio or import a legacy backup JSON to populate your Simulated Universe node map.</p>
            <div className="flex justify-center gap-2">
              <button type="button" onClick={() => vaultActions.setCenterTab('forge')} className="btn btn-primary cursor-pointer">+ Forge Curio</button>
              <button type="button" onClick={() => vaultActions.setModal('paste')} className="btn cursor-pointer">Paste JSON</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
