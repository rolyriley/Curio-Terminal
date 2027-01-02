import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ForceGraph2D from 'react-force-graph-2d';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { settingsStore } from '../../services/settings.js';
import { buildGraphData, idOf } from './graphBuilder.js';
import { computeDependencyCascade, getCascadeColor } from '../../lib/graphIntel.js';
import { sandboxStore, sandboxActions } from '../../store/sandboxStore.js';
import { hertaActions } from '../../store/hertaStore.js';
import { diffActions } from '../../store/diffStore.js';
import { RichMathText } from '../common/RichMathText.js';
import {
  DEFAULT_GRAPH_OPTS,
  CIRCLE_PRESET_FORCES,
  CIRCLE_VELOCITY_DECAY,
  DEFAULT_VELOCITY_DECAY,
  GENTLE_ORBIT_RAD_PER_FRAME,
  loadCircleMode,
  saveCircleMode,
  enableCirclePreset,
  disableCirclePreset,
  getGraphNodeRadius,
  createRadialGravityForce,
  createCollisionForce,
  computeConstellationLabelAlpha,
  applyGentleOrbitStep,
} from '../../lib/graphConstellation.js';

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
  const tempCurios = useStore(sandboxStore, (s) => s.tempCurios);
  const sandboxActive = useStore(sandboxStore, (s) => s.active);
  const synthesisChallenge = useStore(sandboxStore, (s) => s.synthesisChallenge);
  const localRootId = useStore(vaultStore, (s) => s.graphLocalRootId);
  const localDepth = useStore(vaultStore, (s) => s.graphLocalDepth);
  const highlightedIds = useStore(vaultStore, (s) => s.highlightedNodeIds);
  const highlightQuery = useStore(vaultStore, (s) => s.highlightQuery);
  const focusNodeId = useStore(vaultStore, (s) => s.focusNodeId);
  const focusTick = useStore(vaultStore, (s) => s.focusTick);
  const isDaylight = useStore(settingsStore, (s) => (s.theme || 'default') === 'daylight');

  const containerRef = useRef(null);
  const fgRef = useRef(null);
  const positionsRef = useRef(new Map());
  const savedForcesRef = useRef(null);
  const draggingNodeIdRef = useRef(null);
  const fitTimerRef = useRef(null);
  const radialForceRef = useRef(null);
  const collisionForceRef = useRef(null);
  const initialCircleRef = useRef(null);
  if (initialCircleRef.current === null) {
    initialCircleRef.current = loadCircleMode();
  }

  const [size, setSize] = useState({ width: 0, height: 0 });
  const [circleMode, setCircleMode] = useState(initialCircleRef.current);
  const [opts, setOpts] = useState(() => (
    initialCircleRef.current
      ? { ...DEFAULT_GRAPH_OPTS, ...CIRCLE_PRESET_FORCES, compactDots: true }
      : { ...DEFAULT_GRAPH_OPTS }
  ));
  const [showSettings, setShowSettings] = useState(false);
  const [search, setSearch] = useState('');
  const [hoverId, setHoverId] = useState(null);
  const [wireMode, setWireMode] = useState(false);
  const [wireSourceId, setWireSourceId] = useState(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [cascadeMode, setCascadeMode] = useState(false);
  const [cascadeRootId, setCascadeRootId] = useState(null);
  const [tempTitle, setTempTitle] = useState('');
  const [addingTemp, setAddingTemp] = useState(false);

  const graphReady = size.width > 0 && size.height > 0;
  const compactConstellation = circleMode && opts.compactDots;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const update = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => () => {
    if (fitTimerRef.current) {
      clearTimeout(fitTimerRef.current);
      fitTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;
    const z = fg.zoom?.();
    if (typeof z === 'number') fg.zoom(z, 0);
  }, [isDaylight]);

  const {
    showSectors,
    showTags,
    showGhosts,
    showModels,
    showOrphans,
    colorMode,
  } = opts;

  const graphData = useMemo(() => {
    const built = buildGraphData({
      sectors,
      curios,
      tempCurios,
      opts: { showSectors, showTags, showGhosts, showModels, showOrphans, colorMode },
      localRootId,
      localDepth,
      positions: positionsRef.current,
    });
    return {
      nodes: built.nodes.map((n) => ({ ...n })),
      links: built.links.map((l) => ({ ...l })),
    };
  }, [sectors, curios, tempCurios, localRootId, localDepth, showSectors, showTags, showGhosts, showModels, showOrphans, colorMode]);

  useEffect(() => {
    const fg = fgRef.current;
    if (!fg || !graphReady) return;
    fg.d3Force('charge')?.strength(-opts.repel);
    fg.d3Force('link')?.distance(opts.distance);

    if (!radialForceRef.current) {
      radialForceRef.current = createRadialGravityForce(opts.centralGravity);
    } else {
      radialForceRef.current.strength(opts.centralGravity);
    }
    fg.d3Force('radialGravity', radialForceRef.current);

    const collideEnabled = circleMode || opts.centralGravity > 0;
    const collidePadding = circleMode ? 9 : 6;
    const radiusAccessor = (n) => getGraphNodeRadius(n, { compactDots: compactConstellation });
    if (!collisionForceRef.current) {
      collisionForceRef.current = createCollisionForce({
        radiusAccessor,
        padding: collidePadding,
        strength: 0.85,
        enabled: collideEnabled,
      });
    } else {
      collisionForceRef.current
        .enabled(collideEnabled)
        .padding(collidePadding)
        .radiusAccessor(radiusAccessor);
    }
    fg.d3Force('collide', collisionForceRef.current);

    fg.d3ReheatSimulation();
  }, [opts.repel, opts.distance, opts.centralGravity, circleMode, compactConstellation, graphData, graphReady]);

  useEffect(() => {
    if (!circleMode || !opts.gentleOrbit) return undefined;
    let rafId = 0;
    const step = () => {
      if (!draggingNodeIdRef.current) {
        applyGentleOrbitStep(graphData.nodes, {
          angleRad: GENTLE_ORBIT_RAD_PER_FRAME,
          draggingNodeId: draggingNodeIdRef.current,
        });
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [circleMode, opts.gentleOrbit, graphData.nodes]);

  const handleToggleCircleMode = useCallback(() => {
    if (fitTimerRef.current) {
      clearTimeout(fitTimerRef.current);
      fitTimerRef.current = null;
    }
    if (!circleMode) {
      const { nextOpts, savedForces } = enableCirclePreset(opts);
      savedForcesRef.current = savedForces;
      setOpts(nextOpts);
      setCircleMode(true);
      saveCircleMode(true);
      fitTimerRef.current = setTimeout(() => {
        fgRef.current?.zoomToFit(450, 48);
        fitTimerRef.current = null;
      }, 450);
    } else {
      const restored = disableCirclePreset(opts, savedForcesRef.current);
      setOpts(restored);
      setCircleMode(false);
      saveCircleMode(false);
    }
  }, [circleMode, opts]);

  useEffect(() => {
    if (!focusTick || !focusNodeId || !fgRef.current) return;
    const target = graphData.nodes.find((n) => n.id === focusNodeId);
    if (target && Number.isFinite(target.x) && Number.isFinite(target.y)) {
      fgRef.current.centerAt(target.x, target.y, 600);
      fgRef.current.zoom(2.4, 600);
    }
  }, [focusTick, focusNodeId, graphData.nodes]);

  const cascade = useMemo(() => {
    if (!cascadeRootId) return null;
    return computeDependencyCascade(cascadeRootId, { curios: [...curios, ...tempCurios], links: graphData.links });
  }, [cascadeRootId, curios, tempCurios, graphData.links]);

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
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const q = search.trim().toLowerCase();

  const paintNode = useCallback((node, ctx, globalScale) => {
    positionsRef.current.set(node.id, { x: node.x, y: node.y });
    const r = getGraphNodeRadius(node, { compactDots: compactConstellation });
    const matchesSearch = Boolean(q && node.label.toLowerCase().includes(q));
    const isHertaHit = highlightSet.has(node.id);
    const isSelected = selectedSet.has(node.id);
    const isWireSrc = wireSourceId === node.id;
    const cascadeDepth = cascade ? cascade.depthById.get(node.id) : undefined;
    const inCascade = cascade ? cascadeDepth !== undefined : true;
    const isDimmed = (cascade && !inCascade)
      || (neighborSet && !neighborSet.has(node.id))
      || (q && !matchesSearch)
      || (highlightSet.size > 0 && !isHertaHit && !q);

    ctx.save();
    ctx.globalAlpha = isDimmed ? (isDaylight ? 0.18 : 0.12) : 1;

    if (isHertaHit || matchesSearch || isWireSrc || isSelected || (cascade && inCascade) || hoverId === node.id) {
      ctx.beginPath();
      ctx.arc(node.x, node.y, r + (compactConstellation ? 4.2 : 5.5), 0, Math.PI * 2);
      if (isDaylight) {
        ctx.fillStyle = cascade && inCascade
          ? `${getCascadeColor(cascadeDepth)}38`
          : isSelected || isWireSrc
            ? 'rgba(79,70,229,0.22)'
            : isHertaHit
              ? 'rgba(217,119,6,0.24)'
              : matchesSearch
                ? 'rgba(2,132,199,0.24)'
                : 'rgba(79,70,229,0.18)';
      } else {
        ctx.fillStyle = cascade && inCascade
          ? `${getCascadeColor(cascadeDepth)}44`
          : isSelected
            ? 'rgba(34,211,238,0.38)'
            : isHertaHit
              ? 'rgba(234,179,8,0.28)'
              : isWireSrc
                ? 'rgba(34,211,238,0.35)'
                : 'rgba(139,92,246,0.26)';
      }
      ctx.fill();
    }

    if (node.type === 'tag') {
      ctx.save();
      ctx.translate(node.x, node.y);
      ctx.rotate(Math.PI / 4);
      if (compactConstellation && !isDaylight) {
        ctx.shadowColor = node.color;
        ctx.shadowBlur = 5;
      }
      ctx.fillStyle = node.color;
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.strokeStyle = isDaylight ? '#ffffff' : '#09090f';
      ctx.lineWidth = (isDaylight ? 1.4 : 1.2) / globalScale;
      ctx.strokeRect(-r, -r, r * 2, r * 2);
      ctx.restore();
    } else if (node.type === 'ghost') {
      ctx.beginPath();
      ctx.setLineDash([3, 3]);
      ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
      ctx.fillStyle = isDaylight ? '#ffffff' : 'rgba(18,18,31,0.9)';
      ctx.fill();
      ctx.strokeStyle = isDaylight
        ? (hoverId === node.id ? '#4f46e5' : '#64748b')
        : (hoverId === node.id ? '#c084fc' : '#94a3b8');
      ctx.lineWidth = compactConstellation ? 1.1 : 1.4;
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (node.type === 'model') {
      drawHexagon(ctx, node.x, node.y, r);
      if (compactConstellation && !isDaylight) {
        ctx.shadowColor = '#22d3ee';
        ctx.shadowBlur = 7;
      }
      ctx.fillStyle = isDaylight ? '#e0f2fe' : 'rgba(34,211,238,0.22)';
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.strokeStyle = isDaylight ? '#0284c7' : '#22d3ee';
      ctx.lineWidth = compactConstellation ? 1.4 : 1.8;
      ctx.stroke();
      if (!compactConstellation || globalScale > 0.9) {
        ctx.fillStyle = isDaylight ? '#0369a1' : '#a5f3fc';
        ctx.font = `700 ${compactConstellation ? 5 : 7}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('3D', node.x, node.y + 0.5);
      }
    } else {
      ctx.beginPath();
      if (node.isEphemeral) ctx.setLineDash([3, 2]);
      ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
      if (isDaylight) {
        ctx.shadowColor = 'rgba(15, 23, 42, 0.14)';
        ctx.shadowBlur = compactConstellation ? 5 : 6;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = compactConstellation ? 1.5 : 2;
        ctx.fillStyle = node.type === 'sector'
          ? '#ffffff'
          : (cascade && inCascade ? getCascadeColor(cascadeDepth) : node.color);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        ctx.lineWidth = isSelected ? 2.8 : (compactConstellation ? (node.type === 'sector' ? 2.2 : 1.8) : 2.5);
        ctx.strokeStyle = isSelected
          ? '#4f46e5'
          : isHertaHit
            ? '#d97706'
            : cascade && inCascade
              ? getCascadeColor(cascadeDepth)
              : (node.type === 'sector' ? node.color : '#ffffff');
      } else if (compactConstellation) {
        ctx.shadowColor = cascade && inCascade ? getCascadeColor(cascadeDepth) : node.color;
        ctx.shadowBlur = node.type === 'sector' || (node.degree || 0) >= 3 ? 12 : 6;
        ctx.fillStyle = node.type === 'sector'
          ? `${node.color}42`
          : (cascade && inCascade ? getCascadeColor(cascadeDepth) : node.color);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.lineWidth = isSelected ? 2.6 : node.type === 'sector' ? 2.0 : 0.9;
        ctx.strokeStyle = isSelected
          ? '#22d3ee'
          : isHertaHit
            ? '#eab308'
            : cascade && inCascade
              ? getCascadeColor(cascadeDepth)
              : (node.type === 'sector' ? node.color : 'rgba(9,9,15,0.55)');
      } else {
        ctx.fillStyle = node.type === 'sector'
          ? '#12121f'
          : (cascade && inCascade ? getCascadeColor(cascadeDepth) : node.color);
        ctx.fill();
        ctx.lineWidth = isSelected ? 2.6 : node.type === 'sector' ? 2.4 : 1.8;
        ctx.strokeStyle = isSelected
          ? '#22d3ee'
          : isHertaHit
            ? '#eab308'
            : cascade && inCascade
              ? getCascadeColor(cascadeDepth)
              : (node.type === 'sector' ? node.color : (node.ringColor || '#09090f'));
      }
      ctx.stroke();
      if (node.isEphemeral) ctx.setLineDash([]);
      if (node.hasModel) {
        ctx.beginPath();
        ctx.arc(node.x + r * 0.72, node.y - r * 0.72, compactConstellation ? 2.2 : 2.8, 0, Math.PI * 2);
        ctx.fillStyle = isDaylight ? '#0284c7' : '#22d3ee';
        ctx.fill();
        if (isDaylight) {
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }
    }

    const isHover = hoverId === node.id;
    const isTag = node.type === 'tag';
    const forceVisible = isHover || isSelected || isHertaHit || matchesSearch || Boolean(localRootId) || (cascade && inCascade);
    const labelAlpha = computeConstellationLabelAlpha({
      globalScale,
      compactConstellation,
      forceVisible,
      isSector: node.type === 'sector',
    });
    const showThisLabel = opts.showLabels && (!isDimmed || isHover) && (
      compactConstellation
        ? labelAlpha > 0.02
        : (isTag ? globalScale > 0.9 || isHover || matchesSearch : globalScale > 0.6 || node.type === 'sector' || matchesSearch || isHertaHit || isSelected || (cascade && inCascade))
    );

    if (showThisLabel) {
      ctx.save();
      ctx.globalAlpha *= labelAlpha;
      const sqrtScale = Math.sqrt(Math.max(0.55, globalScale));
      const fontSize = Math.max(isTag ? 6.5 : 8, (isTag ? 9 : 10.5) / sqrtScale);
      const fontFamily = node.type === 'sector' || isTag || node.type === 'model' ? '"JetBrains Mono", monospace' : '"Inter", sans-serif';
      const weight = isDaylight ? '600' : (node.type === 'sector' ? '600' : '500');
      const maxChars = isTag ? 18 : 26;
      const baseLabel = node.label.length > maxChars ? `${node.label.slice(0, maxChars - 2)}…` : node.label;
      const label = cascade && cascadeDepth > 0 ? `[D${cascadeDepth}] ${baseLabel}` : baseLabel;

      ctx.font = `${weight} ${fontSize}px ${fontFamily}`;
      const padX = Math.max(2.6, 4.5 / sqrtScale);
      const padY = Math.max(1.4, 2.2 / sqrtScale);
      const pillW = ctx.measureText(label).width + padX * 2;
      const pillH = fontSize + padY * 2;
      const pillY = node.y + r + Math.max(2.5, 4 / sqrtScale);

      drawRoundedRect(ctx, node.x - pillW / 2, pillY, pillW, pillH, Math.max(2, 3.5 / sqrtScale));
      if (isDaylight) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.fill();
        ctx.lineWidth = Math.max(0.8, 1 / sqrtScale);
        ctx.strokeStyle = isSelected || isHertaHit || matchesSearch ? '#4f46e5' : '#cbd5e1';
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = isSelected || matchesSearch
          ? '#4f46e5'
          : isHertaHit
            ? '#b45309'
            : isTag
              ? '#0f766e'
              : node.type === 'ghost'
                ? '#64748b'
                : '#0f172a';
      } else {
        ctx.fillStyle = 'rgba(9, 9, 15, 0.88)';
        ctx.fill();
        ctx.lineWidth = Math.max(0.5, 0.8 / sqrtScale);
        ctx.strokeStyle = isSelected
          ? 'rgba(34,211,238,0.85)'
          : isHertaHit
            ? 'rgba(234,179,8,0.72)'
            : matchesSearch
              ? 'rgba(34,211,238,0.72)'
              : isTag
                ? 'rgba(45,212,191,0.32)'
                : 'rgba(139,92,246,0.30)';
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = isSelected ? '#67e8f9' : isHertaHit ? '#fde047' : matchesSearch ? '#22d3ee' : isTag ? '#5eead4' : node.type === 'ghost' ? '#94a3b8' : '#e2e8f0';
      }
      ctx.fillText(label, node.x, pillY + pillH / 2 + 0.3);
      ctx.restore();
    }
    ctx.restore();
  }, [q, highlightSet, selectedSet, wireSourceId, neighborSet, hoverId, opts.showLabels, cascade, isDaylight, compactConstellation, localRootId]);

  const paintPointerArea = useCallback((node, color, ctx) => {
    const isTouch = typeof window !== 'undefined' && window.innerWidth < 768;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(node.x, node.y, getGraphNodeRadius(node, { compactDots: compactConstellation }) + (isTouch ? 14 : 6), 0, Math.PI * 2);
    ctx.fill();
  }, [compactConstellation]);

  const toggleSelectedCurio = (id) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) {
        vaultActions.toast('Select up to 3 Curios for synthesis.', 'warn');
        return prev;
      }
      return [...prev, id];
    });
  };

  const lastClickRef = useRef({ id: null, ts: 0 });
  const handleNodeClick = useCallback((node, event) => {
    if (!node) return;
    const now = Date.now();
    const isDouble = lastClickRef.current.id === node.id && (now - lastClickRef.current.ts) < 320;
    lastClickRef.current = { id: node.id, ts: now };
    if (isDouble && !wireMode && !selectMode && !cascadeMode) {
      vaultActions.openLocalGraph(node.id);
      vaultActions.toast(`Focus Bubble locked on "${node.label}" (${vaultStore.getState().graphLocalDepth}-hop).`, 'info');
      return;
    }
    if (cascadeMode && node.type === 'curio') {
      setCascadeRootId((cur) => (cur === node.id ? null : node.id));
      return;
    }
    if ((selectMode || event?.shiftKey) && node.type === 'curio' && !node.isEphemeral) {
      toggleSelectedCurio(node.curioId);
      return;
    }
    if (wireMode) {
      if (node.type !== 'curio' || node.isEphemeral) return vaultActions.toast('Wire Mode connects Vault Curio nodes — click a Curio circle.', 'warn');
      if (!wireSourceId) {
        setWireSourceId(node.id);
      } else {
        vaultActions.toggleCurioWireLink(wireSourceId, node.id);
        setWireSourceId(null);
      }
      return;
    }
    if (node.type === 'curio') {
      if (node.isEphemeral) {
        vaultActions.openConfirm(
          'Promote Sandbox Node?',
          `Save temporary node "${node.label}" permanently to your Vault?`,
          () => sandboxActions.promoteTempCurio(node.curioId),
        );
      } else {
        vaultActions.setInspectCurioId(node.curioId);
      }
    } else if (node.type === 'ghost') vaultActions.forgeFromGhostTitle(node.ghostTitle);
    else if (node.type === 'sector') {
      vaultActions.setVaultFilter({ vaultSector: node.sectorId });
      vaultActions.setCenterTab('vault');
    } else if (node.type === 'model') {
      const owner = curios.find((c) => c.id === node.curioId);
      if (onOpenModel && owner) onOpenModel(owner);
      else vaultActions.setCenterTab('lab');
    }
  }, [wireMode, wireSourceId, selectMode, cascadeMode, curios, onOpenModel]);

  const selectedCurios = useMemo(
    () => selectedIds.map((id) => curios.find((c) => c.id === id)).filter(Boolean),
    [selectedIds, curios],
  );

  const localRootNode = localRootId ? graphData.nodes.find((n) => n.id === localRootId) : null;
  const localRoot = localRootId
    ? (curios.find((c) => c.id === localRootId) || (localRootNode ? { title: localRootNode.label } : { title: localRootId }))
    : null;
  const cascadeRoot = cascadeRootId ? [...curios, ...tempCurios].find((c) => c.id === cascadeRootId) : null;

  const getLinkColor = useCallback((l) => {
    const s = idOf(l.source);
    const t = idOf(l.target);
    if (isDaylight) {
      if (cascade) {
        const key = `${[s, t].sort().join('--')}:${l.kind || ''}`;
        return cascade.affectedEdgeSet.has(key) ? '#4f46e5' : 'rgba(148, 163, 184, 0.14)';
      }
      const hi = !neighborSet || (neighborSet.has(s) && neighborSet.has(t));
      if (neighborSet && hi) return '#4f46e5';
      if (l.kind === 'model') return hi ? '#0284c7' : 'rgba(2, 132, 199, 0.14)';
      if (l.kind === 'curio' || l.kind === 'wiki') return hi ? '#4f46e5' : 'rgba(79, 70, 229, 0.14)';
      if (l.kind === 'tag') return hi ? '#0d9488' : 'rgba(13, 148, 136, 0.14)';
      return hi ? '#94a3b8' : 'rgba(148, 163, 184, 0.18)';
    }
    if (cascade) {
      const key = `${[s, t].sort().join('--')}:${l.kind || ''}`;
      return cascade.affectedEdgeSet.has(key) ? 'rgba(34,211,238,0.82)' : 'rgba(148,163,184,0.04)';
    }
    const hi = !neighborSet || (neighborSet.has(s) && neighborSet.has(t));
    if (l.kind === 'model') return hi ? 'rgba(34,211,238,0.75)' : 'rgba(34,211,238,0.08)';
    if (l.kind === 'curio' || l.kind === 'wiki') return hi ? 'rgba(139,92,246,0.62)' : 'rgba(139,92,246,0.08)';
    if (l.kind === 'tag') return hi ? 'rgba(45,212,191,0.38)' : 'rgba(45,212,191,0.05)';
    return hi ? 'rgba(148,163,184,0.30)' : 'rgba(148,163,184,0.05)';
  }, [cascade, neighborSet, isDaylight]);

  return (
    <div
      ref={containerRef}
      data-graph-canvas="true"
      className={isDaylight ? 'relative w-full h-full overflow-hidden' : 'relative w-full h-full overflow-hidden bg-void/40'}
      style={isDaylight ? {
        backgroundColor: '#f8fafc',
        backgroundImage: 'radial-gradient(#cbd5e1 1.2px, transparent 1.2px)',
        backgroundSize: '24px 24px',
      } : undefined}
    >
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
          onNodeDrag={(n) => { draggingNodeIdRef.current = n?.id || null; }}
          onNodeDragEnd={() => { draggingNodeIdRef.current = null; }}
          d3VelocityDecay={circleMode ? CIRCLE_VELOCITY_DECAY : DEFAULT_VELOCITY_DECAY}
          autoPauseRedraw={!(circleMode && opts.gentleOrbit)}
          linkColor={getLinkColor}
          linkWidth={(l) => (isDaylight
            ? (l.kind === 'model' || l.kind === 'curio' || l.kind === 'wiki' ? 1.75 : 1.25)
            : (l.kind === 'model' || l.kind === 'curio' || l.kind === 'wiki' ? 1.6 : 1))}
          linkLineDash={(l) => (l.kind === 'ghost' ? [4, 4] : null)}
          linkDirectionalArrowLength={(l) => (opts.showArrows && l.directed ? 5 : 0)}
          linkDirectionalArrowRelPos={0.82}
          cooldownTicks={circleMode ? 220 : 140}
        />
      )}

      {/* Top HUD Controls */}
      <div className="absolute top-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none max-w-full">
        <div className="flex flex-wrap items-center gap-1.5 pointer-events-auto max-w-full">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Highlight node..."
            className="input-hud !w-36 sm:!w-40 !py-1.5 !text-xs !rounded-lg backdrop-blur-md"
          />
          <button
            type="button"
            onClick={() => { setWireMode((v) => !v); setWireSourceId(null); setSelectMode(false); setCascadeMode(false); }}
            className={`btn !py-1.5 cursor-pointer ${wireMode ? 'chip-active glow-cyan' : ''}`}
          >
            {wireMode ? (wireSourceId ? '🔗 Pick Node 2' : '🔗 Pick Node 1') : '🔗 Wire'}
          </button>
          <button
            type="button"
            onClick={() => { setSelectMode((v) => !v); setWireMode(false); setCascadeMode(false); }}
            title="Multi-select 2–3 Curios (or Shift+Click) to synthesize a Boss Fight challenge or Diff"
            className={`btn !py-1.5 cursor-pointer ${selectMode ? 'chip-active !border-cyan-400/60' : ''}`}
          >
            ☑ Select{selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => {
              const next = !cascadeMode;
              setCascadeMode(next);
              setWireMode(false);
              setSelectMode(false);
              if (!next) setCascadeRootId(null);
            }}
            title="Highlight downstream dependent Curios with directional depth tinting"
            className={`btn !py-1.5 cursor-pointer ${cascadeMode || cascadeRootId ? '!border-amber-400/60 !bg-amber-500/15 !text-amber-200' : ''}`}
          >
            ◈ Cascade
          </button>
          <button
            type="button"
            data-circle-toggle="true"
            aria-pressed={circleMode}
            onClick={handleToggleCircleMode}
            title="Toggle Obsidian-style circular cluster physics"
            className={`btn !py-1.5 cursor-pointer ${circleMode ? 'chip-active glow-cyan' : ''}`}
          >
            ◎ Circle
          </button>
          {sandboxActive && (
            <button
              type="button"
              onClick={() => setAddingTemp((v) => !v)}
              className="btn !py-1.5 !border-amber-400/55 !text-amber-200 cursor-pointer"
            >
              + Temp Node
            </button>
          )}
          <button type="button" onClick={() => setShowSettings((v) => !v)} className={`btn !py-1.5 cursor-pointer ${showSettings ? 'chip-active' : ''}`}>
            ⚙ Forces
          </button>
          <select
            aria-label="Graph node color mode"
            value={opts.colorMode || 'sm2'}
            onChange={(e) => setOpts((o) => ({ ...o, colorMode: e.target.value }))}
            className="input-hud !w-auto !py-1 !px-2 !text-[10px] font-mono !rounded-lg backdrop-blur-md"
          >
            <option value="subject">By Subject</option>
            <option value="sm2">By SM-2 Health</option>
            <option value="recency">By Review Recency</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pointer-events-auto">
          {cascade && cascadeRoot && (
            <div className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/50 text-[11px] font-mono text-amber-100 flex items-center gap-2">
              <span className="truncate max-w-44">
                Cascade: {cascadeRoot.title} ({Math.max(0, cascade.affectedIds.size - 1)} downstream)
              </span>
              <button type="button" onClick={() => { setCascadeRootId(null); setCascadeMode(false); }} className="hover:text-white cursor-pointer">✕</button>
            </div>
          )}
          {highlightSet.size > 0 && (
            <div className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/50 text-[11px] font-mono text-amber-200 flex items-center gap-2">
              <span>Herta Focus: "{highlightQuery}" ({highlightSet.size})</span>
              <button type="button" onClick={() => vaultActions.clearGraphHighlight()} className="hover:text-white cursor-pointer">✕</button>
            </div>
          )}
          {localRoot && (
            <div className="px-2.5 py-1 rounded-lg bg-violet-500/25 border border-violet-400/60 text-[11px] font-mono text-violet-100 flex items-center gap-2">
              <span className="truncate max-w-32">Focus: {localRoot.title}</span>
              <button type="button" onClick={() => vaultActions.cycleLocalGraphDepth()} className="px-1.5 py-0.2 rounded bg-void/70 border border-violet-400/40 cursor-pointer">{localDepth}-Hop</button>
              <button type="button" onClick={() => vaultActions.exitLocalGraph()} className="text-cyan-300 hover:text-white cursor-pointer">Reset Focus</button>
            </div>
          )}
        </div>
      </div>

      {/* Sandbox Temp Node Creator */}
      {sandboxActive && addingTemp && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!tempTitle.trim()) return;
            sandboxActions.addTempCurio({ title: tempTitle.trim() });
            setTempTitle('');
            setAddingTemp(false);
          }}
          className="absolute top-14 left-3 glass-strong border border-amber-400/50 rounded-xl p-2.5 flex gap-1.5 z-10"
        >
          <input
            autoFocus
            value={tempTitle}
            onChange={(e) => setTempTitle(e.target.value)}
            placeholder="Temp node title (RAM only)..."
            className="input-hud !w-52 !py-1 !text-xs font-mono"
          />
          <button type="submit" className="btn btn-gold !py-1 !text-[10px] cursor-pointer">Add</button>
        </form>
      )}

      {/* Multi-Select Floating Bar */}
      {selectedCurios.length > 0 && (
        <div className="absolute bottom-12 left-1/2 -translate-x-1/2 glass-strong border border-cyan-400/50 rounded-2xl px-3 py-2 flex flex-wrap items-center gap-2 z-10 shadow-xl max-w-[92%]">
          <span className="text-[10px] font-mono text-cyan-300 font-bold">
            Selected ({selectedCurios.length}/3):
          </span>
          {selectedCurios.map((c) => (
            <span key={c.id} className="px-2 py-0.5 rounded bg-void border border-slate-700 text-[10px] font-mono text-slate-200 max-w-28 truncate">
              {c.title}
            </span>
          ))}
          {selectedCurios.length === 2 && (
            <button
              type="button"
              onClick={() => {
                diffActions.setSlots(selectedCurios[0].id, selectedCurios[1].id);
                vaultActions.setModal('concept-diff');
              }}
              className="btn !py-1 !px-2 !text-[10px] cursor-pointer"
            >
              ⇄ Diff Pair
            </button>
          )}
          <button
            type="button"
            disabled={selectedCurios.length < 2}
            onClick={() => hertaActions.runSynthesisChallenge(selectedCurios)}
            className="btn btn-primary !py-1 !px-2.5 !text-[10px] cursor-pointer disabled:opacity-40"
          >
            ⚡ Synthesize
          </button>
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="text-[10px] font-mono text-slate-400 hover:text-white cursor-pointer"
          >
            Clear
          </button>
        </div>
      )}

      {/* Ephemeral Boss Fight Synthesis Overlay */}
      {synthesisChallenge && (
        <div className="absolute inset-y-12 right-3 w-[92vw] max-w-md z-20 glass-strong rounded-2xl border border-violet-400/55 shadow-2xl flex flex-col overflow-hidden animate-in">
          <div className="p-3 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <div className="hud-label !text-cyan-300">Ephemeral Synthesis Challenge</div>
              <div className="text-xs font-bold text-white truncate">{synthesisChallenge.title}</div>
            </div>
            <button type="button" onClick={() => sandboxActions.clearSynthesisChallenge()} className="btn !px-2 !py-0.5 !text-[10px] cursor-pointer">✕</button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-3 text-xs leading-relaxed">
            {synthesisChallenge.error ? (
              <div className="p-2.5 rounded-lg bg-rose-950/60 border border-rose-500/45 font-mono text-rose-200">{synthesisChallenge.error}</div>
            ) : synthesisChallenge.loading && !synthesisChallenge.responseText ? (
              <div className="text-slate-400 font-mono animate-pulse">Synthesizing multi-node challenge...</div>
            ) : (
              <RichMathText text={synthesisChallenge.responseText} />
            )}
          </div>
          <div className="p-2.5 border-t border-slate-800 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => sandboxActions.clearSynthesisChallenge()}
              className="btn !py-1 !text-[10px] cursor-pointer"
            >
              Dismiss
            </button>
            <button
              type="button"
              disabled={synthesisChallenge.loading || !synthesisChallenge.responseText}
              onClick={() => sandboxActions.promoteSynthesisChallenge()}
              className="btn btn-primary !py-1 !text-[10px] cursor-pointer"
            >
              Promote to Vault
            </button>
          </div>
        </div>
      )}

      {/* Settings Popover */}
      {showSettings && (
        <div className="absolute top-40 sm:top-14 left-3 glass-strong rounded-xl p-3 w-60 max-w-[calc(100vw-1.5rem)] max-h-[65dvh] overflow-y-auto space-y-2.5 z-20 text-xs font-mono">
          {[
            ['showSectors', 'Sector Hubs'], ['showTags', '#Tag Diamonds'], ['showModels', '3D Model Nodes'],
            ['showGhosts', 'Ghost [[Links]]'], ['showOrphans', 'Orphan Nodes'], ['showArrows', 'Wiki Arrows'], ['showLabels', 'Node Labels'],
          ].map(([k, lbl]) => (
            <label key={k} className="flex items-center justify-between text-slate-300 cursor-pointer">
              <span>{lbl}</span>
              <input type="checkbox" checked={opts[k]} onChange={(e) => setOpts((o) => ({ ...o, [k]: e.target.checked }))} />
            </label>
          ))}
          <div className="pt-2 border-t border-slate-800 space-y-2">
            <label className="flex items-center justify-between text-slate-300 cursor-pointer">
              <span>Compact Constellation Dots</span>
              <input
                type="checkbox"
                checked={opts.compactDots}
                onChange={(e) => setOpts((o) => ({ ...o, compactDots: e.target.checked }))}
              />
            </label>
            <label className="flex items-center justify-between text-slate-300 cursor-pointer">
              <span>Gentle Orbit</span>
              <input
                type="checkbox"
                checked={opts.gentleOrbit}
                onChange={(e) => setOpts((o) => ({ ...o, gentleOrbit: e.target.checked }))}
              />
            </label>
          </div>
          <div className="pt-2 border-t border-slate-800 space-y-2">
            <label className="block">
              <div className="flex justify-between text-[10px] text-slate-400"><span>Repulsion</span><span>{opts.repel}</span></div>
              <input type="range" min="80" max="900" value={opts.repel} onChange={(e) => setOpts((o) => ({ ...o, repel: Number(e.target.value) }))} className="w-full" />
            </label>
            <label className="block">
              <div className="flex justify-between text-[10px] text-slate-400"><span>Link Distance</span><span>{opts.distance}</span></div>
              <input type="range" min="30" max="260" value={opts.distance} onChange={(e) => setOpts((o) => ({ ...o, distance: Number(e.target.value) }))} className="w-full" />
            </label>
            <label className="block">
              <div className="flex justify-between text-[10px] text-slate-400"><span>Central Gravity</span><span>{opts.centralGravity.toFixed(2)}</span></div>
              <input type="range" min="0" max="0.40" step="0.01" value={opts.centralGravity} onChange={(e) => setOpts((o) => ({ ...o, centralGravity: Number(e.target.value) }))} className="w-full" />
            </label>
          </div>
        </div>
      )}

      {/* Bottom Stats & Zoom */}
      <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between pointer-events-none">
        <div data-graph-counter="true" className="px-2.5 py-1 rounded-lg glass text-[10px] font-mono text-slate-300">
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
      {curios.length === 0 && tempCurios.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center p-6 pointer-events-none">
          <div className="glass hud-corners rounded-2xl p-6 max-w-sm text-center space-y-3 pointer-events-auto">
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
