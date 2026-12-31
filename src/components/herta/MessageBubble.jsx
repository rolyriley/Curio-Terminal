import React from 'react';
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
  const isUser = msg.role === 'user';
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
        {msg.imageUrl && (
          <img
            src={msg.imageUrl}
            alt="3D Lab capture"
            className="rounded-lg border border-cyan-500/35 mb-2 max-h-40 w-full object-contain bg-void"
          />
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
    </div>
  );
}
