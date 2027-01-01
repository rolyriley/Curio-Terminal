import React, { useMemo, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { buildSubjectPack } from '../../lib/packPortability.js';
import { exportCuriosToMarkdownZip } from '../../lib/markdownBridge.js';

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function PackExportModal() {
  const open = useStore(vaultStore, (s) => s.modal === 'pack-export');
  const curios = useStore(vaultStore, (s) => s.curios);
  const sectors = useStore(vaultStore, (s) => s.sectors);

  const [sectorId, setSectorId] = useState('All');
  const [tag, setTag] = useState('');
  const [cleanTemplate, setCleanTemplate] = useState(true);
  const [packTitle, setPackTitle] = useState('');
  const [busy, setBusy] = useState(false);

  const previewCount = useMemo(() => {
    const cleanTag = tag.trim().replace(/^#/, '').toLowerCase();
    return curios.filter((c) => {
      if (sectorId !== 'All' && c.sectorId !== sectorId) return false;
      if (cleanTag && !(c.tags || []).some((t) => String(t).toLowerCase() === cleanTag)) return false;
      return true;
    }).length;
  }, [curios, sectorId, tag]);

  if (!open) return null;

  const handleExportPack = () => {
    const pack = buildSubjectPack({ curios, sectors, sectorId, tag, cleanTemplate, title: packTitle });
    const slug = (pack.meta.title || 'subject-pack').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'subject-pack';
    const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' });
    triggerDownload(blob, `${slug}.curio-pack.json`);
    vaultActions.toast(`Exported sanitized pack (${pack.curios.length} Curios).`, 'success');
    vaultActions.setModal(null);
  };

  const handleExportMarkdownZip = async () => {
    setBusy(true);
    try {
      const cleanTag = tag.trim().replace(/^#/, '').toLowerCase();
      const filtered = curios.filter((c) => {
        if (sectorId !== 'All' && c.sectorId !== sectorId) return false;
        if (cleanTag && !(c.tags || []).some((t) => String(t).toLowerCase() === cleanTag)) return false;
        return true;
      });
      const bytes = await exportCuriosToMarkdownZip({ curios: filtered, sectors, sectorId: 'All' });
      const blob = new Blob([bytes], { type: 'application/zip' });
      triggerDownload(blob, `curio-obsidian-${new Date().toISOString().slice(0, 10)}.zip`);
      vaultActions.toast(`Exported ${filtered.length} Markdown notes (.zip).`, 'success');
      vaultActions.setModal(null);
    } catch (err) {
      vaultActions.toast(err?.message || 'Markdown ZIP export failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => vaultActions.setModal(null)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Export Subject Pack or Obsidian Markdown"
        className="glass-strong hud-corners rounded-2xl w-full max-w-lg p-5 space-y-4 animate-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <span className="hud-label">Sanitized Portability</span>
            <h2 className="text-lg font-extrabold text-white">Share Subject Pack / Obsidian</h2>
          </div>
          <button type="button" onClick={() => vaultActions.setModal(null)} className="btn !px-2.5 !py-1 cursor-pointer">✕</button>
        </div>

        <div className="p-2.5 rounded-xl bg-emerald-950/30 border border-emerald-500/35 text-[11px] text-emerald-200 leading-relaxed">
          Strictly strips API keys, <code>&lt;USER_MEMORY&gt;</code>, chat history, UID/email, and local binary image blobs before export.
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label className="hud-label block mb-1">Subject / Sector Filter</label>
            <select value={sectorId} onChange={(e) => setSectorId(e.target.value)} className="input-hud font-mono">
              <option value="All">All Subjects ({curios.length})</option>
              {sectors.map((s) => {
                const cnt = curios.filter((c) => c.sectorId === s.id).length;
                return <option key={s.id} value={s.id}>{s.icon} {s.name} ({cnt})</option>;
              })}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="hud-label block mb-1">Tag Filter (optional)</label>
              <input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="e.g. physics" className="input-hud font-mono" />
            </div>
            <div>
              <label className="hud-label block mb-1">Pack Title (optional)</label>
              <input value={packTitle} onChange={(e) => setPackTitle(e.target.value)} placeholder="IGCSE Mechanics" className="input-hud" />
            </div>
          </div>

          <label className="flex items-center gap-2 text-slate-200 cursor-pointer pt-1">
            <input type="checkbox" checked={cleanTemplate} onChange={(e) => setCleanTemplate(e.target.checked)} />
            <span>Clean template (reset SM-2 review intervals, streaks &amp; pins)</span>
          </label>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-slate-800 text-[11px] font-mono text-slate-400">
          <span>Matching Curios: <strong className="text-cyan-300">{previewCount}</strong></span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            disabled={previewCount === 0 || busy}
            onClick={handleExportPack}
            className="btn btn-primary !py-2.5 cursor-pointer"
          >
            Export .curio-pack.json
          </button>
          <button
            type="button"
            disabled={previewCount === 0 || busy}
            onClick={handleExportMarkdownZip}
            className="btn !py-2.5 !border-violet-400/50 !text-violet-200 cursor-pointer"
          >
            {busy ? 'Zipping…' : 'Export Obsidian .zip (.md)'}
          </button>
        </div>
      </div>
    </div>
  );
}
