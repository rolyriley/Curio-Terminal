import React from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';

const STYLES = {
  success: 'bg-emerald-950/95 border-emerald-500/50 text-emerald-200',
  error: 'bg-rose-950/95 border-rose-500/50 text-rose-200',
  warn: 'bg-amber-950/95 border-amber-500/50 text-amber-200',
  info: 'bg-abyss/95 border-violet-500/45 text-violet-100',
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
          className={`pointer-events-auto text-left px-3.5 py-2.5 rounded-xl border text-xs font-mono shadow-2xl backdrop-blur-md animate-in cursor-pointer ${STYLES[t.type] || STYLES.info}`}
        >
          {t.message}
        </button>
      ))}
    </div>
  );
}
