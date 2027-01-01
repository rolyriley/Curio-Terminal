import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { replayStore, replayActions } from '../../store/replayStore.js';
import { base64ToArrayBuffer, parseShowcaseBundle } from '../../lib/showcase.js';
import { ThreeViewport } from '../lab/ThreeViewport.jsx';
import { TelemetryReplayBar } from '../telemetry/TelemetryReplayBar.jsx';
import { RichMathText } from '../common/RichMathText.js';
import { EquationSandbox } from '../common/EquationSandbox.jsx';

export function ShowcaseViewer() {
  const showcaseData = useStore(vaultStore, (s) => s.showcaseData);
  const replay = useStore(replayStore);
  const [bundle, setBundle] = useState(showcaseData || null);
  const [selectedSector, setSelectedSector] = useState('All');
  const [renderMode, setRenderMode] = useState('hologram');
  const [autoRotate, setAutoRotate] = useState(true);
  const [error, setError] = useState('');
  const fileRef = useRef(null);

  useEffect(() => {
    if (showcaseData) setBundle(showcaseData);
  }, [showcaseData]);

  useEffect(() => {
    if (bundle?.telemetry?.csvText) {
      replayActions.loadCsvText(bundle.telemetry.csvText, bundle.telemetry.fileName || 'showcase-replay.csv');
    }
    return () => {
      replayActions.clear();
    };
  }, [bundle?.telemetry?.csvText, bundle?.telemetry?.fileName]);

  const assemblyBuffer = useMemo(() => {
    if (!bundle?.assembly?.dataBase64) return null;
    try {
      return base64ToArrayBuffer(bundle.assembly.dataBase64);
    } catch {
      return null;
    }
  }, [bundle?.assembly?.dataBase64]);

  const activeReplayJoints = replay.active ? (replay.frames[replay.index]?.joints || null) : null;
  const sectors = bundle?.sectors || [];
  const curios = useMemo(() => {
    const list = bundle?.curios || [];
    if (selectedSector === 'All') return list;
    return list.filter((c) => c.sectorId === selectedSector);
  }, [bundle?.curios, selectedSector]);

  const sectorNameById = useMemo(
    () => new Map(sectors.map((s) => [s.id, s.name])),
    [sectors],
  );

  const handleLoadFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseShowcaseBundle(text);
      setBundle(parsed);
      setSelectedSector('All');
      setError('');
      vaultActions.toast(`Loaded showcase: ${parsed.title}`, 'success');
    } catch (err) {
      setError(err?.message || 'Could not load showcase file.');
    }
    e.target.value = '';
  };

  return (
    <div className="min-h-screen h-screen w-screen overflow-y-auto bg-void text-slate-200 flex flex-col">
      {/* Minimal Read-Only Header (no chat, no memory, no API keys, no live MQTT) */}
      <header className="shrink-0 h-14 px-4 border-b border-cyan-500/25 bg-abyss/90 backdrop-blur-md flex items-center justify-between gap-3 sticky top-0 z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-400/50 text-[10px] font-mono text-cyan-200 shrink-0">
            READ-ONLY SHOWCASE
          </span>
          <h1 className="text-sm sm:text-base font-extrabold text-white truncate">
            {bundle?.title || 'Curio Terminal Showcase Viewer'}
          </h1>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button type="button" onClick={() => fileRef.current?.click()} className="btn !py-1.5 !text-[11px] !border-cyan-500/40 !text-cyan-200 cursor-pointer">
            Load .curio-showcase.json
          </button>
          <input ref={fileRef} type="file" accept=".json,.curio-showcase.json,application/json" className="hidden" onChange={handleLoadFile} />
          <button type="button" onClick={() => vaultActions.exitShowcase()} className="btn !py-1.5 !text-[11px] cursor-pointer">
            Exit Showcase
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 space-y-6">
        {error && (
          <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/50 text-xs font-mono text-rose-200">
            ⚠ {error}
          </div>
        )}

        {!bundle ? (
          <div className="glass hud-corners rounded-2xl p-10 text-center space-y-4 mt-8">
            <div className="text-3xl">◈</div>
            <h2 className="text-xl font-extrabold text-white">Shareable Read-Only Showcase</h2>
            <p className="text-sm text-slate-400 max-w-lg mx-auto leading-relaxed">
              Load a <code className="text-cyan-300">.curio-showcase.json</code> file to inspect its 3D assembly, recorded Black-Box telemetry replay, and linked Engineering Curios. Private chats, user memory, API keys, and live MQTT controls are completely absent here.
            </p>
            <div className="flex justify-center gap-2">
              <button type="button" onClick={() => fileRef.current?.click()} className="btn btn-primary cursor-pointer">
                Open .curio-showcase.json
              </button>
              <button type="button" onClick={() => vaultActions.exitShowcase()} className="btn cursor-pointer">
                Return to Terminal
              </button>
            </div>
          </div>
        ) : (
          <>
            {bundle.description && (
              <p className="text-sm text-slate-300 leading-relaxed max-w-3xl">{bundle.description}</p>
            )}

            {/* 3D Assembly & Recorded Telemetry Replay */}
            {(assemblyBuffer || replay.active) && (
              <section className="glass rounded-2xl overflow-hidden border border-cyan-500/25">
                <div className="px-4 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-abyss/70">
                  <div className="flex items-center gap-2 text-xs font-mono">
                    <span className="hud-label !text-cyan-300">3D Assembly</span>
                    <span className="text-slate-300">{bundle.assembly?.name || '6-DOF Black-Box Replay Rig'}</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] font-mono">
                    {['solid', 'wireframe', 'hologram'].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setRenderMode(m)}
                        className={`px-2 py-0.5 rounded border capitalize cursor-pointer ${renderMode === m ? 'chip-active' : 'bg-void border-slate-800 text-slate-400'}`}
                      >
                        {m}
                      </button>
                    ))}
                    <button type="button" onClick={() => setAutoRotate((v) => !v)} className={`btn !py-0.5 !px-2 !text-[10px] cursor-pointer ${autoRotate ? 'chip-active' : ''}`}>
                      Orbit
                    </button>
                  </div>
                </div>
                <div className="h-[380px] sm:h-[440px] relative bg-void">
                  <ThreeViewport
                    model={assemblyBuffer ? { id: 'showcase_mdl', name: bundle.assembly.name, format: bundle.assembly.format, meta: bundle.assembly.meta } : null}
                    buffer={assemblyBuffer}
                    loadSeq={1}
                    replayJoints={activeReplayJoints}
                    readOnly
                    renderMode={renderMode}
                    autoRotate={autoRotate}
                    gridVisible
                  />
                </div>
                {bundle.telemetry && (
                  <div className="p-3 border-t border-slate-800 bg-abyss/80">
                    <TelemetryReplayBar readOnly />
                  </div>
                )}
              </section>
            )}

            {/* Engineering Curios */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="hud-label">Linked Documentation</span>
                  <h2 className="text-lg font-bold text-white">Engineering Curios ({curios.length})</h2>
                </div>
                {sectors.length > 1 && (
                  <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
                    <button type="button" onClick={() => setSelectedSector('All')} className={`px-2 py-0.5 rounded border cursor-pointer ${selectedSector === 'All' ? 'chip-active' : 'bg-void border-slate-800 text-slate-400'}`}>
                      All
                    </button>
                    {sectors.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSelectedSector(s.id)}
                        className={`px-2 py-0.5 rounded border cursor-pointer ${selectedSector === s.id ? 'chip-active' : 'bg-void border-slate-800 text-slate-400'}`}
                      >
                        {s.icon} {s.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {curios.length === 0 ? (
                <div className="glass rounded-2xl p-6 text-center text-xs font-mono text-slate-400">
                  No Engineering Curios included in this showcase bundle.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {curios.map((c) => (
                    <article key={c.id || c.title} className="glass rounded-2xl p-4 space-y-3 border border-violet-500/20">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-[10px] font-mono text-cyan-300 uppercase">
                            {sectorNameById.get(c.sectorId) || 'Engineering'}
                          </span>
                          <h3 className="text-base font-bold text-white">{c.title}</h3>
                        </div>
                        {c.modelRef?.name && (
                          <span className="px-2 py-0.5 rounded bg-cyan-500/10 border border-cyan-500/35 text-[9px] font-mono text-cyan-200 shrink-0">
                            🧊 {c.modelRef.name}
                          </span>
                        )}
                      </div>

                      {c.lore && (
                        <div className="text-xs text-slate-300">
                          <div className="hud-label mb-1">First-Principles Lore</div>
                          <RichMathText text={c.lore} />
                        </div>
                      )}

                      {c.examSpec && (
                        <div className="p-2.5 rounded-xl bg-void/80 border border-violet-500/25 text-xs text-violet-100">
                          <div className="hud-label !text-cyan-300 mb-1">Spec / Governing Law</div>
                          <RichMathText text={c.examSpec} />
                        </div>
                      )}

                      {c.negativeTrap && (
                        <div className="p-2.5 rounded-xl bg-rose-950/25 border border-rose-500/30 text-xs text-rose-100">
                          <div className="hud-label !text-rose-300 mb-1">Failure Mode / Gotcha</div>
                          <RichMathText text={c.negativeTrap} />
                        </div>
                      )}

                      {c.equationConfig && (
                        <EquationSandbox config={c.equationConfig} compact />
                      )}

                      {c.tags?.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {c.tags.map((t) => (
                            <span key={t} className="px-1.5 py-0.5 rounded bg-void border border-slate-800 text-[9px] font-mono text-slate-400">
                              #{t}
                            </span>
                          ))}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
