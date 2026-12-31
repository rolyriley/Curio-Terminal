import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { hertaStore, hertaActions } from '../../store/hertaStore.js';
import { settingsStore, updateSettings } from '../../services/settings.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { MessageBubble } from './MessageBubble.jsx';
import {
  IMAGE_ACCEPT, MAX_IMAGES_PER_MESSAGE, extractClipboardImageFiles, fileToImageAttachment,
} from '../../lib/imageAttach.js';

const QUICK_CHIPS = [
  { label: '🔍 Audit Curios', prompt: 'Read my Curios and check their factual accuracy, formulas, and traps from first principles.', send: true },
  { label: '⚡ Forge Curio', prompt: 'Help me forge a concise first-principles Curio about: ', send: false },
  { label: '🕸 Map Corrupted', prompt: 'Highlight my corrupted Curios on the knowledge graph and tell me which one to drill first.', send: true },
  { label: '🧊 Inspect 3D Model', prompt: 'Inspect the active 3D model in the Hologram Lab and give me a sharp DFM and structural critique.', send: true },
  { label: '📡 Hardware Check', prompt: 'Summarize the current MQTT hardware telemetry state and flag anything unusual.', send: true },
];

const formatKB = (b) => (!b ? '' : b < 1024 ? `${b} B` : `${Math.round(b / 1024)} KB`);

