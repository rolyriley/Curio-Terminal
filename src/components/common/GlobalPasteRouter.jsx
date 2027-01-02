import React, { useEffect, useState } from 'react';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { hertaActions } from '../../store/hertaStore.js';
import { inboxActions } from '../../store/inboxStore.js';
import { updateSettings } from '../../services/settings.js';
import { extractClipboardImageFiles, fileToImageAttachment } from '../../lib/imageAttach.js';
import { SketchPad } from './SketchPad.jsx';

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(new Error('Failed to read pasted image.'));
    r.readAsDataURL(file);
  });
}

export function GlobalPasteRouter() {
  const [choice, setChoice] = useState(null); // { files, text }
  const [annotatingUrl, setAnnotatingUrl] = useState(null);

  useEffect(() => {
    const onPaste = (e) => {
      const target = e.target;
      if (target?.closest?.('[data-herta-dock="true"]') || target?.closest?.('[data-sketchpad="true"]')) return;
      const el = document.activeElement;
      const tag = el?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return;
      const vs = vaultStore.getState();
      if (vs.modal || vs.inspectCurioId || vs.scratchpadOpen || vs.deckMode || vs.showcaseMode) return;

      const { files } = extractClipboardImageFiles(e.clipboardData);
      const text = String(e.clipboardData?.getData?.('text/plain') || '').trim();
      if (files.length === 0 && !text) return;

      e.preventDefault();
      setChoice({ files, text });
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  const handleSendToHerta = async () => {
    const cur = choice;
    setChoice(null);
    if (!cur) return;
    updateSettings({ ui: { dockOpen: true } });
    if (cur.files.length > 0) {
      const atts = [];
      for (const f of cur.files.slice(0, 4)) {
        try { atts.push(await fileToImageAttachment(f)); } catch { /* noop */ }
      }
      if (atts.length > 0) hertaActions.stageAttachments(atts);
    }
    if (cur.text) {
      hertaActions.sendMessage(cur.text);
    } else {
      vaultActions.toast(`Staged ${cur.files.length} image(s) for Herta.`, 'success');
      setTimeout(() => document.getElementById('herta-chat-input')?.focus(), 50);
    }
  };

  const handleAnnotate = async () => {
    const cur = choice;
    setChoice(null);
    if (!cur) return;
    if (cur.files.length > 0) {
      try {
        const url = await readFileAsDataUrl(cur.files[0]);
        setAnnotatingUrl(url);
      } catch {
        setAnnotatingUrl('');
      }
    } else {
      setAnnotatingUrl('');
    }
  };

  const handleSaveToInbox = async () => {
    const cur = choice;
    setChoice(null);
    if (!cur) return;
    const atts = [];
    for (const f of cur.files.slice(0, 4)) {
      try { atts.push(await fileToImageAttachment(f)); } catch { /* noop */ }
    }
    await inboxActions.addItem({
      subject: 'Pasted',
      note: cur.text || 'Pasted screenshot for review',
      images: atts,
    });
    vaultActions.toast('Saved pasted content to Scratch Inbox.', 'success');
  };

  return (
    <>
      {choice && (
        <div
          role="dialog"
          aria-label="Global paste router"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[72] glass-strong border border-cyan-400/55 rounded-2xl px-3.5 py-2.5 shadow-2xl flex flex-wrap items-center gap-2 text-xs font-mono max-w-[95vw] animate-in"
        >
          <span className="text-cyan-200 font-bold">
            Pasted {choice.files.length > 0 ? `${choice.files.length} image${choice.files.length > 1 ? 's' : ''}` : `${choice.text.slice(0, 24)}${choice.text.length > 24 ? '…' : ''}`}:
          </span>
          <button type="button" onClick={handleSendToHerta} className="btn btn-primary !py-1 !px-2.5 !text-[10px] cursor-pointer">
            Send to Herta
          </button>
          <button type="button" onClick={handleAnnotate} className="btn !py-1 !px-2.5 !text-[10px] !border-violet-400/55 !text-violet-200 cursor-pointer">
            Annotate in Scratchpad
          </button>
          <button type="button" onClick={handleSaveToInbox} className="btn btn-gold !py-1 !px-2.5 !text-[10px] cursor-pointer">
            Save to Scratch Inbox
          </button>
          <button type="button" onClick={() => setChoice(null)} aria-label="Dismiss paste chooser" className="text-slate-400 hover:text-white px-1 cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {annotatingUrl !== null && (
        <div data-sketchpad="true">
          <SketchPad
            initialFullscreen
            initialUnderImage={annotatingUrl || null}
            title="Diagram Annotator"
            onClose={() => setAnnotatingUrl(null)}
            onSendToHerta={(att) => {
              hertaActions.stageAttachments([att]);
              updateSettings({ ui: { dockOpen: true } });
              setAnnotatingUrl(null);
              vaultActions.toast('Annotated diagram staged in Herta.', 'success');
            }}
            onSketchToLatex={(att, prompt) => {
              hertaActions.sendMessage(prompt, { images: [att] });
              updateSettings({ ui: { dockOpen: true } });
              setAnnotatingUrl(null);
            }}
          />
        </div>
      )}
    </>
  );
}
