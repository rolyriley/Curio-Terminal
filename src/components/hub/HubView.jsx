import React, { useRef, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { COLOR_KEYS, QUICK_SECTOR_PRESETS, getSectorStyle } from '../../lib/constants.js';
import { buildBackup, detectBackupFormat } from '../../lib/schema.js';
import { DecayForecastChart } from '../common/DecayForecastChart.jsx';
import { DailyObjectivesStrip } from './DailyObjectivesStrip.jsx';

export function HubView() {
  const sectors = useStore(vaultStore, (s) => s.sectors);
  const curios = useStore(vaultStore, (s) => s.curios);
  const queue = useStore(vaultStore, (s) => s.queue);
  const countdowns = useStore(vaultStore, (s) => s.countdowns);

  const [secName, setSecName] = useState('');
  const [secIcon, setSecIcon] = useState('◈');
  const [secColor, setSecColor] = useState('indigo');
  const [qText, setQText] = useState('');
  const [cdTitle, setCdTitle] = useState('');
  const [cdDate, setCdDate] = useState('');
  const fileRef = useRef(null);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const sortedCountdowns = [...countdowns].sort((a, b) => a.date.localeCompare(b.date));

  const handleExport = () => {
    const text = JSON.stringify(buildBackup(vaultStore.getState()), null, 2);
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `curio-terminal-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    vaultActions.toast('Vault JSON downloaded (v3, legacy-compatible).', 'success');
  };

  const handleCopy = async () => {
    const text = JSON.stringify(buildBackup(vaultStore.getState()), null, 2);
    try {
      await navigator.clipboard.writeText(text);
      vaultActions.toast('Vault JSON copied to clipboard.', 'success');
    } catch {
      vaultActions.toast('Copy blocked — use Export .JSON instead.', 'warn');
    }
  };

  const handleImport = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const info = detectBackupFormat(parsed);
        const cCount = Array.isArray(info.root.curios) ? info.root.curios.length : 0;
        const sCount = Array.isArray(info.root.sectors) ? info.root.sectors.length : 0;
        vaultActions.openConfirm(
          'Import Backup JSON?',
          `Detected ${info.format} format (${cCount} Curios, ${sCount} Sectors). Replacing overwrites current local and cloud vault data.`,
          () => vaultActions.restoreFromBackup(parsed),
        );
      } catch (err) {
        vaultActions.toast(err.message || 'Invalid JSON backup file.', 'error');
      }
      e.target.value = '';
    };
    reader.readAsText(file);
  };

  const confirmCorruptAll = () => {
    const count = curios.filter((c) => c.drillable !== false).length;
    if (count === 0) return vaultActions.toast('No drillable Curios to reset.', 'info');
    vaultActions.openConfirm(
      'Corrupt All Drillable Curios?',
      `Reset all ${count} drillable Curios to CORRUPTED for a fresh pre-exam recall sweep?`,
      () => vaultActions.corruptAllDrillable(),
    );
  };

  const confirmWipe = () => {
    vaultActions.openConfirm(
      'Wipe Everything Blank?',
      'This permanently deletes all Sectors, Curios, Queue items, Countdowns, Scratchpad text, and XP. Export a backup first.',
      () => vaultActions.wipeVault(),
    );
  };

  return (
    <div className="h-full overflow-y-auto p-4 max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-4 content-start">
      <div className="lg:col-span-2">
        <DailyObjectivesStrip />
      </div>
      <div className="lg:col-span-2">
        <DecayForecastChart />
      </div>

      {/* Sector Manager */}
      <section className="glass rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <span className="hud-label">Domains</span>
            <h3 className="text-base font-bold text-white">Sector Manager</h3>
          </div>
          <span className="text-xs font-mono text-slate-400">{sectors.length} active</span>
        </div>

        <form onSubmit={(e) => { e.preventDefault(); if (vaultActions.addSector(secName, secIcon, secColor)) setSecName(''); }} className="flex flex-wrap gap-2">
          <input value={secIcon} onChange={(e) => setSecIcon(e.target.value)} className="input-hud !w-12 text-center" maxLength={2} />
          <input value={secName} onChange={(e) => setSecName(e.target.value)} placeholder="Subject / project name..." className="input-hud flex-1 min-w-36" />
          <select value={secColor} onChange={(e) => setSecColor(e.target.value)} className="input-hud !w-28">
            {COLOR_KEYS.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
          <button type="submit" className="btn btn-primary cursor-pointer">Add</button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {QUICK_SECTOR_PRESETS.map((p) => {
            const exists = sectors.some((s) => s.name.toLowerCase() === p.name.toLowerCase());
            return (
              <button
                key={p.name}
                type="button"
                disabled={exists}
                onClick={() => vaultActions.addSector(p.name, p.icon, p.color)}
                className={`px-2 py-1 rounded-lg text-[10px] font-mono border cursor-pointer ${
                  exists ? 'bg-void/40 border-slate-800 text-slate-600 cursor-not-allowed' : 'bg-void border-slate-800 text-slate-300 hover:border-violet-400/60'
                }`}
              >
                {p.icon} {p.name} {exists ? '✓' : '+'}
              </button>
            );
          })}
        </div>

        <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
          {sectors.length === 0 ? (
            <p className="text-xs font-mono text-slate-500 py-2">No Sectors yet. Add subjects or domains above.</p>
          ) : sectors.map((sec) => {
            const count = curios.filter((c) => c.sectorId === sec.id).length;
            return (
              <div key={sec.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-void/90 border border-slate-800">
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`px-1.5 py-0.5 rounded text-xs font-mono border ${getSectorStyle(sec.color).badge}`}>{sec.icon}</span>
                  <span className="text-xs font-semibold text-white truncate">{sec.name}</span>
                  <span className="text-[10px] font-mono text-slate-500">{count}</span>
                </div>
                <button
                  type="button"
                  onClick={() => vaultActions.openConfirm('Delete Sector', `Delete "${sec.name}"? Attached Curios remain Unassigned.`, () => vaultActions.deleteSector(sec.id))}
                  className="text-[11px] font-mono text-rose-400 hover:text-rose-300 cursor-pointer"
                >
                  Delete
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Curiosity Queue */}
      <section className="glass rounded-2xl p-5 space-y-3">
        <div>
          <span className="hud-label">Capture Buffer</span>
          <h3 className="text-base font-bold text-white">Curiosity Queue</h3>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); vaultActions.addQueueItem(qText); setQText(''); }} className="flex gap-2">
          <input value={qText} onChange={(e) => setQText(e.target.value)} placeholder="Park a rabbit hole mid-study..." className="input-hud flex-1" />
          <button type="submit" className="btn btn-primary cursor-pointer">Park</button>
        </form>
        <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
          {queue.length === 0 ? (
            <p className="text-xs font-mono text-slate-500 py-2">Queue clear. Park distracting rabbit holes here mid-study.</p>
          ) : queue.map((q) => (
            <div key={q.id} className="p-2.5 rounded-xl bg-void/90 border border-slate-800 flex items-center justify-between gap-2">
              <span className="text-xs text-slate-200 break-words flex-1">{q.text}</span>
              <div className="flex items-center gap-1 shrink-0">
                <button type="button" onClick={() => vaultActions.promoteQueueToForge(q.id)} className="px-2 py-1 rounded bg-cyan-500/15 text-[10px] font-mono text-cyan-300 cursor-pointer">Forge</button>
                <button type="button" onClick={() => vaultActions.removeQueueItem(q.id)} className="px-1.5 py-1 text-xs text-slate-500 hover:text-rose-400 cursor-pointer">✕</button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Countdowns */}
      <section className="glass rounded-2xl p-5 space-y-3">
        <div>
          <span className="hud-label">Temporal Anchors</span>
          <h3 className="text-base font-bold text-white">Countdowns</h3>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); vaultActions.addCountdown(cdTitle, cdDate); setCdTitle(''); setCdDate(''); }} className="flex flex-wrap gap-2">
          <input value={cdTitle} onChange={(e) => setCdTitle(e.target.value)} placeholder="Exam or build milestone..." className="input-hud flex-1 min-w-36" />
          <input type="date" value={cdDate} onChange={(e) => setCdDate(e.target.value)} className="input-hud !w-40 font-mono" />
          <button type="submit" className="btn btn-primary cursor-pointer">Add</button>
        </form>
        <div className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
          {sortedCountdowns.length === 0 ? (
            <p className="text-xs font-mono text-slate-500 py-2">No countdowns set. Add exam dates or hardware milestones above.</p>
          ) : sortedCountdowns.map((cd) => {
            const diff = Math.ceil((new Date(`${cd.date}T00:00:00`) - today) / 86400000);
            return (
              <div key={cd.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-void/90 border border-slate-800">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate">{cd.title}</div>
                  <div className="text-[10px] font-mono text-slate-500">{cd.date}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`px-2 py-0.5 rounded font-mono text-[10px] ${diff === 0 ? 'bg-rose-500/20 text-rose-300' : diff > 0 ? 'bg-amber-500/15 text-amber-300' : 'bg-slate-800 text-slate-400'}`}>
                    {diff === 0 ? 'TODAY' : diff > 0 ? `${diff} days` : `${Math.abs(diff)}d ago`}
                  </span>
                  <button type="button" onClick={() => vaultActions.deleteCountdown(cd.id)} className="text-xs text-slate-500 hover:text-rose-400 cursor-pointer">✕</button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Data Portability & Maintenance */}
      <section className="glass rounded-2xl p-5 space-y-3">
        <div>
          <span className="hud-label">Archive &amp; Maintenance</span>
          <h3 className="text-base font-bold text-white">JSON Backup &amp; Vault Controls</h3>
          <p className="text-[11px] text-slate-400 mt-0.5">Imports legacy v2, raw root, and v3 JSON exports seamlessly.</p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={handleExport} className="btn cursor-pointer">Export .JSON</button>
          <button type="button" onClick={handleCopy} className="btn cursor-pointer">Copy JSON</button>
          <button type="button" onClick={() => fileRef.current?.click()} className="btn cursor-pointer">Import .JSON</button>
          <button type="button" onClick={() => vaultActions.setModal('paste')} className="btn cursor-pointer">Paste JSON</button>
          <button type="button" onClick={() => vaultActions.setModal('pack-export')} className="btn !text-cyan-200 !border-cyan-500/35 cursor-pointer">Share Pack / .md</button>
          <button type="button" onClick={() => vaultActions.setModal('pack-import')} className="btn !text-violet-200 !border-violet-500/35 cursor-pointer">Import Pack / .md</button>
          <button type="button" onClick={() => vaultActions.setModal('showcase-export')} className="btn !text-emerald-200 !border-emerald-500/35 cursor-pointer">Generate Showcase</button>
          <button type="button" onClick={() => vaultActions.openShowcase()} className="btn cursor-pointer">Showcase Viewer</button>
          <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={handleImport} />
        </div>

        <div className="pt-2 border-t border-slate-800 grid grid-cols-2 gap-2">
          <button type="button" onClick={confirmCorruptAll} className="btn btn-gold cursor-pointer">Corrupt All Drillable</button>
          <button type="button" onClick={confirmWipe} className="btn btn-danger cursor-pointer">Wipe Vault Blank</button>
        </div>
      </section>
    </div>
  );
}
