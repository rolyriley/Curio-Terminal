import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../store/createStore.js';
import { vaultActions } from '../store/vaultStore.js';
import { hertaActions } from '../store/hertaStore.js';
import { desmosStore, desmosActions } from '../store/desmosStore.js';
import { updateSettings } from '../services/settings.js';
import {
  DESMOS_API_KEY_STORAGE_KEY,
  DESMOS_API_VERSION,
  DESMOS_PORTAL_URL,
  getDesmosApiKey,
  setDesmosApiKey,
  subscribeDesmosKey,
  loadDesmosApi,
} from '../services/desmosLoader.js';
import {
  listDesmosPresets,
  saveDesmosPreset,
  deleteDesmosPreset,
} from '../services/desmosPresetStorage.js';
import { SketchPad } from './common/SketchPad.jsx';

const MODES = [
  { id: '2d', label: '2D Graph', ctor: 'GraphingCalculator' },
  { id: '3d', label: '3D', ctor: 'Calculator3D' },
  { id: 'geometry', label: 'Geometry', ctor: 'Geometry' },
];

const DEV_ENV_KEY = (import.meta.env?.DEV && import.meta.env?.VITE_DESMOS_API_KEY)
  ? String(import.meta.env.VITE_DESMOS_API_KEY).trim()
  : '';

function dataUrlToBase64(dataUrl) {
  const str = String(dataUrl || '');
  const idx = str.indexOf(',');
  return idx >= 0 ? str.slice(idx + 1) : '';
}

function captureDesmosScreenshot(instance) {
  return new Promise((resolve, reject) => {
    if (!instance) {
      reject(new Error('Desmos calculator is not ready yet.'));
      return;
    }
    const opts = { width: 1024, height: 768 };
    if (typeof instance.asyncScreenshot === 'function') {
      try {
        instance.asyncScreenshot(opts, (dataUrl) => {
          if (dataUrl && typeof dataUrl === 'string') resolve(dataUrl);
          else reject(new Error('Empty screenshot returned by Desmos.'));
        });
        return;
      } catch {
        // Fall through to synchronous screenshot()
      }
    }
    if (typeof instance.screenshot === 'function') {
      try {
        const dataUrl = instance.screenshot(opts);
        if (dataUrl && typeof dataUrl === 'string') resolve(dataUrl);
        else reject(new Error('Empty screenshot returned by Desmos.'));
        return;
      } catch (err) {
        reject(err);
        return;
      }
    }
    reject(new Error('Screenshot API is unavailable in this Desmos calculator mode.'));
  });
}

