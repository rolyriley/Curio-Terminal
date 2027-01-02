import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { timerStore, timerActions, formatMMSS } from '../../store/timerStore.js';
import { hertaActions } from '../../store/hertaStore.js';
import { sandboxStore, sandboxActions } from '../../store/sandboxStore.js';
import { mqttActions } from '../../store/mqttStore.js';
import {
  settingsStore,
  updateSettings,
  getAvailableModelGroups,
  toggleLocalLabMode,
  setWorkspacePreset,
} from '../../services/settings.js';
import { rankCommands } from '../../lib/fuzzySearch.js';
import { UNASSIGNED_SECTOR } from '../../lib/constants.js';
import { connectGoogleCalendar, disconnectGoogleCalendar, gcalStore } from '../../services/googleCalendar.js';

const TAB_COMMANDS = [
  { id: 'tab-graph', group: 'Tabs', icon: '🕸', title: 'Knowledge Graph', subtitle: 'Interactive node map', keywords: ['graph', 'nodes', 'network', 'tab', 'switch'], tab: 'graph' },
  { id: 'tab-desmos', group: 'Tabs', icon: '📈', title: 'Open Desmos', subtitle: 'Built-in Desmos 2D / 3D / Geometry graphing lab (API v1.12)', keywords: ['desmos', 'graph', 'plot', '2d', '3d', 'geometry', 'math', 'calculator', 'open'], tab: 'desmos' },
  { id: 'tab-lab', group: 'Tabs', icon: '🧊', title: '3D Hologram Lab', subtitle: 'CAD mesh viewer & DFM tools', keywords: ['3d', 'stl', 'glb', 'cad', 'hologram', 'lab', 'tab'], tab: 'lab' },
  { id: 'tab-telemetry', group: 'Tabs', icon: '📡', title: 'Hardware Telemetry', subtitle: 'MQTT bridge & live sensors', keywords: ['mqtt', 'esp32', 'telemetry', 'hardware', 'sensors', 'tab'], tab: 'telemetry' },
  { id: 'tab-vault', group: 'Tabs', icon: '◈', title: 'Vault', subtitle: 'Browse and filter all Curios', keywords: ['vault', 'cards', 'curios', 'list', 'tab'], tab: 'vault' },
  { id: 'tab-repair', group: 'Tabs', icon: '⚡', title: 'Repair', subtitle: 'Active-recall drill terminal', keywords: ['repair', 'drill', 'study', 'flash', 'review', 'tab'], tab: 'repair' },
  { id: 'tab-forge', group: 'Tabs', icon: '+', title: 'Forge', subtitle: 'Create or edit a Curio card', keywords: ['forge', 'new', 'create', 'edit', 'tab'], tab: 'forge' },
  { id: 'tab-analytics', group: 'Tabs', icon: '📊', title: 'Analytics & Past Papers', subtitle: 'Error charts, 16w streak heatmap & syllabus coverage', keywords: ['analytics', 'stats', 'heatmap', 'errors', 'past paper', 'syllabus', 'streak'], tab: 'analytics' },
  { id: 'tab-kanban', group: 'Tabs', icon: '▦', title: 'Project Kanban', subtitle: 'Backlog / Doing / Done build tracker', keywords: ['kanban', 'board', 'tasks', 'projects', 'backlog'], tab: 'kanban' },
  { id: 'tab-hub', group: 'Tabs', icon: '⚙', title: 'Hub', subtitle: 'Sectors, queue, countdowns & backup', keywords: ['hub', 'sectors', 'queue', 'backup', 'export', 'import', 'tab'], tab: 'hub' },
];

