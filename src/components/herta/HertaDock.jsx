import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { hertaStore, hertaActions } from '../../store/hertaStore.js';
import { settingsStore, updateSettings } from '../../services/settings.js';
import { vaultActions } from '../../store/vaultStore.js';
import { MessageBubble } from './MessageBubble.jsx';

const QUICK_CHIPS = [
  { label: '🔍 Audit Curios', prompt: 'Read my Curios and check their factual accuracy, formulas, and traps from first principles.', send: true },
  { label: '⚡ Forge Curio', prompt: 'Help me forge a concise first-principles Curio about: ', send: false },
  { label: '🕸 Map Corrupted', prompt: 'Highlight my corrupted Curios on the knowledge graph and tell me which one to drill first.', send: true },
  { label: '🧊 Inspect 3D Model', prompt: 'Inspect the active 3D model in the Hologram Lab and give me a sharp DFM and structural critique.', send: true },
  { label: '📡 Hardware Check', prompt: 'Summarize the current MQTT hardware telemetry state and flag anything unusual.', send: true },
];

export function HertaDock() {
  const messages = useStore(hertaStore, (s) => s.messages);
  const isStreaming = useStore(hertaStore, (s) => s.isStreaming);
  const geminiKey = useStore(settingsStore, (s) => s.geminiApiKey);
  const model = useStore(settingsStore, (s) => s.geminiModel);

  const [draft, setDraft] = useState('');
  const feedRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    const el = feedRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const submit = () => {
    if (!draft.trim() || isStreaming) return;
    const text = draft;
    setDraft('');
    hertaActions.sendMessage(text);
  };

  const handleChip = (chip) => {
    if (chip.send) {
      hertaActions.sendMessage(chip.prompt);
    } else {
      setDraft(chip.prompt);
      inputRef.current?.focus();
    }
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="p-3 border-b border-slate-800/80 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-600/45 to-cyan-500/25 border border-violet-400/55 flex items-center justify-center text-xs font-mono font-bold text-white glow-violet shrink-0">
            #83
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">The Herta // Terminal</div>
            <div className="text-[10px] font-mono text-slate-400 truncate flex items-center gap-1.5">
              <span className={`w-1.5 h-1.5 rounded-full ${geminiKey ? 'bg-emerald-400' : 'bg-amber-400'}`} />
              <span className="truncate">{geminiKey ? model : 'BYOK key missing'}</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button type="button" onClick={() => hertaActions.clearChat()} title="Clear conversation" className="btn !px-2 !py-1 !text-[10px] cursor-pointer">
            Clear
          </button>
          <button type="button" onClick={() => updateSettings({ ui: { dockOpen: false } })} className="btn !px-2 !py-1 xl:hidden cursor-pointer">
            ✕
          </button>
        </div>
      </div>

      {/* BYOK Warning Banner */}
      {!geminiKey && (
        <div className="mx-3 mt-3 p-3 rounded-xl bg-amber-950/35 border border-amber-500/45 space-y-2 shrink-0">
          <p className="text-[11px] text-amber-100 leading-relaxed">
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
      <div className="p-3 border-t border-slate-800/80 space-y-2 shrink-0 bg-void/45">
        <div className="flex flex-wrap gap-1">
          {QUICK_CHIPS.map((c) => (
            <button
              key={c.label}
              type="button"
              disabled={isStreaming}
              onClick={() => handleChip(c)}
              className="px-2 py-1 rounded-lg bg-abyss border border-violet-500/25 hover:border-cyan-400/55 text-[10px] font-mono text-slate-300 hover:text-cyan-200 transition-colors cursor-pointer disabled:opacity-40"
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="flex gap-1.5 items-end">
          <textarea
            ref={inputRef}
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder="Pitch something interesting to The Herta... (Enter to send)"
            className="input-hud flex-1 !py-2 !text-xs resize-none"
          />
          {isStreaming ? (
            <button type="button" onClick={() => hertaActions.stopStreaming()} className="btn btn-danger !py-2.5 !px-3 cursor-pointer">
              Stop
            </button>
          ) : (
            <button type="button" disabled={!draft.trim()} onClick={submit} className="btn btn-primary !py-2.5 !px-3 cursor-pointer">
              Send
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
