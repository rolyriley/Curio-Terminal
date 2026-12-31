import React from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';

const STYLES = {
  success: 'bg-emerald-950/95 border-emerald-500/45 text-emerald-200',
  error: 'bg-rose-950/95 border-rose-500/45 text-rose-200',
  warn: 'bg-[#1a1508]/95 border-[#f5c451]/45 text-[#f5c451]',
  info: 'bg-abyss/95 border-cyan-400/40 text-cyan-100',
};

export function ToastStack() {
  const toasts = useStore(vaultStore, (s) => s.toasts);
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[70] flex flex-col gap-2 pointer-events-none max-w-sm">
      {toasts.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => vaultActions.dismissToast(t.id)}
          className={`pointer-events-auto text-left px-3 py-2 rounded-md border text-[11px] font-mono shadow-lg backdrop-blur-md animate-in cursor-pointer ${STYLES[t.type] || STYLES.info}`}
        >
          {t.message}
        </button>
      ))}
    </div>
  );
}
