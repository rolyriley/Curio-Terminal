import React from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { trashStore, trashActions } from '../../store/trashStore.js';

export function TrashModal() {
  const open = useStore(vaultStore, (s) => s.modal === 'trash');
  const items = useStore(trashStore, (s) => s.items);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[65] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => vaultActions.setModal(null)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Trash Bin"
        className="glass-strong hud-corners rounded-2xl w-full max-w-lg max-h-[82dvh] flex flex-col overflow-hidden border border-rose-500/35"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-void/85">
          <div>
            <div className="text-sm font-bold text-white">🗑 Trash Bin ({items.length})</div>
            <div className="text-[10px] font-mono text-slate-400">Soft-deleted Curios, chat threads, parts &amp; Kanban cards</div>
          </div>
          <div className="flex items-center gap-2">
            {items.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  trashActions.emptyTrash();
                  vaultActions.toast('Trash emptied.', 'info');
                }}
                className="btn btn-danger !py-1 !text-[11px] cursor-pointer"
              >
                Empty Trash
              </button>
            )}
            <button type="button" onClick={() => vaultActions.setModal(null)} className="btn !py-1 !px-2 text-xs cursor-pointer">✕</button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs font-mono text-slate-500">Trash is empty.</div>
          ) : items.map((it) => (
            <div key={it.trashId} className="p-2.5 rounded-xl bg-void border border-slate-800 flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200 font-mono text-[9px] uppercase">{it.kind}</span>
                  <span className="font-semibold text-white truncate">{it.label}</span>
                </div>
                <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                  Deleted {new Date(it.deletedAt).toLocaleString()}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const ok = trashActions.restore(it.trashId);
                    vaultActions.toast(ok ? `Restored "${it.label}".` : 'Could not restore item.', ok ? 'success' : 'warn');
                  }}
                  className="btn btn-primary !py-1 !text-[10px] cursor-pointer"
                >
                  Restore
                </button>
                <button
                  type="button"
                  onClick={() => trashActions.removeForever(it.trashId)}
                  className="btn !py-1 !px-2 !text-[10px] text-rose-300 cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
