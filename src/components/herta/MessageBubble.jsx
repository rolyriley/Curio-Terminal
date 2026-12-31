import React, { useState } from 'react';
import { ToolCallLog } from './ToolCallLog.jsx';

function renderInline(text) {
  const parts = String(text).split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((p, i) => {
    if (p.startsWith('**') && p.endsWith('**')) return <strong key={i} className="text-white font-semibold">{p.slice(2, -2)}</strong>;
    if (p.startsWith('`') && p.endsWith('`')) return <code key={i} className="font-mono text-[11px] px-1 rounded bg-violet-500/15 text-cyan-200">{p.slice(1, -1)}</code>;
    return <React.Fragment key={i}>{p}</React.Fragment>;
  });
}

function SafeMarkdown({ text }) {
  const blocks = String(text || '').split(/(```[\s\S]*?```)/g);
  return (
    <div className="space-y-1.5 text-xs leading-relaxed break-words">
      {blocks.map((block, idx) => {
        if (block.startsWith('```') && block.endsWith('```')) {
          const inner = block.slice(3, -3).replace(/^[a-zA-Z0-9_-]*\n/, '');
          return (
            <pre key={idx} className="p-2.5 rounded-lg bg-void border border-violet-500/25 font-mono text-[11px] text-cyan-100 overflow-x-auto">
              <code>{inner}</code>
            </pre>
          );
        }
        return block.split('\n').map((line, li) => {
          if (!line.trim()) return <div key={`${idx}-${li}`} className="h-1" />;
          const bullet = /^[-*]\s+(.*)$/.exec(line);
          if (bullet) {
            return (
              <div key={`${idx}-${li}`} className="flex gap-1.5 pl-1">
                <span className="text-violet-400 shrink-0">•</span>
                <span>{renderInline(bullet[1])}</span>
              </div>
            );
          }
          return <p key={`${idx}-${li}`}>{renderInline(line)}</p>;
        });
      })}
    </div>
  );
}

export function MessageBubble({ msg }) {
  const [zoomUrl, setZoomUrl] = useState(null);
  const isUser = msg.role === 'user';
  const imgs = Array.isArray(msg.imageUrls) && msg.imageUrls.length > 0
    ? msg.imageUrls
    : msg.imageUrl ? [msg.imageUrl] : [];

  return (
    <div className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} animate-in`}>
      <div className={`text-[9px] font-mono uppercase tracking-[0.14em] mb-0.5 px-1 ${isUser ? 'text-cyan-300/75' : 'text-[#f5c451]/85'}`}>
        {isUser ? 'Operator' : 'The Herta // #83'}
      </div>
      <div
        className={`max-w-[92%] rounded-lg px-3 py-2.5 border ${
          isUser
            ? 'bg-panel border-cyan-400/28 text-slate-100'
            : 'bg-[#0d0b1a]/95 border-purple-400/25 text-slate-200'
        }`}
      >
        {imgs.length === 1 && (
          <img
            src={imgs[0]}
            alt={isUser ? 'Attached image' : '3D Lab capture'}
            onClick={() => setZoomUrl(imgs[0])}
            className="rounded-md border border-cyan-400/35 mb-2 max-h-48 w-full object-contain bg-void cursor-zoom-in"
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
                className="rounded-md border border-cyan-400/35 h-24 w-full object-cover bg-void cursor-zoom-in"
              />
            ))}
          </div>
        )}
        {msg.text && <SafeMarkdown text={msg.text} />}
        {msg.streaming && !msg.text && (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#f5c451]">
            <span className="w-1.5 h-1.5 rounded-xs bg-[#f5c451] animate-pulse" />
            Interpreting...
          </span>
        )}
        {msg.error && (
          <p className="mt-1.5 text-[11px] font-mono text-rose-200 bg-rose-950/45 border border-rose-500/40 rounded-md p-2">
            {msg.error}
          </p>
        )}
        <ToolCallLog calls={msg.toolCalls} />
      </div>

      {zoomUrl && (
        <div
          className="fixed inset-0 z-[80] bg-black/88 backdrop-blur-sm flex items-center justify-center p-4"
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
            className="max-w-full max-h-[90vh] rounded-md border border-cyan-400/45 shadow-2xl object-contain bg-void"
          />
        </div>
      )}
    </div>
  );
}
