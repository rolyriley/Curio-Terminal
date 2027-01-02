import React, { useMemo, useState } from 'react';
import { vaultActions } from '../../store/vaultStore.js';
import { hertaActions } from '../../store/hertaStore.js';
import { updateSettings } from '../../services/settings.js';
import { SketchPad } from '../common/SketchPad.jsx';

const LANG_OPTIONS = [
  { id: 'all', label: 'All' },
  { id: 'mandarin', label: 'Mandarin 中文' },
  { id: 'malay', label: 'Malay BM' },
  { id: 'english', label: 'English' },
];

function detectLanguage(curio, sectorName = '') {
  const hay = `${sectorName} ${(curio.tags || []).join(' ')} ${curio.title || ''}`.toLowerCase();
  if (/mandarin|chinese|中文|华语|成语|hanzi|pinyin|bc\b/.test(hay) || /[\u4e00-\u9fff]/.test(curio.title || '')) return 'mandarin';
  if (/malay|bm\b|bahasa|peribahasa|karangan|kosa/.test(hay)) return 'malay';
  if (/english|essay|vocab|idiom|connector|fle\b/.test(hay)) return 'english';
  return null;
}

export function LanguageVocabView({ curios = [], sectors = [] }) {
  const [langFilter, setLangFilter] = useState('all');
  const [showPinyin, setShowPinyin] = useState(true);
  const [practiceTerm, setPracticeTerm] = useState(null);
  const [newLang, setNewLang] = useState('mandarin');
  const [newTerm, setNewTerm] = useState('');
  const [newPinyin, setNewPinyin] = useState('');
  const [newMeaning, setNewMeaning] = useState('');
  const [newExample, setNewExample] = useState('');
  const [adding, setAdding] = useState(false);

  const sectorMap = useMemo(() => new Map(sectors.map((s) => [s.id, s.name])), [sectors]);

  const entries = useMemo(() => curios
    .map((c) => {
      const lang = detectLanguage(c, sectorMap.get(c.sectorId) || '');
      if (!lang) return null;
      return { curio: c, lang };
    })
    .filter(Boolean)
    .filter((it) => langFilter === 'all' || it.lang === langFilter), [curios, sectorMap, langFilter]);

  const handleAdd = (e) => {
    e.preventDefault();
    if (!newTerm.trim() || !newMeaning.trim()) return vaultActions.toast('Enter term and meaning.', 'warn');
    const secName = newLang === 'mandarin' ? 'Mandarin' : newLang === 'malay' ? 'Malay BM' : 'English';
    let sec = sectors.find((s) => s.name.toLowerCase() === secName.toLowerCase());
    if (!sec) sec = vaultActions.addSector(secName, '🌐', newLang === 'mandarin' ? 'amber' : newLang === 'malay' ? 'emerald' : 'cyan');
    const pinyinLine = newLang === 'mandarin' && newPinyin.trim() ? `Pinyin: ${newPinyin.trim()}\n` : '';
    vaultActions.forgeCurio({
      title: newTerm.trim(),
      sectorId: sec?.id || 'none',
      template: 'study',
      rarity: 'common',
      examSpec: `${pinyinLine}${newMeaning.trim()}`,
      lore: newExample.trim() || `${secName} essay phrase / vocabulary entry.`,
      tags: ['vocab', newLang, ...(newLang === 'mandarin' ? ['pinyin'] : [])],
      drillable: true,
    });
    setNewTerm(''); setNewPinyin(''); setNewMeaning(''); setNewExample('');
    setAdding(false);
  };

  const renderSpecWithPinyinToggle = (text, lang) => {
    const raw = String(text || '');
    if (lang !== 'mandarin' || showPinyin) return raw;
    return raw.replace(/^Pinyin:\s*.*$/gim, 'Pinyin: [hidden]').trim();
  };

  return (
    <div className="space-y-3">
      <div className="glass rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {LANG_OPTIONS.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => setLangFilter(l.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border cursor-pointer ${
                langFilter === l.id ? 'chip-active' : 'bg-void border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              {l.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
          <label className="flex items-center gap-1.5 text-amber-200 cursor-pointer">
            <input type="checkbox" checked={showPinyin} onChange={(e) => setShowPinyin(e.target.checked)} />
            <span>Show Pinyin</span>
          </label>
          <button type="button" onClick={() => setAdding((v) => !v)} className="btn btn-primary !py-1 !px-2.5 !text-[10px] cursor-pointer">
            {adding ? 'Close' : '+ Vocab Entry'}
          </button>
        </div>
      </div>

      {adding && (
        <form onSubmit={handleAdd} className="glass rounded-2xl p-4 space-y-2 border border-violet-500/35 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select value={newLang} onChange={(e) => setNewLang(e.target.value)} className="input-hud font-mono">
              <option value="mandarin">Mandarin (中文)</option>
              <option value="malay">Malay (BM)</option>
              <option value="english">English</option>
            </select>
            <input value={newTerm} onChange={(e) => setNewTerm(e.target.value)} placeholder="Word / idiom / character..." className="input-hud" required />
            {newLang === 'mandarin' && (
              <input value={newPinyin} onChange={(e) => setNewPinyin(e.target.value)} placeholder="Pinyin (e.g. wēn gù zhī xīn)" className="input-hud font-mono" />
            )}
          </div>
          <input value={newMeaning} onChange={(e) => setNewMeaning(e.target.value)} placeholder="Meaning / exam definition..." className="input-hud" required />
          <input value={newExample} onChange={(e) => setNewExample(e.target.value)} placeholder="Example essay sentence / connector usage..." className="input-hud" />
          <div className="flex justify-end">
            <button type="submit" className="btn btn-primary cursor-pointer">Save to Vault</button>
          </div>
        </form>
      )}

      {practiceTerm && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-mono text-cyan-200 px-1">
            Handwriting Practice: <strong className="text-white text-sm ml-1">{practiceTerm.title}</strong>
          </div>
          <SketchPad
            title={`Practice: ${practiceTerm.title}`}
            onClose={() => setPracticeTerm(null)}
            onSendToHerta={(att) => {
              hertaActions.sendMessage(`Grade my handwritten character/phrase "${practiceTerm.title}" for stroke balance and accuracy.`, { images: [att] });
              updateSettings({ ui: { dockOpen: true } });
              setPracticeTerm(null);
            }}
          />
        </div>
      )}

      {entries.length === 0 ? (
        <div className="glass rounded-2xl p-8 text-center space-y-2">
          <p className="text-sm font-bold text-white">No Language Vocab Entries Yet</p>
          <p className="text-xs text-slate-400">Add Malay, Mandarin, or English essay phrases above — or tag existing Curios with <code>#mandarin</code>, <code>#malay</code>, <code>#english</code>, or <code>#vocab</code>.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-3">
          {entries.map(({ curio, lang }) => (
            <div key={curio.id} className="glass rounded-2xl p-3.5 space-y-2 border border-slate-800 hover:border-violet-500/45 transition-colors">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-abyss border border-slate-700 text-cyan-300">
                    {lang}
                  </span>
                  <h4 className="text-lg font-extrabold text-white mt-1 break-words">{curio.title}</h4>
                </div>
                <button
                  type="button"
                  onClick={() => vaultActions.setInspectCurioId(curio.id)}
                  className="text-[10px] font-mono text-slate-400 hover:text-cyan-300 cursor-pointer shrink-0"
                >
                  Inspect
                </button>
              </div>
              <p className="text-xs font-mono text-cyan-100 whitespace-pre-wrap">
                {renderSpecWithPinyinToggle(curio.examSpec, lang)}
              </p>
              {curio.lore && <p className="text-[11px] text-slate-400 line-clamp-2">{curio.lore}</p>}
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setPracticeTerm(curio)}
                  className="btn !py-1 !px-2.5 !text-[10px] !border-violet-400/45 !text-violet-200 cursor-pointer"
                >
                  ✎ Practice in Scratchpad
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
