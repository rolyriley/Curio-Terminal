import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { COLOR_KEYS, RARITIES, TEMPLATES } from '../../lib/constants.js';
import { SymbolBar } from '../common/SymbolBar.jsx';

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
  const [drillable, setDrillable] = useState(true);
  const [linkedIds, setLinkedIds] = useState([]);
  const [modelRef, setModelRef] = useState(null);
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
        setDrillable(c.drillable !== false);
        setLinkedIds([...(c.linkedIds || [])]);
        setModelRef(c.modelRef || null);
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
    setLinkedIds([]);
    setModelRef(null);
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

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!title.trim() || !lore.trim() || !examSpec.trim()) return;
    const tags = tagsText.split(',').map((t) => t.trim().replace(/^#/, '').toLowerCase()).filter(Boolean);
    if (editingId) {
      vaultActions.updateCurio(editingId, {
        title: title.trim(), sectorId, template, rarity, lore: lore.trim(),
        examSpec: examSpec.trim(), negativeTrap: negativeTrap.trim(), tags, drillable, linkedIds, modelRef,
      });
      vaultActions.toast(`Updated "${title.trim()}".`, 'success');
      vaultActions.cancelForgeEdit();
      vaultActions.setCenterTab('vault');
      return;
    }
    vaultActions.forgeCurio({
      title, sectorId, template, rarity, lore, examSpec, negativeTrap, tags, drillable, linkedIds, modelRef,
    });
    setTitle(''); setLore(''); setExamSpec(''); setNegativeTrap(''); setTagsText(''); setLinkedIds([]); setModelRef(null);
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
          <label className="hud-label !text-cyan-300 block mb-1">{tpl.specLabel} *</label>
          <textarea ref={specRef} data-field="spec" required rows={3} value={examSpec} onFocus={(e) => { activeInputRef.current = e.target; }} onChange={(e) => setExamSpec(e.target.value)} placeholder={tpl.specPlaceholder} className="input-hud font-mono" />
        </div>

        <div>
          <label className="hud-label !text-rose-300 block mb-1">{tpl.trapLabel}</label>
          <textarea data-field="trap" rows={2} value={negativeTrap} onFocus={(e) => { activeInputRef.current = e.target; }} onChange={(e) => setNegativeTrap(e.target.value)} placeholder={tpl.trapPlaceholder} className="input-hud" />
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