export function HertaDock() {
  const messages = useStore(hertaStore, (s) => s.messages);
  const isStreaming = useStore(hertaStore, (s) => s.isStreaming);
  const geminiKey = useStore(settingsStore, (s) => s.geminiApiKey);
  const model = useStore(settingsStore, (s) => s.geminiModel);

  const [draft, setDraft] = useState('');
  const [attachments, setAttachments] = useState([]);
  const [dragging, setDragging] = useState(false);
  const dockRef = useRef(null);
  const feedRef = useRef(null);
  const inputRef = useRef(null);
  const fileInputRef = useRef(null);
  const attachmentsCountRef = useRef(0);
  attachmentsCountRef.current = attachments.length;

  useEffect(() => {
    const el = feedRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const addImageFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter(Boolean);
    if (files.length === 0) return 0;

    const remaining = Math.max(0, MAX_IMAGES_PER_MESSAGE - attachmentsCountRef.current);
    if (remaining === 0) {
      vaultActions.toast(`Maximum ${MAX_IMAGES_PER_MESSAGE} images per message.`, 'warn');
      return 0;
    }
    const chosen = files.slice(0, remaining);
    if (files.length > remaining) {
      vaultActions.toast(`Only attaching the first ${remaining} image(s) (max ${MAX_IMAGES_PER_MESSAGE} per message).`, 'warn');
    }
    attachmentsCountRef.current += chosen.length;

    const loaded = [];
    for (const file of chosen) {
      try {
        loaded.push(await fileToImageAttachment(file));
      } catch (err) {
        attachmentsCountRef.current = Math.max(0, attachmentsCountRef.current - 1);
        vaultActions.toast(err?.message || 'Could not attach image.', 'error');
      }
    }
    if (loaded.length > 0) {
      setAttachments((prev) => {
        const next = [...prev, ...loaded].slice(0, MAX_IMAGES_PER_MESSAGE);
        attachmentsCountRef.current = next.length;
        return next;
      });
    }
    return loaded.length;
  };

  useEffect(() => {
    const onWindowPaste = async (e) => {
      if (dockRef.current?.contains(e.target)) return;
      const el = document.activeElement;
      const tag = el?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return;
      const vs = vaultStore.getState();
      if (vs.modal || vs.inspectCurioId || vs.scratchpadOpen) return;
      const { files } = extractClipboardImageFiles(e.clipboardData);
      if (files.length === 0) return;
      e.preventDefault();
      const added = await addImageFiles(files);
      if (added > 0) {
        inputRef.current?.focus();
        vaultActions.toast(`Pasted ${added} image(s) into The Herta terminal.`, 'info');
      }
    };
    window.addEventListener('paste', onWindowPaste);
    return () => window.removeEventListener('paste', onWindowPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const removeAttachment = (id) => {
    setAttachments((prev) => prev.filter((item) => item.id !== id));
  };

  const submit = () => {
    if ((!draft.trim() && attachments.length === 0) || isStreaming) return;
    const text = draft;
    const imgs = attachments;
    setDraft('');
    setAttachments([]);
    hertaActions.sendMessage(text, { images: imgs });
  };

  const handleChip = (chip) => {
    if (chip.send) {
      const imgs = attachments;
      if (imgs.length > 0) setAttachments([]);
      hertaActions.sendMessage(chip.prompt, imgs.length > 0 ? { images: imgs } : undefined);
    } else {
      setDraft(chip.prompt);
      inputRef.current?.focus();
    }
  };

  const handlePaste = (e) => {
    const { files, hasPlainText } = extractClipboardImageFiles(e.clipboardData);
    if (files.length === 0) return;
    if (!hasPlainText) e.preventDefault();
    addImageFiles(files);
  };

  const handleDragOver = (e) => {
    if (!Array.from(e.dataTransfer?.types || []).includes('Files')) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    setDragging(true);
  };

  const handleDragLeave = (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer?.files?.length) addImageFiles(e.dataTransfer.files);
  };

  return (
    <div
      ref={dockRef}
      className="relative flex flex-col h-full overflow-hidden"
      onPaste={handlePaste}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Header (The Herta arcane plum tint + rune-gold #83 badge) */}
      <div className="herta-dock-header px-3 py-2.5 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-md bg-[#f5c451]/12 border border-[#f5c451]/60 flex items-center justify-center text-[11px] font-mono font-bold tabular-nums text-[#f5c451] glow-gold shrink-0">
            #83
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold tracking-wide text-slate-100 truncate">The Herta // Terminal</div>
            <div className="text-[10px] font-mono tabular-nums text-purple-200/65 truncate flex items-center gap-1.5">
              <span className={`w-1.5 h-1.5 rounded-full ${geminiKey ? 'bg-emerald-400' : 'bg-[#f5c451]'}`} />
              <span className="truncate">{geminiKey ? model : 'BYOK KEY MISSING'}</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => { setAttachments([]); hertaActions.clearChat(); }}
            title="Clear conversation"
            className="btn !px-2 !py-1 !text-[10px] !border-purple-400/30 !bg-[#0a0914]/80 hover:!border-[#f5c451]/60 hover:!text-[#f5c451] cursor-pointer"
          >
            Clear
          </button>
          <button type="button" onClick={() => updateSettings({ ui: { dockOpen: false } })} className="btn !px-2 !py-1 xl:hidden cursor-pointer">
            ✕
          </button>
        </div>
      </div>

      {/* BYOK Warning Banner */}
      {!geminiKey && (
        <div className="mx-3 mt-3 p-3 rounded-md bg-[#130f24]/90 border border-[#f5c451]/35 space-y-2 shrink-0 hud-corners-gold">
          <p className="text-[11px] text-amber-100/90 leading-relaxed">
            &ldquo;Bring your own Gemini API key in Settings. Even an Emanator of Erudition isn&rsquo;t running a charity for your compute.&rdquo;
          </p>
          <button type="button" onClick={() => vaultActions.setModal('settings')} className="btn btn-gold w-full !py-1 !text-[10px] cursor-pointer">
            Open Settings → Herta AI (BYOK)
          </button>
        </div>
      )}

      {/* Message Feed */}
      <div ref={feedRef} className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
        {messages.map((m) => <MessageBubble key={m.id} msg={m} />)}
      </div>

      {/* Quick Chips + Input */}
      <div className="p-3 border-t border-purple-400/20 space-y-2 shrink-0 bg-[#080710]/90">
        <div className="flex flex-wrap gap-1">
          {QUICK_CHIPS.map((c) => (
            <button
              key={c.label}
              type="button"
              disabled={isStreaming}
              onClick={() => handleChip(c)}
              className="px-2 py-1 rounded-sm bg-[#110e1f] border border-purple-400/25 hover:border-[#f5c451]/55 text-[10px] font-mono text-slate-300 hover:text-[#f5c451] transition-colors cursor-pointer disabled:opacity-40"
            >
              {c.label}
            </button>
          ))}
        </div>

        {attachments.length > 0 && (
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              {attachments.map((img) => {
                const meta = [img.width && img.height ? `${img.width}×${img.height}` : '', formatKB(img.sizeBytes)].filter(Boolean).join(' • ');
                return (
                  <div key={img.id} className="relative group" title={meta ? `${img.name} (${meta})` : img.name}>
                    <img src={img.dataUrl} alt={img.name} className="w-14 h-14 object-cover rounded-md border border-cyan-400/45 bg-void" />
                    <button
                      type="button"
                      onClick={() => removeAttachment(img.id)}
                      aria-label={`Remove ${img.name}`}
                      className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-sm bg-rose-600 hover:bg-rose-500 text-white text-[9px] leading-none flex items-center justify-center border border-void cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="text-[9px] font-mono tabular-nums text-cyan-300/80">
              {attachments.length}/{MAX_IMAGES_PER_MESSAGE} attached — Ctrl+V paste or drop more
            </div>
          </div>
        )}

        <div className="flex gap-1.5 items-end">
          <input
            ref={fileInputRef}
            type="file"
            accept={IMAGE_ACCEPT}
            multiple
            className="hidden"
            onChange={(e) => { addImageFiles(e.target.files); e.target.value = ''; }}
          />
          <button
            type="button"
            disabled={isStreaming || attachments.length >= MAX_IMAGES_PER_MESSAGE}
            onClick={() => fileInputRef.current?.click()}
            title="Attach image(s) (or Ctrl+V paste / drag & drop)"
            aria-label="Attach image(s)"
            className="btn !py-2.5 !px-2.5 shrink-0 !border-purple-400/25 hover:!border-[#00f0ff]/60 cursor-pointer"
          >
            📎
          </button>
          <textarea
            ref={inputRef}
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
            }}
            placeholder="Ask The Herta or Ctrl+V / drop an image... (Enter to send)"
            className="input-hud flex-1 !py-2 !text-xs resize-none !border-purple-400/25 focus:!border-[#00f0ff]/65"
          />
          {isStreaming ? (
            <button type="button" onClick={() => hertaActions.stopStreaming()} className="btn btn-danger !py-2.5 !px-3 cursor-pointer">Stop</button>
          ) : (
            <button type="button" disabled={!draft.trim() && attachments.length === 0} onClick={submit} className="btn btn-primary !py-2.5 !px-3 cursor-pointer">Send</button>
          )}
        </div>
      </div>

      {dragging && (
        <div className="absolute inset-0 z-20 bg-[#0d0a1c]/85 backdrop-blur-sm border border-dashed border-[#00f0ff]/80 flex items-center justify-center pointer-events-none">
          <div className="text-center space-y-1 px-4">
            <div className="text-sm font-bold font-mono tracking-wider text-[#00f0ff] text-glow-cyan">DROP IMAGE FOR THE HERTA</div>
            <div className="text-[10px] font-mono text-purple-200/80">PNG • JPG • WebP • GIF • HEIC • BMP (max {MAX_IMAGES_PER_MESSAGE})</div>
          </div>
        </div>
      )}
    </div>
  );
}