export function DesmosPanel() {
  const mode = useStore(desmosStore, (s) => s.mode);
  const desmosTheme = useStore(desmosStore, (s) => s.desmosTheme || 'dark');
  const pendingPlot = useStore(desmosStore, (s) => s.pendingPlot);

  const [storedKey, setStoredKey] = useState(() => getDesmosApiKey());
  const [useDevFallback, setUseDevFallback] = useState(false);
  const [keyDraft, setKeyDraft] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [editingKey, setEditingKey] = useState(false);

  const [degreeMode, setDegreeMode] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  const [status, setStatus] = useState('idle'); // idle | loading | ready | error
  const [errorMsg, setErrorMsg] = useState('');
  const [reloadNonce, setReloadNonce] = useState(0);

  const [presetsOpen, setPresetsOpen] = useState(false);
  const [presets, setPresets] = useState([]);
  const [presetLabel, setPresetLabel] = useState('');
  const [capturing, setCapturing] = useState(false);
  const [annotatingUrl, setAnnotatingUrl] = useState(null);

  const mountRef = useRef(null);
  const calcRef = useRef(null);
  const calcModeRef = useRef(null);
  const pendingPresetStateRef = useRef(null);

  const activeApiKey = storedKey || (useDevFallback ? DEV_ENV_KEY : '');
  const isDesmosDark = desmosTheme === 'dark';

  // Keep localStorage key changes (e.g. from SettingsModal) synced live
  useEffect(() => subscribeDesmosKey((next) => {
    setStoredKey(next);
    if (next) setEditingKey(false);
  }), []);

  // Load saved local presets on mount
  useEffect(() => {
    let alive = true;
    listDesmosPresets()
      .then((rows) => { if (alive) setPresets(rows); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  // Escape exits fullscreen mode
  useEffect(() => {
    if (!fullscreen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [fullscreen]);

  const applyPendingPlot = useCallback((instance, currentMode, plot) => {
    if (!instance || !plot || plot.mode !== currentMode) return;
    if (typeof plot.degreeMode === 'boolean') {
      setDegreeMode(plot.degreeMode);
      try {
        instance.updateSettings?.({ degreeMode: plot.degreeMode });
      } catch { /* ignore unsupported mode setting */ }
    }
    let plotted = 0;
    for (const expr of plot.expressions || []) {
      try {
        instance.setExpression?.({
          id: expr.id,
          latex: expr.latex,
          ...(expr.color ? { color: expr.color } : {}),
        });
        plotted += 1;
      } catch { /* ignore individual malformed expression */ }
    }
    if (plot.bounds && typeof instance.setMathBounds === 'function') {
      try {
        instance.setMathBounds(plot.bounds);
      } catch { /* ignore unsupported bounds call */ }
    }
    desmosActions.markPlotApplied(plot.seq);
    if (plotted > 0) {
      vaultActions.toast(`Plotted ${plotted} expression${plotted === 1 ? '' : 's'} in Desmos (${currentMode.toUpperCase()}).`, 'success');
    }
  }, []);

  // Lazy-load Desmos v1.12 and strictly destroy instance on mode/key/unmount cleanup
  useEffect(() => {
    if (!activeApiKey || editingKey) {
      setStatus('idle');
      setErrorMsg('');
      return undefined;
    }

    const container = mountRef.current;
    if (!container) return undefined;

    let cancelled = false;
    setStatus('loading');
    setErrorMsg('');

    loadDesmosApi({ apiKey: activeApiKey })
      .then((Desmos) => {
        if (cancelled) return;
        const spec = MODES.find((m) => m.id === mode) || MODES[0];
        const Ctor = Desmos?.[spec.ctor];
        if (typeof Ctor !== 'function') {
          setStatus('error');
          setErrorMsg(`Desmos.${spec.ctor} is unavailable with this API build or key.`);
          return;
        }

        container.innerHTML = '';
        const instance = Ctor(container, {
          invertedColors: isDesmosDark,
          degreeMode,
          expressions: true,
          keypad: true,
          settingsMenu: true,
          zoomButtons: true,
        });
        calcRef.current = instance;
        calcModeRef.current = mode;
        setStatus('ready');

        if (pendingPresetStateRef.current) {
          try {
            instance.setState?.(pendingPresetStateRef.current);
          } catch {
            vaultActions.toast('Could not restore saved preset state.', 'warn');
          }
          pendingPresetStateRef.current = null;
        }

        const queued = desmosStore.getState().pendingPlot;
        if (queued && queued.mode === mode) {
          applyPendingPlot(instance, mode, queued);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setStatus('error');
        setErrorMsg(err?.message || 'Failed to load Desmos API v1.12.');
      });

    return () => {
      cancelled = true;
      const inst = calcRef.current;
      calcRef.current = null;
      calcModeRef.current = null;
      if (inst && typeof inst.destroy === 'function') {
        try { inst.destroy(); } catch { /* noop */ }
      }
      if (container) {
        container.innerHTML = '';
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeApiKey, editingKey, mode, reloadNonce]);

  // Push live Desmos-only Light/Dark theme & DEG/RAD setting updates without recreating calculator
  useEffect(() => {
    const inst = calcRef.current;
    if (!inst || typeof inst.updateSettings !== 'function') return;
    try {
      inst.updateSettings({
        invertedColors: isDesmosDark,
        degreeMode,
      });
    } catch { /* ignore unsupported mode setting */ }
  }, [isDesmosDark, degreeMode]);

  // Apply queued Herta plot if calculator is already mounted in the target mode
  useEffect(() => {
    if (status !== 'ready' || !pendingPlot) return;
    if (calcRef.current && calcModeRef.current === pendingPlot.mode) {
      applyPendingPlot(calcRef.current, pendingPlot.mode, pendingPlot);
    }
  }, [pendingPlot, status, mode, applyPendingPlot]);

  const handleSaveInlineKey = (e) => {
    e.preventDefault();
    const clean = keyDraft.trim();
    if (!clean) {
      vaultActions.toast('Paste a personal Desmos API key first.', 'warn');
      return;
    }
    setDesmosApiKey(clean);
    setKeyDraft('');
    setEditingKey(false);
    setUseDevFallback(false);
    vaultActions.toast('Desmos API key saved to localStorage.', 'success');
  };

  const handleSendToHerta = async () => {
    if (!calcRef.current) return;
    setCapturing(true);
    try {
      const dataUrl = await captureDesmosScreenshot(calcRef.current);
      const base64 = dataUrlToBase64(dataUrl);
      hertaActions.stageAttachments([{
        id: `desmos_${Date.now()}`,
        name: `desmos-${mode}.png`,
        mimeType: 'image/png',
        dataUrl,
        base64,
      }]);
      updateSettings({ ui: { dockOpen: true } });
      vaultActions.toast('Desmos graph attached to Herta chat.', 'success');
    } catch (err) {
      vaultActions.toast(err?.message || 'Could not capture Desmos graph.', 'error');
    } finally {
      setCapturing(false);
    }
  };

  const handleSendToScratchpad = async () => {
    if (!calcRef.current) return;
    setCapturing(true);
    try {
      const dataUrl = await captureDesmosScreenshot(calcRef.current);
      setAnnotatingUrl(dataUrl);
    } catch (err) {
      vaultActions.toast(err?.message || 'Could not capture Desmos graph.', 'error');
    } finally {
      setCapturing(false);
    }
  };

  const handleSavePreset = async (e) => {
    e.preventDefault();
    if (!calcRef.current || typeof calcRef.current.getState !== 'function') return;
    const label = presetLabel.trim() || `${mode.toUpperCase()} Graph ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    try {
      const state = calcRef.current.getState();
      const saved = await saveDesmosPreset({ label, mode, state });
      setPresets((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
      setPresetLabel('');
      vaultActions.toast(`Saved preset "${saved.label}" locally.`, 'success');
    } catch (err) {
      vaultActions.toast(err?.message || 'Failed to save Desmos preset.', 'error');
    }
  };

  const handleLoadPreset = (preset) => {
    if (!preset?.state) return;
    setPresetsOpen(false);
    if (preset.mode !== mode) {
      pendingPresetStateRef.current = preset.state;
      desmosActions.setMode(preset.mode);
      vaultActions.toast(`Switching to ${preset.mode.toUpperCase()} & loading "${preset.label}"…`, 'info');
      return;
    }
    if (calcRef.current && typeof calcRef.current.setState === 'function') {
      try {
        calcRef.current.setState(preset.state);
        vaultActions.toast(`Loaded preset "${preset.label}".`, 'success');
      } catch {
        vaultActions.toast('Failed to apply Desmos preset.', 'error');
      }
    }
  };

  const handleDeletePreset = async (id) => {
    await deleteDesmosPreset(id);
    setPresets((prev) => prev.filter((p) => p.id !== id));
    vaultActions.toast('Deleted local Desmos preset.', 'info');
  };

  const shellClass = fullscreen
    ? 'fixed inset-0 z-50 w-screen h-[100dvh] flex flex-col bg-void overflow-hidden'
    : 'relative w-full h-full min-h-[60dvh] flex flex-col bg-void overflow-hidden';

  return (
    <div className={shellClass}>
      {/* Responsive Integration Toolbar */}
      <div className="shrink-0 z-10 px-2.5 py-2 border-b border-violet-500/20 bg-abyss/90 backdrop-blur-md flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center bg-void rounded-lg p-0.5 border border-slate-800">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => desmosActions.setMode(m.id)}
                className={`px-2 py-1 rounded-md text-[11px] font-mono cursor-pointer transition-colors ${
                  mode === m.id
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/50'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setDegreeMode((v) => !v)}
            title="Toggle Degrees / Radians"
            className={`px-2 py-1 rounded-lg text-[11px] font-mono border cursor-pointer ${
              degreeMode ? 'border-amber-400/55 bg-amber-500/15 text-amber-200' : 'border-slate-700 bg-void text-slate-300'
            }`}
          >
            {degreeMode ? 'DEG' : 'RAD'}
          </button>

          <div
            role="group"
            aria-label="Desmos color mode"
            title="Desmos-only Light/Dark theme (independent of Curio Terminal theme)"
            className="flex items-center bg-void rounded-lg p-0.5 border border-slate-800"
          >
            <button
              type="button"
              aria-pressed={desmosTheme === 'light'}
              onClick={() => desmosActions.setDesmosTheme('light')}
              className={`px-2 py-1 rounded-md text-[11px] font-mono cursor-pointer transition-colors ${
                desmosTheme === 'light'
                  ? 'bg-amber-500/20 text-amber-200 border border-amber-400/50'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
            >
              ☀ Light
            </button>
            <button
              type="button"
              aria-pressed={desmosTheme === 'dark'}
              onClick={() => desmosActions.setDesmosTheme('dark')}
              className={`px-2 py-1 rounded-md text-[11px] font-mono cursor-pointer transition-colors ${
                desmosTheme === 'dark'
                  ? 'bg-violet-500/25 text-violet-200 border border-violet-400/50'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
            >
              ☾ Dark
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPresetsOpen((v) => !v)}
            className={`px-2 py-1 rounded-lg text-[11px] font-mono border cursor-pointer ${
              presetsOpen ? 'chip-active' : 'border-slate-700 bg-void text-slate-200 hover:border-violet-400/50'
            }`}
          >
            ★ Presets{presets.length > 0 ? ` (${presets.length})` : ''}
          </button>

          <button
            type="button"
            disabled={status !== 'ready' || capturing}
            onClick={handleSendToHerta}
            className="px-2 py-1 rounded-lg text-[11px] font-mono border border-cyan-500/45 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-40 cursor-pointer"
          >
            {capturing ? 'Capturing…' : 'Send to Herta'}
          </button>

          <button
            type="button"
            disabled={status !== 'ready' || capturing}
            onClick={handleSendToScratchpad}
            title="Send graph PNG to Scratchpad Paste-Under-Ink layer"
            className="px-2 py-1 rounded-lg text-[11px] font-mono border border-violet-500/45 bg-violet-500/10 text-violet-200 hover:bg-violet-500/20 disabled:opacity-40 cursor-pointer"
          >
            → Scratchpad
          </button>

          <button
            type="button"
            onClick={() => { setEditingKey((v) => !v); setKeyDraft(storedKey); }}
            title="Change Desmos API key"
            className="px-2 py-1 rounded-lg text-[11px] font-mono border border-slate-700 bg-void text-slate-400 hover:text-white cursor-pointer"
          >
            Key
          </button>

          <button
            type="button"
            onClick={() => setFullscreen((v) => !v)}
            className="px-2 py-1 rounded-lg text-[11px] font-mono border border-slate-700 bg-void text-slate-200 hover:border-cyan-400/50 cursor-pointer"
          >
            {fullscreen ? 'Exit Full' : 'Full Screen'}
          </button>
        </div>
      </div>

      {/* Collapsible Local Presets Drawer */}
      {presetsOpen && (
        <div className="shrink-0 z-10 px-3 py-2.5 border-b border-violet-500/25 bg-abyss/95 space-y-2">
          <form onSubmit={handleSavePreset} className="flex flex-wrap items-center gap-2">
            <input
              value={presetLabel}
              onChange={(e) => setPresetLabel(e.target.value)}
              placeholder="Preset label (e.g. Add Maths Cubic, SHM Wave)..."
              className="input-hud !py-1.5 !text-xs flex-1 min-w-44"
            />
            <button
              type="submit"
              disabled={status !== 'ready'}
              className="btn btn-primary !py-1.5 !px-3 !text-xs disabled:opacity-40 cursor-pointer"
            >
              Save Current
            </button>
          </form>
          {presets.length === 0 ? (
            <p className="text-[11px] font-mono text-slate-400">
              No saved graph presets yet. Snapshots stay strictly local in IndexedDB/localStorage.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
              {presets.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center gap-1 rounded-lg bg-void border border-slate-700 pl-2 pr-1 py-1 text-[11px] font-mono"
                >
                  <button
                    type="button"
                    onClick={() => handleLoadPreset(p)}
                    className="text-cyan-200 hover:underline cursor-pointer"
                  >
                    {p.label} <span className="text-slate-500">({p.mode.toUpperCase()})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeletePreset(p.id)}
                    aria-label={`Delete preset ${p.label}`}
                    className="px-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main Viewport Area */}
      <div
        data-desmos-canvas="true"
        data-desmos-theme={desmosTheme}
        className="relative flex-1 min-h-0 w-full overflow-hidden"
      >
        {!activeApiKey || editingKey ? (
          <div className="w-full h-full overflow-y-auto flex items-center justify-center p-4">
            <div className="glass-strong hud-corners rounded-2xl w-full max-w-md p-5 space-y-4">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="hud-label">Desmos API {DESMOS_API_VERSION}</span>
                  <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                    isDesmosDark
                      ? 'bg-violet-500/20 border-violet-400/50 text-violet-200'
                      : 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                  }`}>
                    Canvas: {isDesmosDark ? '☾ Dark' : '☀ Light'}
                  </span>
                </div>
                <h2 className="text-lg font-extrabold text-white">Connect Personal Desmos Lab</h2>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Curio lazy-loads the official Desmos Graphing, 3D &amp; Geometry script directly in your browser using your own Personal API key stored strictly in <code className="text-cyan-300">{DESMOS_API_KEY_STORAGE_KEY}</code> (never sent to Firestore or committed to Git).
                </p>
              </div>

              {pendingPlot && pendingPlot.expressions?.length > 0 && (
                <div className="p-2.5 rounded-xl bg-cyan-950/35 border border-cyan-500/40 text-[11px] font-mono text-cyan-200">
                  Queued from Herta: <strong>{pendingPlot.expressions.length}</strong> expression{pendingPlot.expressions.length === 1 ? '' : 's'} ({pendingPlot.mode.toUpperCase()}) — will plot automatically once you save a key.
                </div>
              )}

              <a
                href={DESMOS_PORTAL_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-mono text-cyan-300 hover:underline"
              >
                Get a free Personal API key at desmos.com/my-api ↗
              </a>

              <form onSubmit={handleSaveInlineKey} className="space-y-2.5">
                <div className="flex gap-1.5">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={keyDraft}
                    onChange={(e) => setKeyDraft(e.target.value)}
                    placeholder="Paste your Desmos API key..."
                    className="input-hud font-mono text-xs flex-1"
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    className="btn !text-[10px] cursor-pointer"
                  >
                    {showKey ? 'Hide' : 'Show'}
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="submit" className="btn btn-primary flex-1 cursor-pointer">
                    Save &amp; Launch Desmos
                  </button>
                  {editingKey && storedKey && (
                    <button
                      type="button"
                      onClick={() => setEditingKey(false)}
                      className="btn cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>

              {DEV_ENV_KEY && !storedKey && (
                <label className="flex items-center gap-2 text-[11px] font-mono text-amber-200 cursor-pointer pt-1 border-t border-slate-800">
                  <input
                    type="checkbox"
                    checked={useDevFallback}
                    onChange={(e) => setUseDevFallback(e.target.checked)}
                  />
                  <span>Use local dev `.env` fallback key (VITE_DESMOS_API_KEY)</span>
                </label>
              )}
            </div>
          </div>
        ) : (
          <>
            <div
              ref={mountRef}
              data-desmos-canvas="true"
              data-desmos-theme={desmosTheme}
              className="w-full h-full min-h-[360px]"
            />

            {status === 'loading' && (
              <div className="absolute inset-0 bg-void/80 backdrop-blur-sm flex items-center justify-center p-4">
                <div className="glass rounded-xl px-4 py-3 text-xs font-mono text-cyan-200 border border-cyan-500/35">
                  Loading Desmos API {DESMOS_API_VERSION} ({mode.toUpperCase()})…
                </div>
              </div>
            )}

            {status === 'error' && (
              <div className="absolute inset-0 bg-void/90 flex items-center justify-center p-4">
                <div className="glass-strong rounded-2xl max-w-md w-full p-5 space-y-3 border border-rose-500/45">
                  <div className="text-sm font-bold text-rose-200">Unable to load Desmos</div>
                  <p className="text-xs font-mono text-slate-300 leading-relaxed">{errorMsg}</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setReloadNonce((n) => n + 1)}
                      className="btn btn-primary cursor-pointer"
                    >
                      Retry
                    </button>
                    <button
                      type="button"
                      onClick={() => { setEditingKey(true); setKeyDraft(storedKey); }}
                      className="btn cursor-pointer"
                    >
                      Change Key
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Scratchpad Paste-Under-Ink Annotator Overlay */}
      {annotatingUrl && (
        <div data-sketchpad="true">
          <SketchPad
            initialFullscreen
            initialUnderImage={annotatingUrl}
            title="Desmos Graph Annotator"
            onClose={() => setAnnotatingUrl(null)}
            onSendToHerta={(att) => {
              hertaActions.stageAttachments([att]);
              updateSettings({ ui: { dockOpen: true } });
              setAnnotatingUrl(null);
              vaultActions.toast('Annotated Desmos graph staged in Herta.', 'success');
            }}
            onSketchToLatex={(att, prompt) => {
              hertaActions.sendMessage(prompt, { images: [att] });
              updateSettings({ ui: { dockOpen: true } });
              setAnnotatingUrl(null);
            }}
          />
        </div>
      )}
    </div>
  );
}
