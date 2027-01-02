import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ForceGraph2D from 'react-force-graph-2d';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { synapseStore, synapseActions } from '../../store/synapseStore.js';
import { graphPrefsStore, graphPrefsActions } from '../../store/graphPrefsStore.js';
import { settingsStore } from '../../services/settings.js';
import { buildGraphData, idOf } from './graphBuilder.js';
import { GraphInspectorDrawer } from './GraphInspectorDrawer.jsx';
import { computeDependencyCascade, getCascadeColor } from '../../lib/graphIntel.js';
import { sandboxStore, sandboxActions } from '../../store/sandboxStore.js';
import { hertaActions } from '../../store/hertaStore.js';
import { diffActions } from '../../store/diffStore.js';
import { RichMathText } from '../common/RichMathText.js';
import { getSectorStyle, UNASSIGNED_SECTOR } from '../../lib/constants.js';
import {
  getSynapsePairKey,
  searchGraphCurios,
} from '../../lib/synapseModel.js';
import {
  CIRCLE_VELOCITY_DECAY,
  DEFAULT_VELOCITY_DECAY,
  getGraphNodeRadius,
  createRadialGravityForce,
  createCollisionForce,
  computeConstellationLabelAlpha,
  applyGentleOrbitStep,
  computeGraphBounds,
  applyRightClickRepelStep,
  drawAnalogClockOverlay,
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

function withAlpha(color, alpha) {
  const a = Math.max(0, Math.min(1, alpha));
  if (typeof color !== 'string') return `rgba(148,163,184,${a})`;
  if (color.startsWith('rgba(')) {
    return color.replace(/rgba\(([^,]+),([^,]+),([^,]+),[^)]+\)/, `rgba($1,$2,$3,${a.toFixed(2)})`);
  }
  if (color.startsWith('#')) {
    const hex = color.slice(1);
    if (hex.length === 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return `rgba(${r},${g},${b},${a.toFixed(2)})`;
    }
  }
  return color;
}

