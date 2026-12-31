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
        className="fixed inset-0 bg-black/65 z-30 xl:hidden"
        onClick={() => updateSettings({ ui: { dockOpen: false } })}
      />
      <aside className="fixed xl:static inset-y-0 right-0 z-40 w-88 xl:w-96 shrink-0 flex flex-col herta-dock-shell backdrop-blur-xl h-full overflow-hidden">
        <HertaDock />
      </aside>
    </>
  );
}
