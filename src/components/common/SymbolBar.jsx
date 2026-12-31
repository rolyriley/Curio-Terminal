import React from 'react';
import { QUICK_SYMBOLS } from '../../lib/constants.js';

export function SymbolBar({ onInsert, className = '' }) {
  return (
    <div className={`flex flex-wrap gap-1 ${className}`}>
      {QUICK_SYMBOLS.map((sym) => (
        <button
          key={sym}
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsert(sym)}
          className="px-2 py-1 rounded-lg bg-void/90 hover:bg-violet-500/20 border border-slate-800 hover:border-violet-400/60 text-xs font-mono text-slate-200 transition-colors cursor-pointer"
        >
          {sym}
        </button>
      ))}
    </div>
  );
}
