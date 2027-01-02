import React, { useState } from 'react';
import { ToolCallLog } from './ToolCallLog.jsx';
import { CalendarProposalCard } from './CalendarProposalCard.jsx';
import { RichMathText } from '../common/RichMathText.js';

export function MessageBubble({ msg, onFork }) {
  const [zoomUrl, setZoomUrl] = useState(null);
  const isUser = msg.role === 'user';
  const imgs = Array.isArray(msg.imageUrls) && msg.imageUrls.length > 0
    ? msg.imageUrls
    : msg.imageUrl ? [msg.imageUrl] : [];
  const memoryChanged = Array.isArray(msg.toolCalls) && msg.toolCalls.some(
    (tc) => (tc.name === 'save_user_memory' || tc.name === 'delete_user_memory') && tc.status === 'done',
  );
  const calendarProposals = Array.isArray(msg.toolCalls)
    ? msg.toolCalls
      .filter((tc) => tc.name === 'propose_calendar_event' && tc.response?.proposal && tc.response?.status === 'PENDING_USER_CONFIRMATION')
      .map((tc) => tc.response.proposal)
    : [];

  return (
    <div className={`group flex flex-col ${isUser ? 'items-end' : 'items-start'} animate-in`}>
      <div className="text-[9px] font-mono uppercase tracking-wider text-slate-500 mb-0.5 px-1 flex items-center gap-1.5 flex-wrap">
        <span>{isUser ? 'Operator' : 'The Herta // #83'}</span>
        {!isUser && !msg.synthetic && msg.model && (
          <span
            className="px-1.5 py-0.2 rounded bg-abyss/90 border border-slate-700/70 text-[8px] font-mono text-cyan-300/85 normal-case tracking-normal"
            title={`Replied by ${msg.model}`}
          >
            {msg.model}
          </span>
        )}
        {!msg.synthetic && onFork && (
          <button
            type="button"
            onClick={() => onFork(msg.id)}
            title="Fork chat from this message into a new branch thread"
            className="opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity px-1.5 py-0.2 rounded bg-abyss border border-violet-500/35 text-[8px] text-violet-300 hover:text-cyan-200 cursor-pointer normal-case tracking-normal"
          >
            ⑂ Fork
          </button>
        )}
      </div>
      <div
        data-chat-bubble={isUser ? 'user' : 'herta'}
        className={`max-w-[92%] rounded-2xl px-3 py-2.5 border ${
          isUser
            ? 'bg-violet-600/20 border-violet-400/40 text-violet-50'
            : 'bg-void/85 border-slate-800 text-slate-200'
        }`}
      >
        {imgs.length === 1 && (
          <img
            src={imgs[0]}
            alt={isUser ? 'Attached image' : '3D Lab capture'}
            onClick={() => setZoomUrl(imgs[0])}
            className="rounded-lg border border-cyan-500/35 mb-2 max-h-48 w-full object-contain bg-void cursor-zoom-in"
          />
        )}
        {imgs.length > 1 && (
          <div className="grid grid-cols-2 gap-1.5 mb-2">
            {imgs.map((src, i) => (
              <img
                key={`${msg.id}-img-${i}`}
                src={src}
                alt={isUser ? `Attached image ${i + 1}` : `Capture ${i + 1}`}
                onClick={() => setZoomUrl(src)}
                className="rounded-lg border border-cyan-500/35 h-24 w-full object-cover bg-void cursor-zoom-in"
              />
            ))}
          </div>
        )}
        {msg.hadImage && imgs.length === 0 && (
          <div className="mb-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-500/10 border border-cyan-500/30 text-[10px] font-mono text-cyan-200/85">
            📎 Image attached in earlier session
          </div>
        )}
        {msg.text && <RichMathText text={msg.text} className="text-xs leading-relaxed" />}
        {msg.streaming && !msg.text && (
          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-cyan-300">
            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse" />
            Interpreting...
          </span>
        )}
        {msg.error && (
          <p className="mt-1.5 text-[11px] font-mono text-rose-200 bg-rose-950/50 border border-rose-500/40 rounded-lg p-2">
            {msg.error}
          </p>
        )}
        {memoryChanged && (
          <div className="mt-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-[9px] font-mono text-emerald-200">
            ◈ Memory updated
          </div>
        )}
        {calendarProposals.map((p) => (
          <CalendarProposalCard key={p.id} proposal={p} />
        ))}
        <ToolCallLog calls={msg.toolCalls} />
      </div>

      {zoomUrl && (
        <div
          className="fixed inset-0 z-[80] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setZoomUrl(null)}
        >
          <button
            type="button"
            onClick={() => setZoomUrl(null)}
            aria-label="Close image preview"
            className="fixed top-4 right-4 btn !px-3 !py-1.5 cursor-pointer"
          >
            ✕
          </button>
          <img
            src={zoomUrl}
            alt="Full size preview"
            className="max-w-full max-h-[90vh] rounded-xl border border-cyan-500/45 shadow-2xl object-contain bg-void"
          />
        </div>
      )}
    </div>
  );
}
