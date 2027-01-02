import React from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { mqttStore, mqttActions } from '../../store/mqttStore.js';

const STYLES = {
  success: 'bg-emerald-950/95 border-emerald-500/50 text-emerald-200',
  error: 'bg-rose-950/95 border-rose-500/50 text-rose-200',
  warn: 'bg-amber-950/95 border-amber-500/50 text-amber-200',
  info: 'bg-abyss/95 border-violet-500/45 text-violet-100',
};

export function ToastStack() {
  const toasts = useStore(vaultStore, (s) => s.toasts);
  const pendingGraceMacro = useStore(mqttStore, (s) => s.pendingGraceMacro);
  if (toasts.length === 0 && !pendingGraceMacro) return null;

  return (
    <div className="fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] md:bottom-4 right-3 md:right-4 z-[75] flex flex-col gap-2 pointer-events-none max-w-[calc(100vw-1.5rem)] sm:max-w-sm">
      {pendingGraceMacro && (
        <div
          role="alert"
          data-toast="true"
          data-toast-type="warn"
          className="pointer-events-auto px-3.5 py-2.5 rounded-xl border border-amber-400/70 bg-amber-950/95 text-amber-100 text-xs font-mono shadow-2xl backdrop-blur-md animate-in flex items-center justify-between gap-3"
        >
          <span className="truncate">
            Running <strong>{pendingGraceMacro.macroId}</strong> in 1.2s…
          </span>
          <button
            type="button"
            onClick={() => mqttActions.cancelPendingGraceMacro()}
            className="btn btn-danger !py-0.5 !px-2 !text-[10px] shrink-0 cursor-pointer"
          >
            Cancel
          </button>
        </div>
      )}
      {toasts.map((t) => (
        <div
          key={t.id}
          data-toast="true"
          data-toast-type={t.type || 'info'}
          onClick={() => { if (!t.actionLabel) vaultActions.dismissToast(t.id); }}
          className={`pointer-events-auto text-left px-3.5 py-2.5 rounded-xl border text-xs font-mono shadow-2xl backdrop-blur-md animate-in flex items-center justify-between gap-2.5 ${STYLES[t.type] || STYLES.info} ${t.actionLabel ? '' : 'cursor-pointer'}`}
        >
          <span className="break-words min-w-0 flex-1">{t.message}</span>
          {t.actionLabel && typeof t.onAction === 'function' && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                t.onAction();
                vaultActions.dismissToast(t.id);
              }}
              className="btn btn-gold !py-0.5 !px-2 !text-[10px] shrink-0 cursor-pointer"
            >
              {t.actionLabel}
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss toast"
            onClick={(e) => { e.stopPropagation(); vaultActions.dismissToast(t.id); }}
            className="text-slate-400 hover:text-white text-[10px] shrink-0 cursor-pointer"
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}
