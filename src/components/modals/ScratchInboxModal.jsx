import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { inboxStore, inboxActions } from '../../store/inboxStore.js';
import { hertaActions } from '../../store/hertaStore.js';
import { updateSettings } from '../../services/settings.js';
import { buildInboxBatchPrompt } from '../../services/inbox/inboxModel.js';
import {
  IMAGE_ACCEPT,
  MAX_IMAGES_PER_MESSAGE,
  extractClipboardImageFiles,
  fileToImageAttachment,
} from '../../lib/imageAttach.js';

export function ScratchInboxModal() {
  const open = useStore(vaultStore, (s) => s.modal === 'scratch-inbox');
  const sectors = useStore(vaultStore, (s) => s.sectors);
  const items = useStore(inboxStore, (s) => s.items);
  const thumbs = useStore(inboxStore, (s) => s.thumbs);
  const syncMode = useStore(inboxStore, (s) => s.syncMode);

  const [note, setNote] = useState('');
  const [subject, setSubject] = useState('General');
  const [pendingShot, setPendingShot] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const inputRef = useRef(null);
  const fileRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setPendingShot(null);
    setNote('');
    setSelectedIds([]);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  const pendingItems = useMemo(() => items.filter((it) => it.status === 'pending'), [items]);
  const processedCount = items.length - pendingItems.length;

  if (!open) return null;

  const subjectOptions = Array.from(new Set(['General', ...sectors.map((s) => s.name)]));

  const captureFile = async (file) => {
    if (!file) return;
    try {
      const att = await fileToImageAttachment(file);
      setPendingShot(att);
    } catch (err) {
      vaultActions.toast(err?.message || 'Could not process screenshot.', 'error');
    }
  };

  const handleAdd = async (e) => {
    e?.preventDefault?.();
    if (!note.trim() && !pendingShot) return;
    const saved = await inboxActions.addItem({
      note: note.trim(),
      subject,
      attachment: pendingShot,
    });
    if (saved) {
      setNote('');
      setPendingShot(null);
      vaultActions.toast('Captured to Scratch Inbox.', 'success');
      inputRef.current?.focus();
    }
  };

  const handlePaste = (e) => {
    const { files, hasPlainText } = extractClipboardImageFiles(e.clipboardData);
    if (files.length === 0) return;
    if (!hasPlainText) e.preventDefault();
    captureFile(files[0]);
  };

  const toggleSelect = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleProcessWithHerta = async () => {
    const targets = selectedIds.length > 0
      ? items.filter((it) => selectedIds.includes(it.id))
      : pendingItems;
    if (targets.length === 0) {
      vaultActions.toast('Add or select at least one inbox item first.', 'warn');
      return;
    }

    const images = [];
    for (const it of targets) {
      if (images.length >= MAX_IMAGES_PER_MESSAGE) break;
      if (!it.hadImage) continue;
      let shot = thumbs[it.id];
      if (!shot?.dataUrl) {
        shot = await inboxActions.hydrateImage(it.id);
      }
      if (shot?.dataUrl) images.push(shot);
    }

    const prompt = buildInboxBatchPrompt(targets, { attachedImageCount: images.length });
    updateSettings({ ui: { dockOpen: true } });
    vaultActions.setModal(null);
    inboxActions.markProcessed(targets.map((it) => it.id));
    hertaActions.sendMessage(prompt, images.length > 0 ? { images } : undefined);
    vaultActions.toast(`Sent ${targets.length} inbox item(s) to Herta.`, 'info');
  };

  const handleClearProcessed = async () => {
    const count = await inboxActions.clearProcessed();
    if (count > 0) vaultActions.toast(`Cleared ${count} processed item(s).`, 'info');
  };

  return (
    <div
      className="fixed inset-0 z-[65] bg-black/75 backdrop-blur-sm flex items-start justify-center pt-[8vh] p-4 no-print"
      onClick={() => vaultActions.setModal(null)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Scratch Inbox"
        className="glass-strong hud-corners rounded-2xl w-full max-w-xl p-5 space-y-4 animate-in max-h-[84vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
        onPaste={handlePaste}
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3 shrink-0">
          <div>
            <span className="hud-label">Alt+N Quick Capture • {syncMode === 'cloud' ? 'Cloud + Local IDB' : 'Local'}</span>
            <h2 className="text-lg font-extrabold text-white">Scratch Inbox</h2>
          </div>
          <button type="button" onClick={() => vaultActions.setModal(null)} className="btn !px-2.5 !py-1 cursor-pointer">✕</button>
        </div>

        <form onSubmit={handleAdd} className="space-y-2 shrink-0">
          <div className="flex gap-1.5">
            <input
              ref={inputRef}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="1-line mistake note (paste screenshot with Ctrl+V, Enter to capture)..."
              className="input-hud flex-1 text-xs"
            />
            <button type="submit" disabled={!note.trim() && !pendingShot} className="btn btn-primary !px-3 cursor-pointer">
              Add
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Subject tag"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="input-hud !py-1 !px-2 font-mono text-[11px] !w-auto"
              >
                {subjectOptions.map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
              <input
                ref={fileRef}
                type="file"
                accept={IMAGE_ACCEPT}
                className="hidden"
                onChange={(e) => { captureFile(e.target.files?.[0]); e.target.value = ''; }}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="btn !py-1 !px-2 !text-[10px] cursor-pointer"
              >
                📎 Screenshot
              </button>
            </div>
            {pendingShot && (
              <div className="flex items-center gap-1.5 bg-void border border-cyan-500/40 rounded-lg px-1.5 py-0.5">
                <img src={pendingShot.dataUrl} alt="Pending screenshot" className="w-6 h-6 object-cover rounded" />
                <span className="text-[10px] font-mono text-cyan-200 max-w-[120px] truncate">{pendingShot.name}</span>
                <button type="button" onClick={() => setPendingShot(null)} className="text-rose-300 text-[10px] cursor-pointer">✕</button>
              </div>
            )}
          </div>
          <p className="text-[10px] text-slate-500 font-mono">
            Screenshots stay strictly local in IndexedDB; only text metadata syncs to Firestore.
          </p>
        </form>

        <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-1">
          {items.length === 0 ? (
            <div className="py-8 text-center text-xs font-mono text-slate-500">
              Inbox empty. Hit <code className="text-cyan-300">Alt+N</code> anytime during drills to stash a mistake.
            </div>
          ) : (
            items.map((it) => {
              const checked = selectedIds.includes(it.id);
              const thumb = thumbs[it.id];
              return (
                <div
                  key={it.id}
                  className={`flex items-start gap-2 p-2.5 rounded-xl border transition-colors ${
                    it.status === 'processed'
                      ? 'bg-void/40 border-slate-800/70 opacity-65'
                      : 'bg-void/85 border-violet-500/25'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSelect(it.id)}
                    aria-label={`Select ${it.note}`}
                    className="mt-1 cursor-pointer"
                  />
                  {thumb?.dataUrl && (
                    <img
                      src={thumb.dataUrl}
                      alt="Inbox screenshot"
                      className="w-12 h-12 rounded-lg border border-cyan-500/35 object-cover bg-void shrink-0"
                    />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                      <span className="px-1.5 py-0.2 rounded bg-abyss border border-slate-700 text-[9px] font-mono text-violet-200">
                        {it.subject}
                      </span>
                      <span className={`px-1.5 py-0.2 rounded border text-[9px] font-mono ${
                        it.status === 'processed'
                          ? 'bg-emerald-950/50 border-emerald-500/35 text-emerald-300'
                          : 'bg-amber-950/50 border-amber-500/35 text-amber-200'
                      }`}>
                        {it.status}
                      </span>
                      {it.hadImage && !thumb?.dataUrl && (
                        <span className="text-[9px] font-mono text-cyan-300/75">📎 local image (other device)</span>
                      )}
                    </div>
                    <p className="text-xs text-slate-200 break-words">{it.note}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => inboxActions.deleteItem(it.id)}
                    aria-label="Delete inbox item"
                    className="text-xs text-slate-500 hover:text-rose-400 px-1 cursor-pointer shrink-0"
                  >
                    ✕
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800 shrink-0">
          <button
            type="button"
            disabled={processedCount === 0}
            onClick={handleClearProcessed}
            className="btn !py-1.5 !text-[10px] cursor-pointer disabled:opacity-40"
          >
            Clear Processed ({processedCount})
          </button>
          <button
            type="button"
            disabled={selectedIds.length === 0 && pendingItems.length === 0}
            onClick={handleProcessWithHerta}
            className="btn btn-primary !py-1.5 !text-xs cursor-pointer"
          >
            Process {selectedIds.length > 0 ? selectedIds.length : pendingItems.length} with Herta
          </button>
        </div>
      </div>
    </div>
  );
}
