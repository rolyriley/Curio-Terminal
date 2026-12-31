import React, { useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { detectBackupFormat } from '../../lib/schema.js';

export function PasteJsonModal() {
  const open = useStore(vaultStore, (s) => s.modal === 'paste');
  const [raw, setRaw] = useState('');
  const [error, setError] = useState('');

  if (!open) return null;

  const close = () => { setRaw(''); setError(''); vaultActions.setModal(null); };

  const apply = () => {
    setError('');
    try {
      const parsed = JSON.parse(raw.trim());
      const info = detectBackupFormat(parsed);
      const cCount = Array.isArray(info.root.curios) ? info.root.curios.length : 0;
      const sCount = Array.isArray(info.root.sectors) ? info.root.sectors.length : 0;
      close();
      vaultActions.openConfirm(
        'Restore Pasted JSON?',
        `Detected ${info.format} format (${cCount} Curios, ${sCount} Sectors). This replaces current local and cloud vault data.`,
        () => vaultActions.restoreFromBackup(parsed),
      );
    } catch (err) {
      setError(err.message || 'Could not parse JSON text.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" onClick={close}>
      <div className="glass-strong hud-corners rounded-2xl w-full max-w-lg p-5 space-y-3 animate-in" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
          <div>
            <span className="hud-label">Legacy v2 / Raw / v3</span>
            <h2 className="text-lg font-extrabold text-white">Paste Backup JSON</h2>
          </div>
          <button type="button" onClick={close} className="btn !px-2.5 !py-1 cursor-pointer">✕</button>
        </div>
        <textarea
          rows={9}
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          placeholder='{"version": 2, "data": { "sectors": [...], "curios": [...] }}'
          className="input-hud font-mono text-xs"
        />
        {error && <p className="text-xs font-mono text-rose-300">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={close} className="btn cursor-pointer">Cancel</button>
          <button type="button" disabled={!raw.trim()} onClick={apply} className="btn btn-primary cursor-pointer">Validate &amp; Restore</button>
        </div>
      </div>
    </div>
  );
}
