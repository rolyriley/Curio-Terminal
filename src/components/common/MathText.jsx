import React from 'react';
import { splitMathSegments, renderMathToHtml } from '../../lib/mathText.js';

export function MathText({ text, className = '' }) {
  const segments = splitMathSegments(text);
  if (segments.length === 0) return null;

  const content = segments.map((seg, i) => {
    if (seg.type === 'math-display') {
      return (
        <span
          key={i}
          className="block my-1 overflow-x-auto"
          dangerouslySetInnerHTML={{ __html: renderMathToHtml(seg.value, true) }}
        />
      );
    }
    if (seg.type === 'math-inline') {
      return (
        <span
          key={i}
          className="inline-math align-baseline"
          dangerouslySetInnerHTML={{ __html: renderMathToHtml(seg.value, false) }}
        />
      );
    }
    return <React.Fragment key={i}>{seg.value}</React.Fragment>;
  });

  return className ? <span className={className}>{content}</span> : <>{content}</>;
}
