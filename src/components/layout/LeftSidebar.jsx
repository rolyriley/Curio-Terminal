import React, { useRef, useState } from 'react';
import { useStore } from '../../store/createStore.js';
import { vaultStore, vaultActions } from '../../store/vaultStore.js';
import { mqttStore, mqttActions } from '../../store/mqttStore.js';
import { sandboxStore, sandboxActions } from '../../store/sandboxStore.js';
import { settingsStore, updateSettings, toggleLocalLabMode } from '../../services/settings.js';
import { COLOR_KEYS, COLOR_STYLES, getSectorStyle } from '../../lib/constants.js';
import { buildBackup, detectBackupFormat } from '../../lib/schema.js';

export function LeftSidebar() {
  const open = useStore(settingsStore, (s) => s.ui.sidebarOpen);
  const localLabEnabled = useStore(settingsStore, (s) => Boolean(s.localLab?.enabled));
  const mqttHalted = useStore(mqttStore, (s) => s.halted);
  const mqttStatus = useStore(mqttStore, (s) => s.status);
  const sandboxActive = useStore(sandboxStore, (s) => s.active);
  const sectors = useStore(vaultStore, (s) => s.sectors);
  const curios = useStore(vaultStore, (s) => s.curios);
  const vaultSector = useStore(vaultStore, (s) => s.vaultSector);
  const syncStatus = useStore(vaultStore, (s) => s.syncStatus);
  const authUser = useStore(vaultStore, (s) => s.authUser);

  const [adding, setAdding] = useState(false);
  const [secName, setSecName] = useState('');
  const [secIcon, setSecIcon] = useState('◈');
  const [secColor, setSecColor] = useState('purple');
  const [indexQuery, setIndexQuery] = useState('');
  const fileRef = useRef(null);

  const visibleCurios = curios
    .filter((c) => vaultSector === 'All' || c.sectorId === vaultSector)
    .filter((c) => {
      if (!indexQuery.trim()) return true;
      const q = indexQuery.trim().toLowerCase();
      return c.title.toLowerCase().includes(q) || (c.tags || []).some((t) => t.includes(q));
    })
    .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.createdAt || 0) - (a.createdAt || 0));

  const handleCreateSector = (e) => {
    e.preventDefault();
    if (!secName.trim()) return;
    vaultActions.addSector(secName, secIcon, secColor);
    setSecName('');
    setAdding(false);
  };

  const handleDeleteSector = (sec) => {
    const attached = curios.filter((c) => c.sectorId === sec.id).length;
    const msg = attached > 0
      ? `Delete Sector "${sec.name}"? Its ${attached} Curio${attached === 1 ? '' : 's'} remain as Unassigned.`
      : `Delete empty Sector "${sec.name}"?`;
    vaultActions.openConfirm('Delete Sector', msg, () => vaultActions.deleteSector(sec.id));
  };

  const handleExport = () => {
    const s = vaultStore.getState();
    const json = JSON.stringify(buildBackup(s), null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `curio-terminal-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    vaultActions.toast('Vault JSON exported (v3, legacy-compatible).', 'success');
  };

  const handleImportFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const info = detectBackupFormat(parsed);
        const count = Array.isArray(info.root.curios) ? info.root.curios.length : 0;
        const secCount = Array.isArray(info.root.sectors) ? info.root.sectors.length : 0;
        vaultActions.openConfirm(
          'Import Backup JSON?',
          `Detected ${info.format} format (${count} Curios, ${secCount} Sectors). Importing replaces current local and synced cloud data.`,
          () => vaultActions.restoreFromBackup(parsed),
        );
      } catch (err) {
        vaultActions.toast(err.message || 'Invalid JSON backup file.', 'error');
      }
      e.target.value = '';
    };
    reader.readAsText(file);
  };

  const closeIfMobile = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      updateSettings({ ui: { sidebarOpen: false } });
    }
  };

  const handleToggleLocalLab = () => {
    const nextEnabled = !localLabEnabled;
    if (mqttStatus === 'connected' || mqttStatus === 'connecting') {
      mqttActions.disconnect();
    }
    const nextSettings = toggleLocalLabMode(nextEnabled);
    vaultActions.toast(
      nextEnabled
        ? `Local Lab Mode ON → ${nextSettings.localLab.llmModel} & ${nextSettings.localLab.mqttUrl}`
        : 'Local Lab Mode OFF — restored cloud MQTT & LLM endpoints.',
      nextEnabled ? 'success' : 'info',
    );
  };

  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 bg-black/60 z-30 lg:hidden"
        onClick={() => updateSettings({ ui: { sidebarOpen: false } })}
      />
      <aside data-surface="sidebar" className="fixed lg:static inset-y-0 left-0 z-40 w-[82vw] max-w-72 lg:w-68 xl:w-72 shrink-0 flex flex-col border-r border-violet-500/20 bg-abyss/95 lg:bg-abyss/70 backdrop-blur-xl h-[100dvh] lg:h-full pt-[env(safe-area-inset-top)] lg:pt-0 pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0 overflow-hidden">
        {/* Sync & Auth Card */}
        <div className="p-3 border-b border-slate-800/80 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="hud-label">Cloud Link</span>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-mono text-slate-400">{syncStatus.label}</span>
              <button
                type="button"
                onClick={() => updateSettings({ ui: { sidebarOpen: false } })}
                aria-label="Close sidebar"
                className="btn !px-1.5 !py-0.5 !text-[10px] lg:hidden cursor-pointer"
              >
                ✕
              </button>
            </div>
          </div>
          <div data-sidebar-card="true" className="p-2.5 rounded-xl bg-void/70 border border-slate-800/90 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-200 truncate">
                {authUser?.email || (authUser ? 'Guest Session' : 'Local / Offline')}
              </div>
              <div className="text-[10px] font-mono text-slate-500 truncate">
                {authUser ? `uid:${authUser.uid.slice(0, 10)}…` : 'Not signed in'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => vaultActions.setModal('account')}
              className="btn !px-2 !py-1 !text-[10px] shrink-0 cursor-pointer"
            >
              Account
            </button>
          </div>
        </div>

        {/* Mobile-Only Quick Controls */}
        <div className="md:hidden p-3 border-b border-slate-800/80 space-y-2">
          <span className="hud-label">Quick Controls</span>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => mqttActions.triggerEmergencyHalt('Mobile Sidebar HALT')}
              className={`btn !px-2 !py-1.5 !text-[10px] font-extrabold cursor-pointer ${
                mqttHalted
                  ? '!bg-rose-700 !border-rose-300 !text-white animate-pulse'
                  : '!bg-rose-600/85 !border-rose-400/70 !text-white'
              }`}
            >
              {mqttHalted ? 'HALTED' : '■ HALT'}
            </button>
            {mqttHalted ? (
              <button
                type="button"
                onClick={() => mqttActions.resetHaltLatch()}
                className="btn btn-gold !px-2 !py-1.5 !text-[10px] cursor-pointer"
              >
                ↺ Reset HALT
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  vaultActions.setModal('settings');
                  closeIfMobile();
                }}
                className="btn !px-2 !py-1.5 !text-[10px] cursor-pointer"
              >
                ⚙ Settings
              </button>
            )}
            <button
              type="button"
              onClick={handleToggleLocalLab}
              className={`btn !px-2 !py-1.5 !text-[10px] cursor-pointer ${
                localLabEnabled ? '!border-emerald-400/70 !bg-emerald-500/20 !text-emerald-200' : ''
              }`}
            >
              {localLabEnabled ? '● Local Lab' : '○ Local Lab'}
            </button>
            <button
              type="button"
              onClick={() => sandboxActions.toggleSandbox()}
              className={`btn !px-2 !py-1.5 !text-[10px] cursor-pointer ${
                sandboxActive ? '!border-amber-400/75 !bg-amber-500/20 !text-amber-200' : ''
              }`}
            >
              {sandboxActive ? '◉ Sandbox' : '◌ Sandbox'}
            </button>
            <button
              type="button"
              onClick={() => {
                vaultActions.setModal('parts-bin');
                closeIfMobile();
              }}
              className="btn !px-2 !py-1.5 !text-[10px] cursor-pointer"
            >
              🔩 Parts Bin
            </button>
            {mqttHalted && (
              <button
                type="button"
                onClick={() => {
                  vaultActions.setModal('settings');
                  closeIfMobile();
                }}
                className="btn !px-2 !py-1.5 !text-[10px] cursor-pointer"
              >
                ⚙ Settings
              </button>
            )}
          </div>
        </div>

        {/* Vaults / Sectors */}
        <div className="p-3 border-b border-slate-800/80 space-y-2 max-h-60 overflow-y-auto">
          <div className="flex items-center justify-between">
            <span className="hud-label">Subject Vaults</span>
            <button
              type="button"
              onClick={() => setAdding((v) => !v)}
              title="Add Custom Vault / Sector"
              className="w-6 h-6 rounded-md bg-violet-500/15 hover:bg-violet-500/30 border border-violet-500/40 text-violet-200 text-xs font-mono cursor-pointer"
            >
              {adding ? '×' : '+'}
            </button>
          </div>

          {adding && (
            <form onSubmit={handleCreateSector} className="p-2 rounded-xl bg-void/90 border border-violet-500/35 space-y-2 animate-in">
              <div className="flex gap-1.5">
                <input
                  value={secIcon}
                  onChange={(e) => setSecIcon(e.target.value)}
                  className="input-hud !w-11 !px-2 !py-1 text-center"
                  maxLength={2}
                />
                <input
                  value={secName}
                  onChange={(e) => setSecName(e.target.value)}
                  placeholder="Vault name..."
                  className="input-hud !py-1 !text-xs flex-1"
                  autoFocus
                />
              </div>
              <div className="flex items-center justify-between gap-1">
                <div className="flex gap-1 flex-wrap">
                  {COLOR_KEYS.map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setSecColor(k)}
                      className={`w-4 h-4 rounded-full border cursor-pointer ${secColor === k ? 'border-white scale-110' : 'border-transparent opacity-70'}`}
                      style={{ backgroundColor: COLOR_STYLES[k].dot }}
                      title={k}
                    />
                  ))}
                </div>
                <button type="submit" className="btn btn-primary !py-1 !px-2 !text-[10px] cursor-pointer">Add</button>
              </div>
            </form>
          )}

          <div className="space-y-1">
            <button
              type="button"
              data-active-vault={vaultSector === 'All' ? 'true' : undefined}
              onClick={() => { vaultActions.setVaultFilter({ vaultSector: 'All' }); closeIfMobile(); }}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-mono border transition-colors cursor-pointer ${
                vaultSector === 'All' ? 'chip-active' : 'border-transparent text-slate-300 hover:bg-white/5'
              }`}
            >
              <span>◈ All Vaults</span>
              <span data-vault-count="true" className="text-[10px] opacity-70">{curios.length}</span>
            </button>
            {sectors.map((sec) => {
              const st = getSectorStyle(sec.color);
              const count = curios.filter((c) => c.sectorId === sec.id).length;
              const active = vaultSector === sec.id;
              return (
                <div key={sec.id} className="group flex items-center gap-1">
                  <button
                    type="button"
                    data-vault-row={sec.color}
                    data-active-vault-sector={active ? 'true' : undefined}
                    onClick={() => { vaultActions.setVaultFilter({ vaultSector: sec.id }); closeIfMobile(); }}
                    className={`flex-1 min-w-0 flex items-center justify-between px-2 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer ${
                      active ? st.badge : 'border-transparent text-slate-300 hover:bg-white/5'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: st.dot }} />
                      <span className="shrink-0">{sec.icon}</span>
                      <span className="truncate">{sec.name}</span>
                    </span>
                    <span data-vault-count="true" className="text-[10px] font-mono opacity-70 ml-1">{count}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteSector(sec)}
                    title={`Delete ${sec.name}`}
                    className="opacity-0 group-hover:opacity-100 p-1 rounded text-[11px] text-slate-500 hover:text-rose-400 transition-opacity cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Curio Index */}
        <div className="flex-1 min-h-0 flex flex-col p-3 gap-2">
          <div className="flex items-center justify-between">
            <span className="hud-label">Curio Index ({visibleCurios.length})</span>
            <button
              type="button"
              data-forge-mini="true"
              onClick={() => { vaultActions.cancelForgeEdit(); vaultActions.setCenterTab('forge'); closeIfMobile(); }}
              className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-cyan-500/15 text-cyan-300 border border-cyan-500/35 hover:bg-cyan-500/25 cursor-pointer"
            >
              + Forge
            </button>
          </div>
          <input
            value={indexQuery}
            onChange={(e) => setIndexQuery(e.target.value)}
            placeholder="Filter index..."
            className="input-hud !py-1 !text-xs !rounded-lg"
          />
          <div className="flex-1 min-h-0 overflow-y-auto space-y-1 pr-0.5">
            {visibleCurios.length === 0 ? (
              <p className="text-[11px] font-mono text-slate-500 py-3 text-center">No Curios in view.</p>
            ) : (
              visibleCurios.map((c) => {
                const dot = c.drillable === false ? 'bg-violet-400' : c.status === 'repaired' ? 'bg-emerald-400' : 'bg-rose-400';
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => { vaultActions.setInspectCurioId(c.id); closeIfMobile(); }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left hover:bg-white/5 border border-transparent hover:border-violet-500/25 transition-colors cursor-pointer"
                  >
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dot}`} />
                    <span className="text-xs text-slate-200 truncate flex-1">{c.title}</span>
                    {c.pinned && <span className="text-[10px] text-amber-400">★</span>}
                    {c.modelRef && (
                      <span className="text-[9px] font-mono px-1 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">3D</span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Footer Data Portability */}
        <div className="p-2.5 border-t border-slate-800/80 grid grid-cols-2 gap-1.5">
          <button type="button" onClick={handleExport} className="btn !py-1.5 !text-[10px] cursor-pointer">
            Export JSON
          </button>
          <button type="button" onClick={() => fileRef.current?.click()} className="btn !py-1.5 !text-[10px] cursor-pointer">
            Import JSON
          </button>
          <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" onChange={handleImportFile} />
        </div>
      </aside>
    </>
  );
}
