import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { COLOR_KEYS, RARITIES, TEMPLATES } from '../../lib/constants.js';
import { EQUATION_PRESETS, normalizeEquationConfig } from '../../lib/safeMathParser.js';
import { normalizeStringList, normalizeTier } from '../../lib/synapseModel.js';
import { SymbolBar } from '../common/SymbolBar.jsx';
import { EquationSandbox } from '../common/EquationSandbox.jsx';

export function ForgeView({ savedModels = [] }) {
  const sectors = useStore(vaultStore, (s) => s.sectors);
  const curios = useStore(vaultStore, (s) => s.curios);
  const editingId = useStore(vaultStore, (s) => s.editingCurioId);
  const forgeDraft = useStore(vaultStore, (s) => s.forgeDraft);

  const [template, setTemplate] = useState('study');
  const [title, setTitle] = useState('');
  const [sectorId, setSectorId] = useState('none');
  const [rarity, setRarity] = useState('common');
  const [lore, setLore] = useState('');
  const [examSpec, setExamSpec] = useState('');
  const [negativeTrap, setNegativeTrap] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [tier, setTier] = useState(2);
  const [keywordsText, setKeywordsText] = useState('');
  const [trapsText, setTrapsText] = useState('');
  const [markSchemeOpen, setMarkSchemeOpen] = useState(false);
  const [drillable, setDrillable] = useState(true);
  const [linkedIds, setLinkedIds] = useState([]);
  const [modelRef, setModelRef] = useState(null);
  const [eqOpen, setEqOpen] = useState(false);
  const [eqConfig, setEqConfig] = useState(null);
  const [showInlineSec, setShowInlineSec] = useState(false);
  const [newSecName, setNewSecName] = useState('');
  const [newSecIcon, setNewSecIcon] = useState('◈');
  const [newSecColor, setNewSecColor] = useState('purple');

  const activeInputRef = useRef(null);
  const specRef = useRef(null);

  useEffect(() => {
    if (editingId) {
      const c = curios.find((x) => x.id === editingId);
      if (c) {
        setTemplate(c.template || 'study');
        setTitle(c.title || '');
        setSectorId(c.sectorId || 'none');
        setRarity(c.rarity || 'common');
        setLore(c.lore || '');
        setExamSpec(c.examSpec || '');
        setNegativeTrap(c.negativeTrap || '');
        setTagsText((c.tags || []).join(', '));
        const normTier = normalizeTier(c.tier);
        const kws = Array.isArray(c.mandatoryKeywords) ? c.mandatoryKeywords : [];
        const trps = Array.isArray(c.examinerTraps) ? c.examinerTraps : [];
        setTier(normTier);
        setKeywordsText(kws.join('\n'));
        setTrapsText(trps.join('\n'));
        setMarkSchemeOpen(normTier !== 2 || kws.length > 0 || trps.length > 0);
        setDrillable(c.drillable !== false);
        setLinkedIds([...(c.linkedIds || [])]);
        setModelRef(c.modelRef || null);
        setEqConfig(c.equationConfig || null);
        setEqOpen(Boolean(c.equationConfig));
      }
      return;
    }
    setTitle(forgeDraft?.title || '');
    setLore(forgeDraft?.lore || '');
    const tplKey = forgeDraft?.template && TEMPLATES[forgeDraft.template] ? forgeDraft.template : 'study';
    setTemplate(tplKey);
    setDrillable(TEMPLATES[tplKey].defaultDrillable);
    setSectorId(forgeDraft?.sectorId || sectors[0]?.id || 'none');
    setRarity('common');
    setExamSpec('');
    setNegativeTrap('');
    setTagsText('');
    setTier(2);
    setKeywordsText('');
    setTrapsText('');
    setMarkSchemeOpen(false);
    setLinkedIds([]);
    setModelRef(null);
    setEqConfig(null);
    setEqOpen(false);
    if (sectors.length === 0) setShowInlineSec(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId, forgeDraft]);

  const tpl = TEMPLATES[template] || TEMPLATES.study;

  const insertSymbol = (sym) => {
    const el = activeInputRef.current || specRef.current;
    if (!el) return;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const next = el.value.slice(0, start) + sym + el.value.slice(end);
    const name = el.dataset.field;
    if (name === 'title') setTitle(next);
    else if (name === 'lore') setLore(next);
    else if (name === 'trap') setNegativeTrap(next);
    else setExamSpec(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + sym.length, start + sym.length);
    });
  };

  const handleCreateInlineSector = () => {
    const sec = vaultActions.addSector(newSecName, newSecIcon, newSecColor);
    if (!sec) return;
    setSectorId(sec.id);
    setNewSecName('');
    setShowInlineSec(false);
    vaultActions.toast(`Added Sector "${sec.name}".`, 'success');
  };

  const updateEqParam = (idx, patch) => {
    setEqConfig((prev) => {
      if (!prev) return prev;
      const params = prev.params.map((p, i) => (i === idx ? { ...p, ...patch } : p));
      return { ...prev, params };
    });
  };

  const addEqParam = () => {
    setEqConfig((prev) => {
      const base = prev || { expression: 'm * x', dependentVar: 'y', independentVar: 'x', params: [] };
      return {
        ...base,
        params: [...base.params, { name: `p${base.params.length + 1}`, min: 0, max: 10, step: 0.5, default: 1, unit: '' }],
      };
    });
  };

  const removeEqParam = (idx) => {
    setEqConfig((prev) => (prev ? { ...prev, params: prev.params.filter((_, i) => i !== idx) } : prev));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!title.trim() || !lore.trim() || !examSpec.trim()) return;
    const tags = tagsText.split(',').map((t) => t.trim().replace(/^#/, '').toLowerCase()).filter(Boolean);
    const mandatoryKeywords = normalizeStringList(keywordsText);
    const examinerTraps = normalizeStringList(trapsText, { splitOnComma: false });
    const equationConfig = eqConfig?.expression?.trim() ? normalizeEquationConfig(eqConfig) : null;
    if (editingId) {
      vaultActions.updateCurio(editingId, {
        title: title.trim(), sectorId, template, rarity, lore: lore.trim(),
        examSpec: examSpec.trim(), negativeTrap: negativeTrap.trim(), tags, drillable, linkedIds, modelRef, equationConfig,
        tier: normalizeTier(tier), mandatoryKeywords, examinerTraps,
      });
      vaultActions.toast(`Updated "${title.trim()}".`, 'success');
      vaultActions.cancelForgeEdit();
      vaultActions.setCenterTab('vault');
      return;
    }
    vaultActions.forgeCurio({
      title, sectorId, template, rarity, lore, examSpec, negativeTrap, tags, drillable, linkedIds, modelRef, equationConfig,
      tier: normalizeTier(tier), mandatoryKeywords, examinerTraps,
    });
    setTitle(''); setLore(''); setExamSpec(''); setNegativeTrap(''); setTagsText('');
    setTier(2); setKeywordsText(''); setTrapsText(''); setMarkSchemeOpen(false);
    setLinkedIds([]); setModelRef(null); setEqConfig(null); setEqOpen(false);
  };

  const others = curios.filter((c) => c.id !== editingId);

  return (
    <div className="h-full overflow-y-auto p-4 max-w-4xl mx-auto">
      <form onSubmit={handleSubmit} className="glass hud-corners rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div>
            <span className="hud-label">{editingId ? 'Edit Mode' : 'Curio Synthesizer'}</span>
            <h2 className="text-xl font-extrabold text-white">{editingId ? `Edit Curio: ${title}` : 'Forge New Curio'}</h2>
          </div>
          {editingId && (
            <button type="button" onClick={() => vaultActions.cancelForgeEdit()} className="btn cursor-pointer">
              Cancel Edit
            </button>
          )}
        </div>

        {/* Templates */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {Object.entries(TEMPLATES).map(([key, t]) => (
            <button
              key={key}
              type="button"
              onClick={() => { setTemplate(key); if (!editingId) setDrillable(t.defaultDrillable); }}
              className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                template === key ? 'bg-violet-500/20 border-violet-400/65 text-white' : 'bg-void border-slate-800 text-slate-300 hover:border-slate-600'
              }`}
            >
              <div className="text-sm font-bold">{t.icon} {t.name}</div>
              <div className="text-[10px] font-mono text-slate-400 mt-0.5">{t.defaultDrillable ? 'Drillable default' : 'Archive default'}</div>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="hud-label block mb-1">Curio Title *</label>
            <input data-field="title" required value={title} onFocus={(e) => { activeInputRef.current = e.target; }} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Buck Converter Duty Cycle" className="input-hud" />
          </div>
          <div>
            <label className="hud-label block mb-1">Rarity</label>
            <select value={rarity} onChange={(e) => setRarity(e.target.value)} className="input-hud capitalize">
              {RARITIES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="hud-label">Sector / Vault</label>
            <button type="button" onClick={() => setShowInlineSec((v) => !v)} className="text-[10px] font-mono text-cyan-300 hover:underline cursor-pointer">
              {showInlineSec ? 'Hide Creator' : '+ New Sector'}
            </button>
          </div>
          <select value={sectorId} onChange={(e) => setSectorId(e.target.value)} className="input-hud">
            <option value="none">◈ Unassigned</option>
            {sectors.map((s) => <option key={s.id} value={s.id}>{s.icon} {s.name}</option>)}
          </select>
          {showInlineSec && (
            <div className="p-2.5 rounded-xl bg-void border border-violet-500/35 flex flex-wrap gap-2 items-center animate-in">
              <input value={newSecIcon} onChange={(e) => setNewSecIcon(e.target.value)} className="input-hud !w-12 text-center" maxLength={2} />
              <input value={newSecName} onChange={(e) => setNewSecName(e.target.value)} placeholder="New subject or project..." className="input-hud flex-1 min-w-36" />
              <select value={newSecColor} onChange={(e) => setNewSecColor(e.target.value)} className="input-hud !w-28">
                {COLOR_KEYS.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
              <button type="button" onClick={handleCreateInlineSector} className="btn btn-primary cursor-pointer">Add</button>
            </div>
          )}
        </div>

        <SymbolBar onInsert={insertSymbol} />

        <div>
          <label className="hud-label block mb-1">{tpl.loreLabel} *</label>
          <textarea data-field="lore" required rows={3} value={lore} onFocus={(e) => { activeInputRef.current = e.target; }} onChange={(e) => setLore(e.target.value)} placeholder={tpl.lorePlaceholder} className="input-hud" />
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label className="hud-label !text-cyan-300">{tpl.specLabel} *</label>
            <button
              type="button"
              onClick={() => {
                const el = specRef.current;
                if (!el) return;
                const s = el.selectionStart ?? examSpec.length;
                const en = el.selectionEnd ?? examSpec.length;
                const sel = examSpec.slice(s, en) || 'keyword';
                const next = `${examSpec.slice(0, s)}{{${sel}}}${examSpec.slice(en)}`;
                setExamSpec(next);
                requestAnimationFrame(() => {
                  el.focus();
                  el.setSelectionRange(s + 2, s + 2 + sel.length);
                });
              }}
              className="text-[10px] font-mono px-2 py-0.5 rounded bg-violet-500/15 border border-violet-400/40 text-violet-200 hover:bg-violet-500/25 cursor-pointer"
            >
              + {'{{Cloze}}'}
            </button>
          </div>
          <textarea ref={specRef} data-field="spec" required rows={3} value={examSpec} onFocus={(e) => { activeInputRef.current = e.target; }} onChange={(e) => setExamSpec(e.target.value)} placeholder={tpl.specPlaceholder} className="input-hud font-mono" />
        </div>

        <div>
          <label className="hud-label !text-rose-300 block mb-1">{tpl.trapLabel}</label>
          <textarea data-field="trap" rows={2} value={negativeTrap} onFocus={(e) => { activeInputRef.current = e.target; }} onChange={(e) => setNegativeTrap(e.target.value)} placeholder={tpl.trapPlaceholder} className="input-hud" />
        </div>

        {/* Collapsible Exam Mark-Scheme Details (Tier, Keywords & Traps) */}
        <div className="rounded-xl bg-void/60 border border-slate-800 p-3 space-y-2.5">
          <button
            type="button"
            onClick={() => setMarkSchemeOpen((v) => !v)}
            className="w-full text-left text-xs font-mono text-emerald-300 hover:text-emerald-200 cursor-pointer flex items-center justify-between gap-2"
          >
            <span className="flex items-center gap-1.5">
              <span>{markSchemeOpen ? '▾' : '▸'}</span>
              <span>Exam Mark-Scheme Details (Tier, Keywords &amp; Traps)</span>
            </span>
            {(tier !== 2 || keywordsText.trim() || trapsText.trim()) && (
              <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 border border-emerald-500/35 text-[9px]">
                T{tier}
                {keywordsText.trim() ? ' • kw' : ''}
                {trapsText.trim() ? ' • traps' : ''}
              </span>
            )}
          </button>

          {markSchemeOpen && (
            <div className="space-y-2.5 pt-1 animate-in">
              <div>
                <label className="hud-label block mb-1">Concept Tier (Graph Hierarchy)</label>
                <select
                  value={tier}
                  onChange={(e) => setTier(normalizeTier(e.target.value))}
                  className="input-hud !py-1.5 text-xs font-mono"
                >
                  <option value={1}>1 — Chapter Anchor (largest node)</option>
                  <option value={2}>2 — Core Subtopic (default)</option>
                  <option value={3}>3 — Granular Mechanism (compact node)</option>
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="hud-label !text-emerald-300 block mb-1">Mandatory Examiner Keywords</label>
                  <textarea
                    rows={3}
                    value={keywordsText}
                    onChange={(e) => setKeywordsText(e.target.value)}
                    placeholder="One keyword per line or comma-separated (e.g. complementary base pairing, rate of collision)"
                    className="input-hud text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="hud-label !text-rose-300 block mb-1">Examiner Traps to Avoid</label>
                  <textarea
                    rows={3}
                    value={trapsText}
                    onChange={(e) => setTrapsText(e.target.value)}
                    placeholder="One trap per line (e.g. confusing osmosis with diffusion across a partially permeable membrane)"
                    className="input-hud text-xs"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Optional Interactive Equation Sandbox */}
        <div className="rounded-xl bg-void/60 border border-slate-800 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setEqOpen((v) => !v)}
              className="text-xs font-mono text-cyan-300 hover:text-cyan-200 cursor-pointer flex items-center gap-1.5"
            >
              <span>{eqOpen ? '▾' : '▸'}</span>
              <span>Interactive Equation Sandbox (optional)</span>
              {eqConfig?.expression && <span className="px-1.5 py-0.2 rounded bg-cyan-500/15 border border-cyan-500/35 text-[9px]">attached</span>}
            </button>
            {eqConfig && (
              <button
                type="button"
                onClick={() => setEqConfig(null)}
                className="text-[10px] font-mono text-rose-300 hover:underline cursor-pointer"
              >
                Remove Equation
              </button>
            )}
          </div>

          {eqOpen && (
            <div className="space-y-2.5 animate-in">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-mono text-slate-400">Presets:</span>
                {EQUATION_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setEqConfig({
                      expression: p.expression,
                      dependentVar: p.dependentVar,
                      independentVar: p.independentVar,
                      params: p.params.map((x) => ({ ...x })),
                    })}
                    className="px-2 py-0.5 rounded bg-abyss border border-slate-700 hover:border-cyan-400/50 text-[10px] font-mono text-slate-200 cursor-pointer"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="sm:col-span-2">
                  <label className="hud-label block mb-1">Expression (zero-eval safe math)</label>
                  <input
                    value={eqConfig?.expression || ''}
                    onChange={(e) => setEqConfig((prev) => ({
                      expression: e.target.value,
                      dependentVar: prev?.dependentVar || 'y',
                      independentVar: prev?.independentVar || prev?.params?.[0]?.name || 'x',
                      params: prev?.params || [],
                    }))}
                    placeholder="e.g. m * v^2 / r or A * sin(omega * t)"
                    className="input-hud font-mono text-xs !py-1.5"
                  />
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label className="hud-label block mb-1">Output</label>
                    <input
                      value={eqConfig?.dependentVar || ''}
                      onChange={(e) => setEqConfig((prev) => ({
                        expression: prev?.expression || '',
                        dependentVar: e.target.value,
                        independentVar: prev?.independentVar || 'x',
                        params: prev?.params || [],
                      }))}
                      placeholder="F"
                      className="input-hud font-mono text-xs !py-1.5"
                    />
                  </div>
                  <div>
                    <label className="hud-label block mb-1">X-axis</label>
                    <input
                      value={eqConfig?.independentVar || ''}
                      onChange={(e) => setEqConfig((prev) => ({
                        expression: prev?.expression || '',
                        dependentVar: prev?.dependentVar || 'y',
                        independentVar: e.target.value,
                        params: prev?.params || [],
                      }))}
                      placeholder="v"
                      className="input-hud font-mono text-xs !py-1.5"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="hud-label">Parameters</span>
                  <button type="button" onClick={addEqParam} className="text-[10px] font-mono text-cyan-300 hover:underline cursor-pointer">+ Add Param</button>
                </div>
                {(eqConfig?.params || []).map((p, idx) => (
                  <div key={idx} className="grid grid-cols-6 gap-1.5 items-center text-[10px] font-mono">
                    <input value={p.name} onChange={(e) => updateEqParam(idx, { name: e.target.value })} placeholder="var" className="input-hud !py-1 !px-1.5 !text-[10px]" />
                    <input type="number" step="any" value={p.min} onChange={(e) => updateEqParam(idx, { min: Number(e.target.value) })} placeholder="min" className="input-hud !py-1 !px-1.5 !text-[10px]" />
                    <input type="number" step="any" value={p.max} onChange={(e) => updateEqParam(idx, { max: Number(e.target.value) })} placeholder="max" className="input-hud !py-1 !px-1.5 !text-[10px]" />
                    <input type="number" step="any" value={p.default} onChange={(e) => updateEqParam(idx, { default: Number(e.target.value) })} placeholder="def" className="input-hud !py-1 !px-1.5 !text-[10px]" />
                    <input value={p.unit} onChange={(e) => updateEqParam(idx, { unit: e.target.value })} placeholder="unit" className="input-hud !py-1 !px-1.5 !text-[10px]" />
                    <button type="button" onClick={() => removeEqParam(idx)} className="btn btn-danger !py-1 !px-1.5 !text-[10px] cursor-pointer">✕</button>
                  </div>
                ))}
              </div>

              {eqConfig?.expression?.trim() && eqConfig.params?.length > 0 && (
                <EquationSandbox config={eqConfig} compact />
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="hud-label block mb-1">Tags (comma-separated)</label>
            <input value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="electronics, cad, formula" className="input-hud font-mono" />
          </div>
          <div>
            <label className="hud-label !text-cyan-300 block mb-1">Linked 3D Model (optional)</label>
            <select
              value={modelRef?.id || ''}
              onChange={(e) => {
                const picked = savedModels.find((m) => m.id === e.target.value);
                setModelRef(picked ? { id: picked.id, name: picked.name, format: picked.format, sizeBytes: picked.sizeBytes, storage: 'local', addedAt: picked.addedAt, ...(picked.meta ? { meta: picked.meta } : {}) } : null);
              }}
              className="input-hud font-mono"
            >
              <option value="">None</option>
              {modelRef && !savedModels.some((m) => m.id === modelRef.id) && (
                <option value={modelRef.id}>{modelRef.name} (synced ref)</option>
              )}
              {savedModels.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.format.toUpperCase()})</option>)}
            </select>
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs font-mono text-slate-300 cursor-pointer">
          <input type="checkbox" checked={drillable} onChange={(e) => setDrillable(e.target.checked)} />
          <span>Include in Repair Terminal active-recall drills</span>
        </label>

        <div>
          <label className="hud-label block mb-1.5">Related Curios (bidirectional links)</label>
          <div className="flex flex-wrap gap-1.5 p-2.5 rounded-xl bg-void border border-slate-800 max-h-28 overflow-y-auto">
            {others.length === 0 ? (
              <span className="text-[11px] font-mono text-slate-500">Forge more Curios to link them here, or type [[Title]] above.</span>
            ) : others.map((c) => {
              const picked = linkedIds.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setLinkedIds((ids) => (ids.includes(c.id) ? ids.filter((x) => x !== c.id) : [...ids, c.id]))}
                  className={`px-2 py-1 rounded-lg font-mono text-[11px] border cursor-pointer ${picked ? 'chip-active' : 'bg-abyss border-slate-800 text-slate-400 hover:text-white'}`}
                >
                  {picked ? '✓ ' : '+ '}{c.title}
                </button>
              );
            })}
          </div>
        </div>

        <button type="submit" className="btn btn-primary w-full !py-2.5 text-sm glow-violet cursor-pointer">
          {editingId ? 'Save Changes' : '+ Forge Curio (+25 XP)'}
        </button>
      </form>
    </div>
  );
}