export function KnowledgeGraphView({ onOpenModel }) {
  const sectors = useStore(vaultStore, (s) => s.sectors);
  const curios = useStore(vaultStore, (s) => s.curios);
  const synapses = useStore(synapseStore, (s) => s.synapses);
  const pathways = useStore(synapseStore, (s) => s.pathways);
  const tempCurios = useStore(sandboxStore, (s) => s.tempCurios);
  const sandboxActive = useStore(sandboxStore, (s) => s.active);
  const synthesisChallenge = useStore(sandboxStore, (s) => s.synthesisChallenge);
  const localRootId = useStore(vaultStore, (s) => s.graphLocalRootId);
  const localDepth = useStore(vaultStore, (s) => s.graphLocalDepth);
  const highlightedIds = useStore(vaultStore, (s) => s.highlightedNodeIds);
  const highlightQuery = useStore(vaultStore, (s) => s.highlightQuery);
  const focusNodeId = useStore(vaultStore, (s) => s.focusNodeId);
  const focusTick = useStore(vaultStore, (s) => s.focusTick);
  const theme = useStore(settingsStore, (s) => s.theme || 'default');
  const isDaylight = theme === 'daylight';

  const containerRef = useRef(null);
  const fgRef = useRef(null);
  const positionsRef = useRef(new Map());
  const draggingNodeIdRef = useRef(null);
  const isPanningRef = useRef(false);
  const fitTimerRef = useRef(null);
  const radialForceRef = useRef(null);
  const collisionForceRef = useRef(null);
  const graphNodesRef = useRef([]);
  const lastFrameMsRef = useRef(0);
  const rightRepelRef = useRef({ active: false, sx: 0, sy: 0, worldX: 0, worldY: 0 });
  const searchWrapRef = useRef(null);

  const prefs = useStore(graphPrefsStore, (s) => s.prefs);
  const prefsSaveState = useStore(graphPrefsStore, (s) => s.saveState);
  const circleMode = prefs.circleMode;

  const [size, setSize] = useState({ width: 0, height: 0 });
  const [showSettings, setShowSettings] = useState(false);
  const [connectionFilter, setConnectionFilter] = useState('all'); // 'all' | 'synapse' | 'intra'
  const [activePathwayId, setActivePathwayId] = useState('');
  const [savingPathway, setSavingPathway] = useState(false);
  const [pathwayName, setPathwayName] = useState('');
  const [pathwaySubject, setPathwaySubject] = useState('');
  const [frozen, setFrozen] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [hoverId, setHoverId] = useState(null);
  const [hoveredLinkId, setHoveredLinkId] = useState(null);
  const [inspector, setInspector] = useState(null); // null | { kind: 'node', curioId } | { kind: 'edge', edge }
  const [wireMode, setWireMode] = useState(false);
  const [wireSourceId, setWireSourceId] = useState(null);
  const [wireDraft, setWireDraft] = useState(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [cascadeMode, setCascadeMode] = useState(false);
  const [cascadeRootId, setCascadeRootId] = useState(null);
  const [tempTitle, setTempTitle] = useState('');
  const [addingTemp, setAddingTemp] = useState(false);

  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const frozenRef = useRef(frozen);
  frozenRef.current = frozen;

  const effectiveBreathingGlow = (prefs.breathingGlow ?? !isDaylight) && !isDaylight;
  const graphReady = size.width > 0 && size.height > 0;
  const compactConstellation = circleMode && prefs.compactDots;

  const updatePrefs = useCallback((patch, options = {}) => {
    graphPrefsActions.updatePrefs(patch, options);
    if (patch.clockMode === true) {
      if (fitTimerRef.current) clearTimeout(fitTimerRef.current);
      fitTimerRef.current = setTimeout(() => {
        fgRef.current?.zoomToFit(420, 108);
        fitTimerRef.current = null;
      }, 90);
    }
  }, []);

  const handleResetGraphDefaults = useCallback(() => {
    graphPrefsActions.resetDefaults();
    if (!frozenRef.current) {
      fgRef.current?.d3ReheatSimulation();
    }
    vaultActions.toast('Graph display & physics reset to defaults.', 'info');
  }, []);

  // Debounce multi-field search (120ms)
  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(search), 120);
    return () => clearTimeout(id);
  }, [search]);

  // Close search dropdown on outside click
  useEffect(() => {
    const onDocDown = (e) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target)) {
        setSearchOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDocDown);
    return () => window.removeEventListener('pointerdown', onDocDown);
  }, []);

  // Resize observer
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

  // Release panning & right-click repel on global pointerup/blur
  useEffect(() => {
    const clearPointerStates = () => {
      isPanningRef.current = false;
      rightRepelRef.current.active = false;
    };
    window.addEventListener('pointerup', clearPointerStates);
    window.addEventListener('blur', clearPointerStates);
    return () => {
      window.removeEventListener('pointerup', clearPointerStates);
      window.removeEventListener('blur', clearPointerStates);
    };
  }, []);

  // Repaint on theme switch
  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;
    const z = fg.zoom?.();
    if (typeof z === 'number') fg.zoom(z, 0);
  }, [theme]);

  const activePathway = useMemo(
    () => pathways.find((p) => p.id === activePathwayId) || null,
    [pathways, activePathwayId],
  );

  const {
    showSectors,
    showTags,
    showGhosts,
    showModels,
    showOrphans,
    colorMode,
  } = prefs;

  // Unfiltered base graph (used by Inspector drawer to always list all connected synapses)
  const baseGraphData = useMemo(() => buildGraphData({
    sectors,
    curios,
    tempCurios,
    synapses,
    opts: { showSectors, showTags, showGhosts, showModels, showOrphans, colorMode },
    localRootId: null,
    positions: positionsRef.current,
  }), [sectors, curios, tempCurios, synapses, showSectors, showTags, showGhosts, showModels, showOrphans, colorMode]);

  const graphData = useMemo(() => {
    const built = buildGraphData({
      sectors,
      curios,
      tempCurios,
      synapses,
      pathway: activePathway,
      connectionFilter,
      opts: { showSectors, showTags, showGhosts, showModels, showOrphans, colorMode },
      localRootId,
      localDepth,
      positions: positionsRef.current,
    });
    const nodes = built.nodes.map((n) => (frozenRef.current ? { ...n, fx: n.x, fy: n.y, __frozenPin: true } : { ...n }));
    const links = built.links.map((l) => ({ ...l }));
    return { nodes, links, synapseCount: built.synapseCount };
  }, [
    sectors, curios, tempCurios, synapses, activePathway, connectionFilter,
    localRootId, localDepth, showSectors, showTags, showGhosts, showModels, showOrphans, colorMode,
  ]);

  graphNodesRef.current = graphData.nodes;

  // Force registration & updates (initialized strictly from hydrated prefs — never clobbered on mount)
  useEffect(() => {
    const fg = fgRef.current;
    if (!fg || !graphReady) return;
    fg.d3Force('charge')?.strength(-prefs.repel);
    fg.d3Force('link')?.distance(prefs.distance);

    if (!radialForceRef.current) {
      radialForceRef.current = createRadialGravityForce(prefs.centralGravity);
    } else {
      radialForceRef.current.strength(prefs.centralGravity);
    }
    fg.d3Force('radialGravity', radialForceRef.current);

    const collideEnabled = circleMode || prefs.centralGravity > 0;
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

    if (!frozenRef.current) {
      fg.d3ReheatSimulation();
    }
  }, [prefs.repel, prefs.distance, prefs.centralGravity, circleMode, compactConstellation, graphData, graphReady]);

  // Unified zero-churn RAF loop: Graph Orbit + Right-Click Repel
  useEffect(() => {
    const needOrbit = prefs.orbitEnabled && prefs.orbitSpeed > 0;
    const needRepel = prefs.rightClickRepel;
    if (!needOrbit && !needRepel) return undefined;

    let rafId = 0;
    lastFrameMsRef.current = performance.now();

    const tick = (now) => {
      const dtMs = Math.min(50, Math.max(1, now - (lastFrameMsRef.current || now)));
      lastFrameMsRef.current = now;
      const vp = prefsRef.current;
      const nodes = graphNodesRef.current;

      if (vp.orbitEnabled && vp.orbitSpeed > 0 && !draggingNodeIdRef.current && !isPanningRef.current && !frozenRef.current) {
        applyGentleOrbitStep(nodes, {
          angleRad: vp.orbitSpeed * dtMs,
          draggingNodeId: draggingNodeIdRef.current,
        });
      }

      if (vp.rightClickRepel && rightRepelRef.current.active && fgRef.current) {
        const fg = fgRef.current;
        const wc = fg.screen2GraphCoords(rightRepelRef.current.sx, rightRepelRef.current.sy);
        rightRepelRef.current.worldX = wc.x;
        rightRepelRef.current.worldY = wc.y;
        const worldRadius = 360 / Math.max(0.25, fg.zoom?.() || 1);
        applyRightClickRepelStep(nodes, {
          worldX: wc.x,
          worldY: wc.y,
          radius: worldRadius,
          strength: 18 / Math.max(0.35, Math.sqrt(fg.zoom?.() || 1)),
          dtScale: dtMs / 16.67,
        });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [prefs.orbitEnabled, prefs.orbitSpeed, prefs.rightClickRepel]);

  const scheduleFit = useCallback((delayMs = 150, durationMs = 450, padding = 48) => {
    if (fitTimerRef.current) clearTimeout(fitTimerRef.current);
    fitTimerRef.current = setTimeout(() => {
      fgRef.current?.zoomToFit(durationMs, padding);
      fitTimerRef.current = null;
    }, delayMs);
  }, []);

  const handleToggleCircleMode = useCallback(() => {
    const next = graphPrefsActions.toggleCircleMode();
    if (next.circleMode) {
      scheduleFit(450, 450, next.clockMode ? 108 : 48);
    }
  }, [scheduleFit]);

  const handleToggleFrozen = useCallback(() => {
    setFrozen((prev) => {
      const next = !prev;
      graphNodesRef.current.forEach((n) => {
        if (next) {
          if (n.fx == null && n.fy == null) {
            n.__frozenPin = true;
            n.fx = n.x;
            n.fy = n.y;
          }
          n.vx = 0;
          n.vy = 0;
        } else if (n.__frozenPin) {
          delete n.__frozenPin;
          n.fx = undefined;
          n.fy = undefined;
        }
      });
      if (!next) {
        fgRef.current?.d3ReheatSimulation();
      }
      return next;
    });
  }, []);

  const handleResetFilters = useCallback(() => {
    setSearch('');
    setDebouncedSearch('');
    setSearchOpen(false);
    setConnectionFilter('all');
    setActivePathwayId('');
    setCascadeRootId(null);
    setCascadeMode(false);
    vaultActions.clearGraphHighlight();
    if (localRootId) vaultActions.exitLocalGraph();
    scheduleFit(180, 420, 44);
  }, [localRootId, scheduleFit]);

  useEffect(() => {
    if (!focusTick || !focusNodeId || !fgRef.current) return;
    const target = graphData.nodes.find((n) => n.id === focusNodeId);
    if (target && Number.isFinite(target.x) && Number.isFinite(target.y)) {
      fgRef.current.centerAt(target.x, target.y, 600);
      fgRef.current.zoom(2.2, 600);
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

  const searchHits = useMemo(
    () => searchGraphCurios(debouncedSearch, curios, sectors, { limit: 10 }),
    [debouncedSearch, curios, sectors],
  );

  const jumpToCurioNode = useCallback((curioId) => {
    if (!curioId) return;
    // Clear blocking filters if target isn't currently visible
    const isVisibleNow = graphNodesRef.current.some((n) => n.id === curioId);
    if (!isVisibleNow) {
      setActivePathwayId('');
      setConnectionFilter('all');
      if (localRootId) vaultActions.exitLocalGraph();
    }
    setInspector({ kind: 'node', curioId });
    setSearchOpen(false);
    vaultActions.highlightGraphNodes(curios.find((c) => c.id === curioId)?.title || '');
    setTimeout(() => {
      const target = graphNodesRef.current.find((n) => n.id === curioId) || positionsRef.current.get(curioId);
      if (target && Number.isFinite(target.x) && Number.isFinite(target.y) && fgRef.current) {
        fgRef.current.centerAt(target.x, target.y, 500);
        fgRef.current.zoom(2.0, 500);
      }
    }, 80);
  }, [curios, localRootId]);

  const handleSelectSearchHit = useCallback((hit) => {
    setSearch(hit.title);
    setDebouncedSearch(hit.title);
    jumpToCurioNode(hit.id);
  }, [jumpToCurioNode]);

  const paintNode = useCallback((node, ctx, globalScale) => {
    positionsRef.current.set(node.id, { x: node.x, y: node.y });
    const r = getGraphNodeRadius(node, { compactDots: compactConstellation });
    const matchesSearch = Boolean(q && (
      node.label.toLowerCase().includes(q)
      || (Array.isArray(node.mandatoryKeywords) && node.mandatoryKeywords.some((k) => k.toLowerCase().includes(q)))
      || (Array.isArray(node.examinerTraps) && node.examinerTraps.some((t) => t.toLowerCase().includes(q)))
    ));
    const isHertaHit = highlightSet.has(node.id);
    const isInspected = inspector?.kind === 'node' && inspector.curioId === node.curioId;
    const isSelected = selectedSet.has(node.id) || isInspected;
    const isWireSrc = wireSourceId === node.id;
    const cascadeDepth = cascade ? cascade.depthById.get(node.id) : undefined;
    const inCascade = cascade ? cascadeDepth !== undefined : true;
    const isFocusedNode = isSelected || isHertaHit || matchesSearch || isWireSrc || hoverId === node.id;
    const isDimmed = (cascade && !inCascade)
      || (neighborSet && !neighborSet.has(node.id))
      || (q && !matchesSearch)
      || (highlightSet.size > 0 && !isHertaHit && !q);

    const vp = prefsRef.current;
    const curTheme = themeRef.current;
    const clockDim = vp.clockMode && !isFocusedNode ? 0.42 : 1;
    const glowActive = (vp.breathingGlow ?? (curTheme !== 'daylight')) && curTheme !== 'daylight';
    const pulse = glowActive ? (0.5 + 0.5 * Math.sin(performance.now() * 0.0022)) : 0;

    ctx.save();
    ctx.globalAlpha = (isDimmed ? (isDaylight ? 0.18 : 0.12) : 1) * clockDim;

    if (isFocusedNode || (cascade && inCascade) || (glowActive && !isDimmed && (node.type === 'sector' || node.tier === 1))) {
      ctx.beginPath();
      const extraR = isFocusedNode ? (compactConstellation ? 4.2 : 5.5) : (2.2 + pulse * 3.8);
      ctx.arc(node.x, node.y, r + extraR, 0, Math.PI * 2);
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
      } else if (isFocusedNode || (cascade && inCascade)) {
        ctx.fillStyle = cascade && inCascade
          ? `${getCascadeColor(cascadeDepth)}44`
          : isSelected
            ? 'rgba(34,211,238,0.38)'
            : isHertaHit
              ? 'rgba(234,179,8,0.28)'
              : isWireSrc
                ? 'rgba(34,211,238,0.35)'
                : 'rgba(139,92,246,0.26)';
      } else {
        ctx.fillStyle = withAlpha(node.color, 0.10 + pulse * 0.16);
      }
      ctx.fill();
    }

    if (node.type === 'tag') {
      ctx.save();
      ctx.translate(node.x, node.y);
      ctx.rotate(Math.PI / 4);
      if (glowActive) {
        ctx.shadowColor = node.color;
        ctx.shadowBlur = 4 + pulse * 4;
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
      if (glowActive) {
        ctx.shadowColor = '#22d3ee';
        ctx.shadowBlur = 6 + pulse * 4;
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
      } else if (compactConstellation || glowActive) {
        if (glowActive) {
          ctx.shadowColor = cascade && inCascade ? getCascadeColor(cascadeDepth) : node.color;
          const baseBlur = node.type === 'sector' || (node.degree || 0) >= 3 || node.tier === 1 ? 10 : 5;
          ctx.shadowBlur = baseBlur + pulse * 6;
        }
        ctx.fillStyle = node.type === 'sector'
          ? (compactConstellation ? `${node.color}42` : '#12121f')
          : (cascade && inCascade ? getCascadeColor(cascadeDepth) : node.color);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.lineWidth = isSelected ? 2.6 : node.type === 'sector' ? 2.0 : (compactConstellation ? 0.9 : 1.8);
        ctx.strokeStyle = isSelected
          ? '#22d3ee'
          : isHertaHit
            ? '#eab308'
            : cascade && inCascade
              ? getCascadeColor(cascadeDepth)
              : (node.type === 'sector' ? node.color : (compactConstellation ? 'rgba(9,9,15,0.55)' : (node.ringColor || '#09090f')));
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
    const showThisLabel = prefs.showLabels && (!isDimmed || isHover) && (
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
  }, [q, highlightSet, selectedSet, wireSourceId, neighborSet, hoverId, prefs.showLabels, cascade, isDaylight, compactConstellation, localRootId, inspector]);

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
      if (node.type !== 'curio' || node.isEphemeral) {
        return vaultActions.toast('Wire Mode connects Vault Curio nodes — click a Curio circle.', 'warn');
      }
      if (!wireSourceId) {
        setWireSourceId(node.id);
      } else if (wireSourceId === node.id) {
        setWireSourceId(null);
      } else {
        const pairKey = getSynapsePairKey(wireSourceId, node.id);
        const existingSyn = synapses.find((x) => getSynapsePairKey(x.source, x.target) === pairKey) || null;
        setWireDraft({
          sourceId: wireSourceId,
          targetId: node.id,
          type: existingSyn?.type === 'synapse' ? 'synapse' : 'intra',
          label: existingSyn?.label || '',
          mechanism: existingSyn?.mechanism || '',
          existingSynapseId: existingSyn?.id || null,
        });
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
        setInspector({ kind: 'node', curioId: node.curioId });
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
  }, [wireMode, wireSourceId, selectMode, cascadeMode, curios, synapses, onOpenModel]);

  const handleLinkClick = useCallback((link) => {
    if (!link) return;
    const sId = idOf(link.source);
    const tId = idOf(link.target);
    const isCurioPair = curios.some((c) => c.id === sId) && curios.some((c) => c.id === tId);
    if (!isCurioPair) return;
    setInspector({ kind: 'edge', edge: link });
  }, [curios]);

  const getLinkColor = useCallback((l) => {
    const s = idOf(l.source);
    const t = idOf(l.target);
    const isSynapse = l.edgeType === 'synapse';
    const isInspectedEdge = inspector?.kind === 'edge' && (
      inspector.edge.id === l.id
      || (inspector.edge.synapseId && inspector.edge.synapseId === l.synapseId)
    );
    const isHoveredEdge = hoveredLinkId && hoveredLinkId === l.id;
    const clockDim = prefsRef.current.clockMode && !isInspectedEdge && !isHoveredEdge ? 0.42 : 1;

    if (isDaylight) {
      if (isInspectedEdge || isHoveredEdge) return '#4f46e5';
      if (cascade) {
        const key = `${[s, t].sort().join('--')}:${l.kind || ''}`;
        return cascade.affectedEdgeSet.has(key) ? '#4f46e5' : 'rgba(148, 163, 184, 0.14)';
      }
      const hi = !neighborSet || (neighborSet.has(s) && neighborSet.has(t));
      if (neighborSet && hi) return isSynapse ? '#b45309' : '#4f46e5';
      if (isSynapse) return withAlpha('#d97706', (hi ? 0.88 : 0.18) * clockDim);
      if (l.kind === 'model') return withAlpha('#0284c7', (hi ? 0.85 : 0.14) * clockDim);
      if (l.kind === 'curio' || l.kind === 'wiki') return withAlpha('#4f46e5', (hi ? 0.72 : 0.14) * clockDim);
      if (l.kind === 'tag') return withAlpha('#0d9488', (hi ? 0.65 : 0.14) * clockDim);
      return withAlpha('#94a3b8', (hi ? 0.85 : 0.18) * clockDim);
    }

    if (isInspectedEdge || isHoveredEdge) return '#22d3ee';
    if (cascade) {
      const key = `${[s, t].sort().join('--')}:${l.kind || ''}`;
      return cascade.affectedEdgeSet.has(key) ? 'rgba(34,211,238,0.82)' : 'rgba(148,163,184,0.04)';
    }
    const hi = !neighborSet || (neighborSet.has(s) && neighborSet.has(t));
    if (isSynapse) return withAlpha('#fbbf24', (hi ? 0.82 : 0.12) * clockDim);
    if (l.kind === 'model') return withAlpha('#22d3ee', (hi ? 0.75 : 0.08) * clockDim);
    if (l.kind === 'curio' || l.kind === 'wiki') return withAlpha('#8b5cf6', (hi ? 0.62 : 0.08) * clockDim);
    if (l.kind === 'tag') return withAlpha('#2dd4bf', (hi ? 0.38 : 0.05) * clockDim);
    return withAlpha('#94a3b8', (hi ? 0.30 : 0.05) * clockDim);
  }, [cascade, neighborSet, isDaylight, inspector, hoveredLinkId]);

  const getLinkWidth = useCallback((l) => {
    const isInspectedEdge = inspector?.kind === 'edge' && inspector.edge.id === l.id;
    const isHoveredEdge = hoveredLinkId && hoveredLinkId === l.id;
    if (isInspectedEdge || isHoveredEdge) return l.edgeType === 'synapse' ? 3.2 : 2.6;
    if (l.edgeType === 'synapse') return 2.4;
    if (isDaylight) return (l.kind === 'model' || l.kind === 'curio' || l.kind === 'wiki' ? 1.75 : 1.25);
    return (l.kind === 'model' || l.kind === 'curio' || l.kind === 'wiki' ? 1.6 : 1);
  }, [isDaylight, inspector, hoveredLinkId]);

  const paintLinkLabel = useCallback((link, ctx, globalScale) => {
    if (!link?.label) return;
    const isInspectedEdge = inspector?.kind === 'edge' && inspector.edge.id === link.id;
    const isHoveredEdge = hoveredLinkId && hoveredLinkId === link.id;
    const show = isInspectedEdge || isHoveredEdge || (link.edgeType === 'synapse' && globalScale >= 1.25);
    if (!show) return;
    const s = link.source;
    const t = link.target;
    if (!s || !t || !Number.isFinite(s.x) || !Number.isFinite(t.x)) return;

    const mx = (s.x + t.x) * 0.5;
    const my = (s.y + t.y) * 0.5;
    const sqrtScale = Math.sqrt(Math.max(0.6, globalScale));
    const fontSize = Math.max(6, 9 / sqrtScale);
    const label = link.label.length > 26 ? `${link.label.slice(0, 24)}…` : link.label;

    ctx.save();
    ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
    const padX = Math.max(2.5, 4 / sqrtScale);
    const padY = Math.max(1.2, 1.8 / sqrtScale);
    const w = ctx.measureText(label).width + padX * 2;
    const h = fontSize + padY * 2;
    drawRoundedRect(ctx, mx - w / 2, my - h / 2, w, h, Math.max(2, 3 / sqrtScale));
    if (isDaylight) {
      ctx.fillStyle = 'rgba(254, 243, 199, 0.94)';
      ctx.fill();
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = Math.max(0.6, 0.9 / sqrtScale);
      ctx.stroke();
      ctx.fillStyle = '#92400e';
    } else {
      ctx.fillStyle = 'rgba(9, 9, 15, 0.88)';
      ctx.fill();
      ctx.strokeStyle = isInspectedEdge || isHoveredEdge ? '#22d3ee' : 'rgba(251, 191, 36, 0.65)';
      ctx.lineWidth = Math.max(0.5, 0.8 / sqrtScale);
      ctx.stroke();
      ctx.fillStyle = isInspectedEdge || isHoveredEdge ? '#67e8f9' : '#fde68a';
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, mx, my + 0.3);
    ctx.restore();
  }, [inspector, hoveredLinkId, isDaylight]);

  const handleRenderFramePost = useCallback((ctx, globalScale) => {
    const vp = prefsRef.current;
    if (vp.clockMode) {
      const bounds = computeGraphBounds(graphNodesRef.current);
      drawAnalogClockOverlay(ctx, {
        cx: bounds.cx,
        cy: bounds.cy,
        radius: bounds.clockDiameter * 0.5,
        globalScale,
        date: new Date(),
        theme: themeRef.current,
      });
    }
    if (vp.rightClickRepel && rightRepelRef.current.active) {
      const r = 360 / Math.max(0.25, globalScale || 1);
      ctx.save();
      ctx.beginPath();
      ctx.arc(rightRepelRef.current.worldX, rightRepelRef.current.worldY, r, 0, Math.PI * 2);
      ctx.strokeStyle = themeRef.current === 'daylight' ? 'rgba(79, 70, 229, 0.35)' : 'rgba(34, 211, 238, 0.38)';
      ctx.lineWidth = Math.max(0.8, 1.5 / Math.max(0.35, globalScale || 1));
      ctx.setLineDash([6, 6]);
      ctx.stroke();
      ctx.fillStyle = themeRef.current === 'daylight' ? 'rgba(79, 70, 229, 0.05)' : 'rgba(34, 211, 238, 0.06)';
      ctx.fill();
      ctx.restore();
    }
  }, []);

  const handleSaveSynapseFromInspector = useCallback((payload) => {
    vaultActions.ensureCurioLink(payload.source, payload.target, { silent: true });
    const saved = synapseActions.upsertSynapse(payload);
    if (!saved) return;
    setInspector({
      kind: 'edge',
      edge: {
        id: saved.id,
        source: saved.source,
        target: saved.target,
        kind: saved.type === 'synapse' ? 'synapse' : 'curio',
        edgeType: saved.type,
        synapseId: saved.id,
        label: saved.label,
        mechanism: saved.mechanism,
      },
    });
    vaultActions.toast(`Saved ${saved.type === 'synapse' ? 'Cross-Syllabus Synapse' : 'Intra-Chapter Link'}.`, 'success');
  }, []);

  const handleRemoveLinkFromInspector = useCallback((edge) => {
    const sId = idOf(edge.source);
    const tId = idOf(edge.target);
    if (edge.synapseId) synapseActions.deleteSynapse(edge.synapseId);
    vaultActions.removeCurioLink(sId, tId);
    setInspector(null);
  }, []);

  const handleSavePathwaySubmit = (e) => {
    e.preventDefault();
    if (!pathwayName.trim()) return;
    const nodeIds = selectedIds.length > 0
      ? selectedIds
      : graphData.nodes.filter((n) => n.type === 'curio').map((n) => n.id);
    if (nodeIds.length === 0) {
      vaultActions.toast('Select or display at least one Curio to save a pathway.', 'warn');
      return;
    }
    const idSet = new Set(nodeIds);
    const edgeIds = graphData.links
      .filter((l) => idSet.has(idOf(l.source)) && idSet.has(idOf(l.target)))
      .map((l) => l.synapseId || l.id)
      .filter(Boolean);
    const saved = synapseActions.savePathway({
      name: pathwayName.trim(),
      subject: pathwaySubject.trim(),
      nodeIds,
      edgeIds,
    });
    if (saved) {
      setActivePathwayId(saved.id);
      setPathwayName('');
      setPathwaySubject('');
      setSavingPathway(false);
      vaultActions.toast(`Saved pathway "${saved.name}" (${saved.nodeIds.length} nodes).`, 'success');
      scheduleFit(150, 420, 56);
    }
  };

  const selectedCurios = useMemo(
    () => selectedIds.map((id) => curios.find((c) => c.id === id)).filter(Boolean),
    [selectedIds, curios],
  );

  const localRootNode = localRootId ? graphData.nodes.find((n) => n.id === localRootId) : null;
  const localRoot = localRootId
    ? (curios.find((c) => c.id === localRootId) || (localRootNode ? { title: localRootNode.label } : { title: localRootId }))
    : null;
  const cascadeRoot = cascadeRootId ? [...curios, ...tempCurios].find((c) => c.id === cascadeRootId) : null;

  const wireSrcCurio = wireDraft ? curios.find((c) => c.id === wireDraft.sourceId) : null;
  const wireTgtCurio = wireDraft ? curios.find((c) => c.id === wireDraft.targetId) : null;

  const needsContinuousRedraw = Boolean(
    prefs.clockMode
    || (prefs.orbitEnabled && prefs.orbitSpeed > 0)
    || effectiveBreathingGlow
    || prefs.rightClickRepel,
  );

  const handleContainerPointerDown = (e) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    if (e.button === 2 && prefsRef.current.rightClickRepel) {
      rightRepelRef.current.active = true;
      rightRepelRef.current.sx = e.clientX - rect.left;
      rightRepelRef.current.sy = e.clientY - rect.top;
    } else if (e.button === 0 && e.target.tagName === 'CANVAS' && !draggingNodeIdRef.current) {
      isPanningRef.current = true;
    }
  };

  const handleContainerPointerMove = (e) => {
    if (!rightRepelRef.current.active) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    rightRepelRef.current.sx = e.clientX - rect.left;
    rightRepelRef.current.sy = e.clientY - rect.top;
  };

  const handleContextMenu = (e) => {
    if (prefsRef.current.rightClickRepel) {
      e.preventDefault();
    }
  };

  return (
    <div
      ref={containerRef}
      data-graph-canvas="true"
      onPointerDown={handleContainerPointerDown}
      onPointerMove={handleContainerPointerMove}
      onContextMenu={handleContextMenu}
      className={isDaylight ? 'relative w-full h-full overflow-hidden' : 'relative w-full h-full overflow-hidden bg-void/40'}
      style={isDaylight ? {
        backgroundColor: '#f8fafc',
        backgroundImage: 'radial-gradient(#cbd5e1 1.2px, transparent 1.2px)',
        backgroundSize: '24px 24px',
      } : undefined}
    >
      {graphReady && (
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
          onNodeDrag={(n) => { draggingNodeIdRef.current = n?.id || null; isPanningRef.current = false; }}
          onNodeDragEnd={(n) => {
            draggingNodeIdRef.current = null;
            if (frozenRef.current && n) {
              n.fx = n.x;
              n.fy = n.y;
            }
          }}
          onBackgroundClick={() => {
            setInspector(null);
            setSearchOpen(false);
          }}
          onLinkClick={handleLinkClick}
          onLinkHover={(l) => setHoveredLinkId(l?.id || null)}
          linkHoverPrecision={6}
          linkColor={getLinkColor}
          linkWidth={getLinkWidth}
          linkCanvasObjectMode={() => 'after'}
          linkCanvasObject={paintLinkLabel}
          linkLineDash={(l) => (l.kind === 'ghost' ? [4, 4] : null)}
          linkDirectionalArrowLength={(l) => (prefs.showArrows && l.directed ? 5 : 0)}
          linkDirectionalArrowRelPos={0.82}
          onRenderFramePost={handleRenderFramePost}
          d3VelocityDecay={circleMode ? CIRCLE_VELOCITY_DECAY : DEFAULT_VELOCITY_DECAY}
          autoPauseRedraw={!needsContinuousRedraw}
          cooldownTicks={frozen ? 0 : (circleMode ? 220 : 140)}
        />
      )}

      {/* Top HUD Controls */}
      <div className="absolute top-3 left-3 right-3 flex flex-wrap items-start justify-between gap-2 pointer-events-none max-w-full z-10">
        <div className="flex flex-wrap items-center gap-1.5 pointer-events-auto max-w-full">
          {/* Debounced Multi-Field Search */}
          <div ref={searchWrapRef} className="relative">
            <input
              value={search}
              onFocus={() => setSearchOpen(true)}
              onChange={(e) => { setSearch(e.target.value); setSearchOpen(true); }}
              placeholder="Highlight node..."
              aria-label="Search nodes, keywords, and traps"
              className="input-hud !w-36 sm:!w-44 !py-1.5 !text-xs !rounded-lg backdrop-blur-md"
            />
            {searchOpen && debouncedSearch.trim().length > 0 && (
              <div
                data-search-dropdown="true"
                className="absolute top-full left-0 mt-1 w-72 sm:w-80 max-w-[calc(100vw-1.5rem)] max-h-72 overflow-y-auto glass-strong rounded-xl p-1.5 shadow-2xl border border-violet-500/35 z-30 space-y-1"
              >
                {searchHits.length === 0 ? (
                  <div className="px-2.5 py-2 text-[11px] font-mono text-slate-400">
                    No matching title, keyword, tag, or trap.
                  </div>
                ) : searchHits.map((hit) => {
                  const st = getSectorStyle(hit.sectorColor);
                  return (
                    <button
                      key={hit.id}
                      type="button"
                      onClick={() => handleSelectSearchHit(hit)}
                      className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-white/5 transition-colors cursor-pointer space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-white truncate">{hit.title}</span>
                        <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-violet-500/15 text-violet-300 border border-violet-500/35 shrink-0">
                          T{hit.tier}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1 text-[10px] font-mono">
                        <span className={`px-1 py-0.2 rounded border ${st.badge}`}>{hit.sectorIcon} {hit.sectorName}</span>
                        {hit.tags?.slice(0, 2).map((tag) => (
                          <span key={tag} data-curio-tag="true" className="px-1 py-0.2 rounded bg-void border border-slate-800 text-slate-400">#{tag}</span>
                        ))}
                      </div>
                      {hit.matchedField !== 'title' && (
                        <div className="text-[10px] font-mono text-cyan-300 truncate">
                          {hit.matchedField}: {hit.matchedSnippet}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <select
            aria-label="Connection filter"
            value={connectionFilter}
            onChange={(e) => setConnectionFilter(e.target.value)}
            className="input-hud !w-auto !py-1.5 !px-2 !text-[10px] font-mono !rounded-lg backdrop-blur-md"
          >
            <option value="all">All Links</option>
            <option value="synapse">Synapses Only</option>
            <option value="intra">Intra Only</option>
          </select>

          <select
            aria-label="Pathway filter"
            value={activePathwayId}
            onChange={(e) => {
              const id = e.target.value;
              setActivePathwayId(id);
              if (id) scheduleFit(150, 420, 56);
            }}
            className="input-hud !w-auto !max-w-36 !py-1.5 !px-2 !text-[10px] font-mono !rounded-lg backdrop-blur-md"
          >
            <option value="">Pathway: All</option>
            {pathways.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setSavingPathway((v) => !v)}
            title="Save current selection or visible nodes as a named Pathway"
            className={`btn !py-1.5 !px-2 !text-[10px] cursor-pointer ${savingPathway ? 'chip-active' : ''}`}
          >
            + Path
          </button>

          {activePathway && (
            <button
              type="button"
              onClick={() => {
                synapseActions.deletePathway(activePathway.id);
                setActivePathwayId('');
                vaultActions.toast(`Deleted pathway "${activePathway.name}".`, 'info');
              }}
              title="Delete active pathway"
              className="btn btn-danger !py-1.5 !px-2 !text-[10px] cursor-pointer"
            >
              ✕
            </button>
          )}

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
          <button
            type="button"
            data-physics-toggle="true"
            aria-pressed={frozen}
            onClick={handleToggleFrozen}
            title="Toggle live physics simulation or freeze node positions"
            className={`btn !py-1.5 cursor-pointer ${frozen ? '!border-cyan-400/60 !bg-cyan-500/15 !text-cyan-200' : ''}`}
          >
            {frozen ? '❄ Frozen' : '⚡ Physics'}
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
          <button
            type="button"
            onClick={handleResetFilters}
            title="Reset search, pathway, connection filter, and focus bubble"
            className="btn !py-1.5 !px-2 !text-[10px] cursor-pointer"
          >
            ↺ Reset
          </button>
          <select
            aria-label="Graph node color mode"
            value={prefs.colorMode || 'sm2'}
            onChange={(e) => updatePrefs({ colorMode: e.target.value })}
            className="input-hud !w-auto !py-1.5 !px-2 !text-[10px] font-mono !rounded-lg backdrop-blur-md"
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
              <span>Focus: "{highlightQuery}" ({highlightSet.size})</span>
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

      {/* Inline Save Pathway Popover */}
      {savingPathway && (
        <form
          onSubmit={handleSavePathwaySubmit}
          className="absolute top-36 sm:top-16 left-3 z-20 glass-strong rounded-xl p-3 w-72 max-w-[calc(100vw-1.5rem)] space-y-2 border border-violet-500/40 shadow-2xl"
        >
          <div className="flex items-center justify-between">
            <span className="hud-label">Save Pathway</span>
            <button type="button" onClick={() => setSavingPathway(false)} className="text-xs text-slate-400 hover:text-white cursor-pointer">✕</button>
          </div>
          <input
            autoFocus
            required
            value={pathwayName}
            onChange={(e) => setPathwayName(e.target.value)}
            placeholder="e.g. Energetics & Transport"
            className="input-hud !py-1.5 text-xs"
          />
          <input
            value={pathwaySubject}
            onChange={(e) => setPathwaySubject(e.target.value)}
            placeholder="Subject (optional)"
            className="input-hud !py-1.5 text-xs"
          />
          <div className="text-[10px] font-mono text-slate-400">
            Includes {selectedIds.length > 0 ? `${selectedIds.length} selected` : `${graphData.nodes.filter((n) => n.type === 'curio').length} visible`} Curios.
          </div>
          <button type="submit" className="btn btn-primary w-full !py-1.5 text-xs cursor-pointer">Save Pathway</button>
        </form>
      )}

      {/* Inline Wire Synapse Composer Popover */}
      {wireDraft && wireSrcCurio && wireTgtCurio && (
        <div
          data-wire-composer="true"
          className="fixed md:absolute inset-x-3 bottom-20 md:bottom-auto md:top-16 md:left-1/2 md:-translate-x-1/2 md:w-96 z-30 glass-strong rounded-2xl p-3.5 border border-amber-400/55 shadow-2xl space-y-2.5 animate-in"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="hud-label !text-amber-300">Wire Connection</span>
            <button type="button" onClick={() => setWireDraft(null)} className="text-xs text-slate-400 hover:text-white cursor-pointer">✕</button>
          </div>
          <div className="text-xs font-bold text-white truncate">
            {wireSrcCurio.title} <span className="text-amber-300">➔</span> {wireTgtCurio.title}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setWireDraft((d) => ({ ...d, type: 'intra' }))}
              className={`btn !py-1 !text-[10px] cursor-pointer ${wireDraft.type === 'intra' ? 'chip-active' : ''}`}
            >
              Intra-Chapter
            </button>
            <button
              type="button"
              onClick={() => setWireDraft((d) => ({ ...d, type: 'synapse' }))}
              className={`btn !py-1 !text-[10px] cursor-pointer ${wireDraft.type === 'synapse' ? '!border-amber-400/70 !bg-amber-500/20 !text-amber-200 font-bold' : ''}`}
            >
              ✦ Cross-Syllabus Synapse
            </button>
          </div>
          <input
            value={wireDraft.label}
            onChange={(e) => setWireDraft((d) => ({ ...d, label: e.target.value }))}
            placeholder="Relation label (e.g. releases ATP for)"
            className="input-hud !py-1.5 text-xs"
          />
          <textarea
            rows={2}
            value={wireDraft.mechanism}
            onChange={(e) => setWireDraft((d) => ({ ...d, mechanism: e.target.value }))}
            placeholder="Mechanism explanation (optional)"
            className="input-hud text-xs"
          />
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                vaultActions.ensureCurioLink(wireDraft.sourceId, wireDraft.targetId);
                setWireDraft(null);
              }}
              className="btn flex-1 !py-1.5 !text-[11px] cursor-pointer"
            >
              Quick Link
            </button>
            <button
              type="button"
              onClick={() => {
                vaultActions.ensureCurioLink(wireDraft.sourceId, wireDraft.targetId, { silent: true });
                const saved = synapseActions.upsertSynapse({
                  id: wireDraft.existingSynapseId || undefined,
                  source: wireDraft.sourceId,
                  target: wireDraft.targetId,
                  type: wireDraft.type,
                  label: wireDraft.label.trim(),
                  mechanism: wireDraft.mechanism.trim(),
                });
                setWireDraft(null);
                if (saved) vaultActions.toast(`Linked as ${saved.type === 'synapse' ? 'Synapse' : 'Intra'}.`, 'success');
              }}
              className="btn btn-primary flex-1 !py-1.5 !text-[11px] cursor-pointer"
            >
              Save Link
            </button>
            {wireSrcCurio.linkedIds?.includes(wireTgtCurio.id) && (
              <button
                type="button"
                onClick={() => {
                  if (wireDraft.existingSynapseId) synapseActions.deleteSynapse(wireDraft.existingSynapseId);
                  vaultActions.removeCurioLink(wireDraft.sourceId, wireDraft.targetId);
                  setWireDraft(null);
                }}
                className="btn btn-danger !py-1.5 !px-2 !text-[11px] cursor-pointer"
              >
                Unlink
              </button>
            )}
          </div>
        </div>
      )}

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
          className="absolute top-28 sm:top-16 left-3 glass-strong border border-amber-400/50 rounded-xl p-2.5 flex gap-1.5 z-20"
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
        <div className="absolute bottom-14 left-1/2 -translate-x-1/2 glass-strong border border-cyan-400/50 rounded-2xl px-3 py-2 flex flex-wrap items-center gap-2 z-10 shadow-xl max-w-[92%]">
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

      {/* Forces / View Settings Popover */}
      {showSettings && (
        <div
          data-forces-popover="true"
          className="absolute top-44 sm:top-16 left-3 glass-strong rounded-xl p-3 w-64 max-w-[calc(100vw-1.5rem)] max-h-[64dvh] overflow-y-auto space-y-2.5 z-20 text-xs font-mono"
        >
          {[
            ['showSectors', 'Sector Hubs'], ['showTags', '#Tag Diamonds'], ['showModels', '3D Model Nodes'],
            ['showGhosts', 'Ghost [[Links]]'], ['showOrphans', 'Orphan Nodes'], ['showArrows', 'Wiki Arrows'], ['showLabels', 'Node Labels'],
          ].map(([k, lbl]) => (
            <label key={k} className="flex items-center justify-between text-slate-300 cursor-pointer">
              <span>{lbl}</span>
              <input type="checkbox" checked={prefs[k]} onChange={(e) => updatePrefs({ [k]: e.target.checked })} />
            </label>
          ))}

          <div className="pt-2 border-t border-slate-800 space-y-2">
            <div className="hud-label">Constellation &amp; View</div>
            <label className="flex items-center justify-between text-slate-300 cursor-pointer">
              <span>Compact Constellation Dots</span>
              <input
                type="checkbox"
                checked={prefs.compactDots}
                onChange={(e) => updatePrefs({ compactDots: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between text-slate-300 cursor-pointer">
              <span>◷ Clock Mode</span>
              <input
                type="checkbox"
                checked={prefs.clockMode}
                onChange={(e) => updatePrefs({ clockMode: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between text-slate-300 cursor-pointer">
              <span>Graph Orbit</span>
              <input
                type="checkbox"
                checked={prefs.orbitEnabled}
                onChange={(e) => updatePrefs({ orbitEnabled: e.target.checked })}
              />
            </label>
            <label className="block">
              <div className="flex justify-between text-[10px] text-slate-400">
                <span>Orbit Speed</span>
                <span>{prefs.orbitSpeed.toFixed(5)} rad/ms</span>
              </div>
              <input
                type="range"
                min="0"
                max="0.001"
                step="0.00001"
                value={prefs.orbitSpeed}
                onChange={(e) => updatePrefs({ orbitSpeed: Number(e.target.value) }, { debounceMs: 150 })}
                className="w-full"
              />
            </label>
            <label className="flex items-center justify-between text-slate-300 cursor-pointer">
              <span>Breathing Glow</span>
              <input
                type="checkbox"
                checked={prefs.breathingGlow ?? !isDaylight}
                onChange={(e) => updatePrefs({ breathingGlow: e.target.checked })}
              />
            </label>
            <label className="flex items-center justify-between text-slate-300 cursor-pointer">
              <span>Right-Click Repel</span>
              <input
                type="checkbox"
                checked={prefs.rightClickRepel}
                onChange={(e) => updatePrefs({ rightClickRepel: e.target.checked })}
              />
            </label>
          </div>

          <div className="pt-2 border-t border-slate-800 space-y-2">
            <div className="hud-label">Physics</div>
            <label className="block">
              <div className="flex justify-between text-[10px] text-slate-400"><span>Repulsion</span><span>{prefs.repel}</span></div>
              <input type="range" min="80" max="900" value={prefs.repel} onChange={(e) => updatePrefs({ repel: Number(e.target.value) }, { debounceMs: 150 })} className="w-full" />
            </label>
            <label className="block">
              <div className="flex justify-between text-[10px] text-slate-400"><span>Link Distance</span><span>{prefs.distance}</span></div>
              <input type="range" min="30" max="260" value={prefs.distance} onChange={(e) => updatePrefs({ distance: Number(e.target.value) }, { debounceMs: 150 })} className="w-full" />
            </label>
            <label className="block">
              <div className="flex justify-between text-[10px] text-slate-400"><span>Central Gravity</span><span>{prefs.centralGravity.toFixed(2)}</span></div>
              <input type="range" min="0" max="0.40" step="0.01" value={prefs.centralGravity} onChange={(e) => updatePrefs({ centralGravity: Number(e.target.value) }, { debounceMs: 150 })} className="w-full" />
            </label>
          </div>

          <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-2">
            <span
              data-graph-autosave="true"
              className={`inline-flex items-center gap-1.5 text-[10px] font-mono ${
                prefsSaveState === 'saving' ? 'text-amber-300' : 'text-emerald-300'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${prefsSaveState === 'saving' ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'}`} />
              <span>{prefsSaveState === 'saving' ? 'Saving…' : 'Auto-saved'}</span>
            </span>
            <button
              type="button"
              onClick={handleResetGraphDefaults}
              className="btn !py-1 !px-2 !text-[10px] cursor-pointer"
            >
              Reset Defaults
            </button>
          </div>
        </div>
      )}

      {/* Responsive Node & Synapse Inspector Drawer */}
      <GraphInspectorDrawer
        selection={inspector}
        curios={curios}
        sectors={sectors}
        allLinks={baseGraphData.links}
        onClose={() => setInspector(null)}
        onSelectEdge={(edge) => setInspector({ kind: 'edge', edge })}
        onJumpToNode={jumpToCurioNode}
        onSaveSynapse={handleSaveSynapseFromInspector}
        onRemoveLink={handleRemoveLinkFromInspector}
        onRepairCurio={(id) => vaultActions.jumpToRepair(id)}
        onEditCurio={(id) => vaultActions.editCurio(id)}
        onFocusBubble={(id) => {
          vaultActions.openLocalGraph(id);
          vaultActions.toast('Focus Bubble locked (1-hop).', 'info');
        }}
      />

      {/* Bottom Stats, Edge Legend & Zoom */}
      <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div
          data-graph-counter="true"
          className="px-2.5 py-1 rounded-lg glass text-[10px] font-mono text-slate-300 flex flex-wrap items-center gap-2"
        >
          <span>{graphData.nodes.length} nodes • {graphData.links.length} edges • {graphData.synapseCount} synapses</span>
          <span className="hidden sm:inline-flex items-center gap-1.5 pl-2 border-l border-slate-700/70">
            <span className="inline-flex items-center gap-1">
              <span className={`w-2.5 h-0.5 rounded ${isDaylight ? 'bg-slate-400' : 'bg-violet-400'}`} />
              <span>Intra</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className={`w-2.5 h-0.5 rounded ${isDaylight ? 'bg-amber-600' : 'bg-amber-400'}`} />
              <span>Synapse</span>
            </span>
          </span>
        </div>
        <div className="flex items-center gap-1 pointer-events-auto">
          <button type="button" onClick={() => fgRef.current?.zoom((fgRef.current.zoom() || 1) * 1.25, 220)} className="btn !px-2 !py-1 cursor-pointer">+</button>
          <button type="button" onClick={() => fgRef.current?.zoom((fgRef.current.zoom() || 1) * 0.8, 220)} className="btn !px-2 !py-1 cursor-pointer">−</button>
          <button type="button" onClick={() => fgRef.current?.zoomToFit(400, prefs.clockMode ? 108 : 48)} className="btn !px-2 !py-1 cursor-pointer">⛶ Fit View</button>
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
