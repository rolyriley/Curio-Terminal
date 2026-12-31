import React from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';

export function ConfirmModal() {
  const dialog = useStore(vaultStore, (s) => s.confirmDialog);
  if (!dialog) return null;

  const confirm = () => {
    const fn = dialog.onConfirm;
    vaultActions.closeConfirm();
    if (typeof fn === 'function') fn();
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => vaultActions.closeConfirm()}
    >
      <div
        className="glass-strong hud-corners rounded-2xl w-full max-w-sm p-5 space-y-4 animate-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-1.5">
          <span className="hud-label !text-amber-300">Confirm Action</span>
          <h3 className="text-base font-extrabold text-white">{dialog.title}</h3>
          <p className="text-xs text-slate-300 leading-relaxed">{dialog.message}</p>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => vaultActions.closeConfirm()} className="btn cursor-pointer">Cancel</button>
          <button type="button" onClick={confirm} className="btn btn-danger font-bold cursor-pointer">Confirm</button>
        </div>
      </div>
    </div>
  );
}
