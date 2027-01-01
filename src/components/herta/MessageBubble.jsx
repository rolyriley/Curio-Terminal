import React, { useState } from 'react';
import { ToolCallLog } from './ToolCallLog.jsx';
import { MathText } from '../common/MathText.jsx';
import { renderMathToHtml } from '../../lib/mathText.js';

function renderInline(text) {
  // Split inline code first so backticks never get parsed as LaTeX or bold.
  const codeParts = String(text).split(/(`[^`]+`)/g);
  return codeParts.map((part, ci) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code key={`c-${ci}`} className="font-mono text-[11px] px-1 rounded bg-violet-500/15 text-cyan-200">
          {part.slice(1, -1)}
        </code>
      );
    }
    const boldParts = part.split(/(\*\*[^*]+\*\*)/g);
    return (
      <React.Fragment key={`t-${ci}`}>
        {boldParts.map((bp, bi) => {
          if (bp.startsWith('**') && bp.endsWith('**') && bp.length >= 4) {
            return (
              <strong key={bi} className="text-white font-semibold">
                <MathText text={bp.slice(2, -2)} />
              </strong>
            );
          }
          return <MathText key={bi} text={bp} />;
        })}
      </React.Fragment>
    );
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
        // Split display math blocks ($$...$$) before line-by-line markdown parsing.
        const mathChunks = block.split(/(\$\$[\s\S]+?\$\$)/g);
        return mathChunks.map((chunk, mi) => {
          if (chunk.startsWith('$$') && chunk.endsWith('$$') && chunk.length > 4) {
            const expr = chunk.slice(2, -2).trim();
            if (expr) {
              return (
                <div
                  key={`${idx}-m-${mi}`}
                  className="my-1.5 overflow-x-auto"
                  dangerouslySetInnerHTML={{ __html: renderMathToHtml(expr, true) }}
                />
              );
            }
          }
          return chunk.split('\n').map((line, li) => {
            if (!line.trim()) return <div key={`${idx}-${mi}-${li}`} className="h-1" />;
            const bullet = /^[-*]\s+(.*)$/.exec(line);
            if (bullet) {
              return (
                <div key={`${idx}-${mi}-${li}`} className="flex gap-1.5 pl-1">
                  <span className="text-violet-400 shrink-0">•</span>
                  <span>{renderInline(bullet[1])}</span>
                </div>
              );
            }
            return <p key={`${idx}-${mi}-${li}`}>{renderInline(line)}</p>;
          });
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
      <div className="text-[9px] font-mono uppercase tracking-wider text-slate-500 mb-0.5 px-1">
        {isUser ? 'Operator' : 'The Herta // #83'}
      </div>
      <div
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
        {msg.text && <SafeMarkdown text={msg.text} />}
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
