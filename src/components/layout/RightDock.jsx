import React from 'react';
import { useStore } from '../../store/createStore.js';
import { settingsStore, updateSettings } from '../../services/settings.js';
import { HertaDock } from '../herta/HertaDock.jsx';

export function RightDock() {
  const open = useStore(settingsStore, (s) => s.ui.dockOpen);
  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 bg-black/60 z-30 xl:hidden"
        onClick={() => updateSettings({ ui: { dockOpen: false } })}
      />
      <aside data-surface="sidebar" className="fixed xl:static inset-y-0 right-0 z-40 w-screen md:w-96 max-w-full xl:w-96 shrink-0 flex flex-col border-l border-violet-500/20 bg-abyss/95 xl:bg-abyss/75 backdrop-blur-xl h-[100dvh] xl:h-full overflow-hidden pb-[calc(3.75rem+env(safe-area-inset-bottom))] md:pb-[env(safe-area-inset-bottom)] xl:pb-0">
        <HertaDock />
      </aside>
    </>
  );
}