export function CommandPaletteModal() {
  const open = useStore(vaultStore, (s) => s.modal === 'command-palette');
  const curios = useStore(vaultStore, (s) => s.curios);
  const sectors = useStore(vaultStore, (s) => s.sectors);
  const timer = useStore(timerStore, (s) => ({ remainingSec: s.remainingSec, running: s.running }));
  const sandboxActive = useStore(sandboxStore, (s) => s.active);
  const settings = useStore(settingsStore);
  const localLabEnabled = Boolean(settings.localLab?.enabled);
  const workspacePreset = settings.workspacePreset || 'workbench';

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef(null);
  const itemRefs = useRef([]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [open]);

  const sectorMap = useMemo(() => new Map(sectors.map((s) => [s.id, s])), [sectors]);

  const allItems = useMemo(() => {
    const closeAnd = (fn) => () => {
      vaultActions.setModal(null);
      fn();
    };

    const tabItems = TAB_COMMANDS.map((t) => ({
      ...t,
      badge: 'TAB',
      run: closeAnd(() => vaultActions.setCenterTab(t.tab)),
    }));

    const actionItems = [
      {
        id: 'act-local-lab',
        group: 'Actions',
        icon: '🧪',
        title: localLabEnabled ? 'Disable Local Lab Mode' : 'Enable Local Lab Mode',
        subtitle: 'Atomically switch MQTT + LLM to local Ubuntu / Tailscale stack',
        keywords: ['local', 'lab', 'ollama', 'tailscale', 'ubuntu', 'mqtt', 'toggle'],
        badge: localLabEnabled ? 'ON' : 'OFF',
        run: closeAnd(() => {
          const next = toggleLocalLabMode(!localLabEnabled);
          vaultActions.toast(
            next.localLab.enabled ? `Local Lab Mode ON → ${next.localLab.llmModel}` : 'Local Lab Mode OFF — restored cloud endpoints.',
            next.localLab.enabled ? 'success' : 'info',
          );
        }),
      },
      {
        id: 'act-desmos-split',
        group: 'Actions',
        icon: '📈',
        title: 'Open Desmos in Split Pane',
        subtitle: 'Pin Desmos Graphing / 3D / Geometry Lab side-by-side on desktop',
        keywords: ['desmos', 'split', 'pane', 'graph', 'plot', '2d', '3d', 'geometry'],
        badge: 'SPLIT',
        run: closeAnd(() => vaultActions.openSplitPane('desmos')),
      },
      {
        id: 'act-gcal-connect',
        group: 'Calendar',
        icon: '📅',
        title: 'Connect / Reconnect Google Calendar',
        subtitle: 'On-demand OAuth scope upgrade (stored in sessionStorage only)',
        keywords: ['google', 'calendar', 'oauth', 'connect', 'schedule', 'timetable'],
        badge: 'GCAL',
        run: closeAnd(async () => {
          try {
            await connectGoogleCalendar({ readOnly: Boolean(settings.calendar?.readOnly) });
            vaultActions.toast('Google Calendar connected.', 'success');
          } catch (err) {
            vaultActions.toast(err?.message || 'Google Calendar connect failed.', 'error');
          }
        }),
      },
      {
        id: 'act-gcal-check',
        group: 'Calendar',
        icon: '🗓',
        title: 'Check Calendar Schedule (Herta)',
        subtitle: 'Ask Herta to read today and tomorrow events',
        keywords: ['check', 'schedule', 'calendar', 'events', 'agenda', 'timetable'],
        badge: 'AI',
        run: closeAnd(() => {
          updateSettings({ ui: { dockOpen: true } });
          hertaActions.sendMessage('Check my Google Calendar events for today and tomorrow and suggest focused study blocks.');
        }),
      },
      {
        id: 'act-gcal-disconnect',
        group: 'Calendar',
        icon: '🔌',
        title: 'Disconnect Google Calendar',
        subtitle: 'Clear OAuth access token from sessionStorage',
        keywords: ['disconnect', 'logout', 'calendar', 'token', 'clear'],
        badge: 'GCAL',
        run: closeAnd(() => {
          disconnectGoogleCalendar();
          vaultActions.toast('Google Calendar disconnected.', 'info');
        }),
      },
      {
        id: 'act-sandbox-toggle',
        group: 'Actions',
        icon: '◌',
        title: sandboxActive ? 'Exit Zero-Trace Sandbox' : 'Open Zero-Trace Sandbox',
        subtitle: 'RAM-only ephemeral chat, scratchpad & graph nodes',
        keywords: ['sandbox', 'zero-trace', 'ephemeral', 'private', 'memory', 'open', 'close'],
        badge: sandboxActive ? 'ACTIVE' : 'OS',
        run: closeAnd(() => sandboxActions.toggleSandbox()),
      },
      {
        id: 'act-preset-exam',
        group: 'Presets',
        icon: '🎓',
        title: 'Switch to Exam Mode',
        subtitle: 'Hide 3D Lab, Telemetry & Parts Bin; focus Repair & Vault',
        keywords: ['preset', 'exam', 'mode', 'study', 'focus', 'workspace'],
        badge: workspacePreset === 'exam' ? 'ACTIVE' : 'MODE',
        run: closeAnd(() => {
          setWorkspacePreset('exam');
          const curTab = vaultStore.getState().centerTab;
          if (curTab === 'lab' || curTab === 'telemetry') vaultActions.setCenterTab('repair');
        }),
      },
      {
        id: 'act-preset-workbench',
        group: 'Presets',
        icon: '🛠',
        title: 'Switch to Workbench Mode',
        subtitle: 'Prioritize 3D Hologram Lab, Hardware Telemetry & Parts Bin',
        keywords: ['preset', 'workbench', 'bench', 'mode', 'robotics', 'hardware', 'workspace'],
        badge: workspacePreset === 'workbench' ? 'ACTIVE' : 'MODE',
        run: closeAnd(() => setWorkspacePreset('workbench')),
      },
      {
        id: 'act-preset-commute',
        group: 'Presets',
        icon: '📱',
        title: 'Switch to Commute Mode',
        subtitle: 'Enlarged touch targets + 1-thumb Repair & Inbox bottom bar',
        keywords: ['preset', 'commute', 'mobile', 'mode', 'touch', 'workspace'],
        badge: workspacePreset === 'commute' ? 'ACTIVE' : 'MODE',
        run: closeAnd(() => {
          setWorkspacePreset('commute');
          updateSettings({ ui: { sidebarOpen: false } });
        }),
      },
      {
        id: 'act-exam-pace',
        group: 'Actions',
        icon: '⏱',
        title: 'Start Exam Pace Timer',
        subtitle: 'Open dual-mode clock in Exam Pace mode',
        keywords: ['exam', 'pace', 'timer', 'clock', 'questions', 'marks', 'start'],
        badge: 'TIMER',
        run: () => {
          timerActions.setMode('exam');
          vaultActions.setModal('timer');
        },
      },
      {
        id: 'act-timer-toggle',
        group: 'Actions',
        icon: timer.running ? '⏸' : '▶',
        title: timer.running ? 'Pause Pomodoro Timer' : 'Start Pomodoro Timer',
        subtitle: `Current clock: ${formatMMSS(timer.remainingSec)}`,
        keywords: ['pomodoro', 'timer', 'focus', 'sprint', 'start', 'pause', 'clock'],
        badge: formatMMSS(timer.remainingSec),
        run: closeAnd(() => timerActions.toggleRunning()),
      },
      {
        id: 'act-timer-reset',
        group: 'Actions',
        icon: '↺',
        title: 'Reset Pomodoro Timer',
        subtitle: 'Reset sprint countdown back to preset duration',
        keywords: ['pomodoro', 'timer', 'reset', 'focus'],
        badge: 'ACT',
        run: closeAnd(() => timerActions.reset()),
      },
      {
        id: 'act-parts-bin',
        group: 'Actions',
        icon: '🔩',
        title: 'Open Parts Bin & Salvage Inventory',
        subtitle: 'Search owned bearings, fasteners, encoders, motors & stock',
        keywords: ['parts', 'bin', 'inventory', 'salvage', 'bearings', 'motors', 'stock'],
        badge: 'HW',
        run: () => vaultActions.setModal('parts-bin'),
      },
      {
        id: 'act-concept-diff',
        group: 'Actions',
        icon: '⚖',
        title: 'Open Concept Diff Matrix',
        subtitle: 'Pin 2 Curios side-by-side to compare Lore, Spec & Traps',
        keywords: ['diff', 'matrix', 'compare', 'concept', 'contrast', 'pair'],
        badge: 'STUDY',
        run: () => vaultActions.setModal('concept-diff'),
      },
      {
        id: 'act-pack-export',
        group: 'Actions',
        icon: '📦',
        title: 'Export Subject Pack / Obsidian .md ZIP',
        subtitle: 'Share sanitized .curio-pack.json or Markdown vault zip',
        keywords: ['export', 'pack', 'share', 'obsidian', 'markdown', 'zip', 'subject'],
        badge: 'EXP',
        run: () => vaultActions.setModal('pack-export'),
      },
      {
        id: 'act-pack-import',
        group: 'Actions',
        icon: '📂',
        title: 'Import Subject Pack / Markdown Notes',
        subtitle: 'Git-style diff preview preserving personal SM-2 intervals',
        keywords: ['import', 'pack', 'obsidian', 'markdown', 'zip', 'diff'],
        badge: 'IMP',
        run: () => vaultActions.setModal('pack-import'),
      },
      {
        id: 'act-showcase-export',
        group: 'Actions',
        icon: '🌐',
        title: 'Generate Read-Only Showcase Bundle',
        subtitle: 'Export sanitized .curio-showcase.json portfolio bundle',
        keywords: ['showcase', 'generate', 'export', 'portfolio', 'read-only'],
        badge: 'SHARE',
        run: () => vaultActions.setModal('showcase-export'),
      },
      {
        id: 'act-showcase-open',
        group: 'Actions',
        icon: '👁',
        title: 'Open Read-Only Showcase Viewer',
        subtitle: 'Inspect a .curio-showcase.json without chat, memory, or MQTT',
        keywords: ['showcase', 'viewer', 'open', 'read-only', 'demo'],
        badge: 'VIEW',
        run: closeAnd(() => vaultActions.openShowcase()),
      },
      {
        id: 'act-halt',
        group: 'Safety',
        icon: '■',
        title: 'EMERGENCY HARDWARE HALT (Software Stop)',
        subtitle: 'Latch software HALT & publish MQTT emergency stop (not a hardware E-stop)',
        keywords: ['halt', 'stop', 'emergency', 'kill', 'estop', 'mqtt', 'safety'],
        badge: 'HALT',
        badgeClass: 'bg-rose-600/30 text-rose-200 border-rose-400/60',
        run: closeAnd(() => mqttActions.triggerEmergencyHalt('Command Palette HALT')),
      },
      {
        id: 'act-focus-herta',
        group: 'Actions',
        icon: '◈',
        title: "Focus Herta's Chat",
        subtitle: 'Open Herta dock and focus chat input',
        keywords: ['herta', 'chat', 'ai', 'focus', 'ask', 'terminal', 'dock'],
        badge: 'AI',
        run: () => {
          updateSettings({ ui: { dockOpen: true } });
          vaultActions.setModal(null);
          setTimeout(() => document.getElementById('herta-chat-input')?.focus(), 40);
        },
      },
      {
        id: 'act-new-chat',
        group: 'Actions',
        icon: '💬',
        title: 'New Herta Chat',
        subtitle: 'Start a fresh persistent conversation thread',
        keywords: ['new', 'chat', 'thread', 'herta', 'conversation', 'history'],
        badge: 'AI',
        run: () => {
          updateSettings({ ui: { dockOpen: true } });
          hertaActions.startNewChat();
          vaultActions.setModal(null);
          setTimeout(() => document.getElementById('herta-chat-input')?.focus(), 40);
        },
      },
      {
        id: 'act-memory-manager',
        group: 'Actions',
        icon: '🧠',
        title: 'Open Memory Manager',
        subtitle: 'View, edit, delete, or pause learned facts',
        keywords: ['memory', 'brain', 'facts', 'learn', 'herta', 'profile'],
        badge: 'AI',
        run: () => vaultActions.setModal('memory'),
      },
      {
        id: 'act-forge-new',
        group: 'Actions',
        icon: '✨',
        title: 'Forge New Curio',
        subtitle: 'Jump to a blank Forge editor',
        keywords: ['new', 'create', 'curio', 'forge', 'add'],
        badge: 'ACT',
        run: closeAnd(() => {
          vaultActions.cancelForgeEdit();
          vaultActions.setCenterTab('forge');
        }),
      },
      {
        id: 'act-settings',
        group: 'Actions',
        icon: '⚙',
        title: 'Open Settings',
        subtitle: 'LLM keys, failover, Local Lab & MQTT broker config',
        keywords: ['settings', 'config', 'api', 'key', 'model', 'mqtt', 'broker'],
        badge: 'SYS',
        run: () => vaultActions.setModal('settings'),
      },
      {
        id: 'act-panic-sheet',
        group: 'Actions',
        icon: '🖨',
        title: 'Open Panic Sheet (Print / PDF)',
        subtitle: '2-column A4 cheat sheet for corrupted, due, or subject cards',
        keywords: ['panic', 'sheet', 'print', 'pdf', 'cheat', 'a4', 'export'],
        badge: 'PDF',
        run: () => vaultActions.setModal('panic-sheet'),
      },
      {
        id: 'act-scratch-inbox',
        group: 'Actions',
        icon: '📥',
        title: 'Open Scratch Inbox (Alt+N)',
        subtitle: 'Quick 1-line mistake capture + screenshot batching',
        keywords: ['inbox', 'scratch', 'capture', 'mistake', 'alt+n', 'quick'],
        badge: 'ALT+N',
        run: () => vaultActions.setModal('scratch-inbox'),
      },
      {
        id: 'act-scratchpad',
        group: 'Actions',
        icon: '✎',
        title: 'Toggle Scratchpad',
        subtitle: 'Open or close blank-sheet scratchpad drawer',
        keywords: ['scratchpad', 'notes', 'drawer', 'blank'],
        badge: 'SYS',
        run: closeAnd(() => vaultActions.setScratchpadOpen()),
      },
      {
        id: 'act-formulas',
        group: 'STEM Tools',
        icon: '∑',
        title: 'Open Formula Drawer & Periodic Table',
        subtitle: 'KaTeX sheets, 118-element Periodic Table & Molar Mass calculator',
        keywords: ['formula', 'periodic', 'table', 'molar', 'mass', 'chemistry', 'physics', 'maths', 'alt+f'],
        badge: 'ALT+F',
        run: () => vaultActions.setModal('formulas'),
      },
      {
        id: 'act-calculator',
        group: 'STEM Tools',
        icon: '🧮',
        title: 'Open Scientific Calculator & Logic Gates',
        subtitle: 'DEG/RAD calc, SI suffixes, BIN/DEC/HEX & Boolean truth tables',
        keywords: ['calculator', 'calc', 'scientific', 'binary', 'hex', 'logic', 'truth', 'table', 'alt+c'],
        badge: 'ALT+C',
        run: () => vaultActions.setModal('calculator'),
      },
      {
        id: 'act-code-pad',
        group: 'STEM Tools',
        icon: '</>',
        title: 'Open Code Scratchpad (JS / ESP32 C++)',
        subtitle: 'Multi-tab syntax-highlighted local buffer + Send to Herta',
        keywords: ['code', 'scratchpad', 'cpp', 'esp32', 'js', 'arduino', 'buffer'],
        badge: 'DEV',
        run: () => vaultActions.setModal('code-pad'),
      },
      {
        id: 'act-theme-default',
        group: 'Ergonomics',
        icon: '◐',
        title: 'Theme: Herta Terminal (Default)',
        subtitle: 'Deep space violet/cyan HUD',
        keywords: ['theme', 'dark', 'default', 'herta'],
        badge: 'THEME',
        run: closeAnd(() => updateSettings({ theme: 'default' })),
      },
      {
        id: 'act-theme-amber',
        group: 'Ergonomics',
        icon: '🌙',
        title: 'Theme: Warm Amber Night',
        subtitle: 'Reduced blue light for late-night drills',
        keywords: ['theme', 'amber', 'night', 'warm', 'eye', 'care'],
        badge: 'THEME',
        run: closeAnd(() => updateSettings({ theme: 'amber' })),
      },
      {
        id: 'act-theme-daylight',
        group: 'Ergonomics',
        icon: '☀',
        title: 'Theme: High-Contrast Daylight',
        subtitle: 'Bright crisp mode with dark KaTeX ink',
        keywords: ['theme', 'light', 'daylight', 'contrast', 'eye', 'care'],
        badge: 'THEME',
        run: closeAnd(() => updateSettings({ theme: 'daylight' })),
      },
      {
        id: 'act-ambient',
        group: 'Ergonomics',
        icon: '🎧',
        title: 'Open Ambient Focus Mixer',
        subtitle: 'Brown Noise, Pink Noise & Soft Rain (auto-fades on timer end)',
        keywords: ['ambient', 'audio', 'brown', 'pink', 'rain', 'noise', 'focus', 'mixer'],
        badge: 'AUDIO',
        run: () => vaultActions.setModal('ambient'),
      },
      {
        id: 'act-trash',
        group: 'Ergonomics',
        icon: '🗑',
        title: 'Open Trash Bin',
        subtitle: 'Restore soft-deleted Curios, chats, parts & Kanban cards',
        keywords: ['trash', 'bin', 'undo', 'restore', 'deleted'],
        badge: 'SYS',
        run: () => vaultActions.setModal('trash'),
      },
      {
        id: 'act-shortcuts',
        group: 'Ergonomics',
        icon: '⌨',
        title: 'Keyboard Shortcuts & Remapper (?)',
        subtitle: 'Inspect and rebind unlocked hotkeys',
        keywords: ['shortcut', 'hotkey', 'remap', 'keys', 'cheat', 'sheet'],
        badge: '?',
        run: () => vaultActions.setModal('shortcuts'),
      },
      {
        id: 'act-open-deck',
        group: 'Ergonomics',
        icon: '🖥',
        title: 'Open Curio Deck Kiosk Mode (?deck=1)',
        subtitle: '4:3 / 16:9 distraction-free desk display + ESP32-S3 LED bridge',
        keywords: ['deck', 'kiosk', 'ipad', 'display', 'led', 'ws2812b', 'esp32'],
        badge: 'DECK',
        run: closeAnd(() => vaultActions.openDeck()),
      },
    ];

    const groups = getAvailableModelGroups(settings);
    const modelEntries = [
      ...groups.gemini.map((m) => ({ m, p: 'Gemini' })),
      ...groups.openai.map((m) => ({ m, p: 'OpenAI' })),
      ...groups.claude.map((m) => ({ m, p: 'Claude' })),
      ...groups.custom.map((m) => ({ m, p: 'Custom' })),
    ].map(({ m, p }) => ({
      id: `model-${m}`,
      group: 'Models',
      icon: '◈',
      title: `Switch Model → ${m}`,
      subtitle: `Provider: ${p}${settings.geminiModel === m ? ' (active)' : ''}`,
      keywords: ['model', 'llm', 'switch', 'ai', p, m],
      badge: settings.geminiModel === m ? 'ACTIVE' : p.toUpperCase(),
      run: closeAnd(() => {
        updateSettings({ geminiModel: m });
        vaultActions.toast(`Active LLM switched to ${m}`, 'info');
      }),
    }));

    const curioItems = curios.map((c) => {
      const sec = sectorMap.get(c.sectorId) || UNASSIGNED_SECTOR;
      const statusLabel = c.drillable === false ? 'ARCHIVE' : c.status === 'repaired' ? 'OK' : 'CORRUPT';
      const statusTone = c.drillable === false
        ? 'bg-violet-500/15 text-violet-300 border-violet-500/35'
        : c.status === 'repaired'
          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
          : 'bg-rose-500/15 text-rose-300 border-rose-500/35';
      return {
        id: `curio-${c.id}`,
        group: 'Curios',
        icon: sec.icon || '◈',
        title: c.title,
        subtitle: `${sec.name}${c.tags?.length ? ` • #${c.tags.slice(0, 3).join(' #')}` : ''}`,
        keywords: [...(c.tags || []), sec.name, c.lore || '', c.examSpec || '', c.negativeTrap || '', statusLabel],
        badge: statusLabel,
        badgeClass: statusTone,
        run: closeAnd(() => vaultActions.setInspectCurioId(c.id)),
      };
    });

    return [...tabItems, ...actionItems, ...modelEntries, ...curioItems];
  }, [curios, sectorMap, timer.running, timer.remainingSec, localLabEnabled, sandboxActive, workspacePreset, settings]);

  const filtered = useMemo(() => rankCommands(allItems, query), [allItems, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    const el = itemRefs.current[activeIndex];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, filtered.length]);

  if (!open) return null;

  const clampedIndex = filtered.length > 0 ? Math.min(activeIndex, filtered.length - 1) : 0;

  const onInputKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filtered.length > 0) setActiveIndex((i) => (i + 1) % filtered.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filtered.length > 0) setActiveIndex((i) => (i - 1 + filtered.length) % filtered.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filtered[clampedIndex];
      if (target) target.run();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      vaultActions.setModal(null);
    }
  };

  let lastGroup = null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-start justify-center pt-[12vh] px-4"
      onClick={() => vaultActions.setModal(null)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Global Command Palette"
        className="glass-strong hud-corners rounded-2xl w-full max-w-xl overflow-hidden shadow-2xl border border-violet-400/40 animate-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-3 border-b border-slate-800/90 flex items-center gap-2.5 bg-void/60">
          <span className="text-cyan-300 font-mono text-xs shrink-0">⌘K</span>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onInputKeyDown}
            placeholder="Search Curios, switch tabs, control timer, or focus Herta..."
            className="w-full bg-transparent text-sm text-white placeholder-slate-500 outline-none font-sans"
          />
          <button
            type="button"
            onClick={() => vaultActions.setModal(null)}
            className="px-1.5 py-0.5 rounded border border-slate-700 bg-void text-[10px] font-mono text-slate-400 hover:text-white cursor-pointer shrink-0"
          >
            ESC
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2 space-y-0.5">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs font-mono text-slate-500">
              No matching commands or Curios for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const showGroup = !query.trim() && item.group !== lastGroup;
              lastGroup = item.group;
              const isActive = idx === clampedIndex;
              return (
                <React.Fragment key={item.id}>
                  {showGroup && (
                    <div className="hud-label px-2.5 pt-2.5 pb-1 text-[10px] text-violet-300/85">
                      {item.group}
                    </div>
                  )}
                  <button
                    ref={(el) => { itemRefs.current[idx] = el; }}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => item.run()}
                    className={`w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer border ${
                      isActive
                        ? 'bg-gradient-to-r from-violet-600/30 to-cyan-500/20 border-violet-400/50 text-white'
                        : 'border-transparent text-slate-300 hover:bg-white/5'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-6 h-6 rounded-lg bg-void/90 border border-slate-800 flex items-center justify-center text-xs shrink-0">
                        {item.icon}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">{item.title}</div>
                        <div className="text-[10px] font-mono text-slate-400 truncate">{item.subtitle}</div>
                      </div>
                    </div>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-mono border shrink-0 ${
                        item.badgeClass || 'bg-void/80 border-slate-700/80 text-slate-400'
                      }`}
                    >
                      {item.badge}
                    </span>
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        <div className="px-3 py-2 border-t border-slate-800/80 bg-void/70 flex items-center justify-between text-[10px] font-mono text-slate-500">
          <span>↑↓ Navigate • Enter Run • Esc Close</span>
          <span>{filtered.length} result{filtered.length === 1 ? '' : 's'}</span>
        </div>
      </div>
    </div>
  );
}
