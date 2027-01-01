import React from 'react';
import { splitWikiSegments, findCurioByTitle } from '../../lib/wikilinks.js';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { RichMathText } from './RichMathText.js';

export function RichText({ text, className = '' }) {
  const curios = useStore(vaultStore, (s) => s.curios);
  const segments = splitWikiSegments(text);

  if (segments.length === 0) return null;
  if (segments.length === 1 && segments[0].type === 'text') {
    return <RichMathText text={text} className={className} />;
  }

  return (
    <div className={`whitespace-pre-wrap break-words ${className}`}>
      {segments.map((seg, i) => {
        if (seg.type === 'text') return <RichMathText key={i} text={seg.value} inline />;
        const existing = findCurioByTitle(curios, seg.value);
        if (existing) {
          return (
            <button
              key={i}
              type="button"
              onClick={() => vaultActions.setInspectCurioId(existing.id)}
              className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded-md bg-cyan-500/15 hover:bg-cyan-500/30 border border-cyan-500/35 text-cyan-300 font-mono text-xs transition-colors"
            >
              [[{seg.value}]]
            </button>
          );
        }
        return (
          <button
            key={i}
            type="button"
            onClick={() => vaultActions.forgeFromGhostTitle(seg.value)}
            title="Ghost link — click to forge this Curio"
            className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded-md bg-violet-500/10 hover:bg-violet-500/25 border border-dashed border-violet-400/50 text-violet-300 font-mono text-xs transition-colors"
          >
            [[{seg.value}]] +
          </button>
        );
      })}
    </div>
  );
}
