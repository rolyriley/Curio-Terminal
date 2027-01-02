import React, { useEffect } from 'react';
import { useStore } from './store/createStore.js';
import { vaultStore, vaultActions } from './store/vaultStore.js';
import { sandboxStore } from './store/sandboxStore.js';
import { TopBar } from './components/layout/TopBar.jsx';
import { LeftSidebar } from './components/layout/LeftSidebar.jsx';
import { CenterStage } from './components/layout/CenterStage.jsx';
import { RightDock } from './components/layout/RightDock.jsx';
import { InspectModal } from './components/vault/InspectModal.jsx';
import { AccountModal } from './components/modals/AccountModal.jsx';
import { SettingsModal } from './components/modals/SettingsModal.jsx';
import { ConfirmModal } from './components/modals/ConfirmModal.jsx';
import { PasteJsonModal } from './components/modals/PasteJsonModal.jsx';
import { TimerModal } from './components/modals/TimerModal.jsx';
import { ScratchpadDrawer } from './components/modals/ScratchpadDrawer.jsx';
import { ToastStack } from './components/common/ToastStack.jsx';
import { GlobalPasteRouter } from './components/common/GlobalPasteRouter.jsx';
import { SafetyGateModal } from './components/modals/SafetyGateModal.jsx';
import { CommandPaletteModal } from './components/modals/CommandPaletteModal.jsx';
import { MemoryManagerModal } from './components/modals/MemoryManagerModal.jsx';
import { ScratchInboxModal } from './components/modals/ScratchInboxModal.jsx';
import { PanicSheetModal } from './components/modals/PanicSheetModal.jsx';
import { ConceptDiffModal } from './components/modals/ConceptDiffModal.jsx';
import { PackExportModal } from './components/modals/PackExportModal.jsx';
import { PackImportModal } from './components/modals/PackImportModal.jsx';
import { PartsBinModal } from './components/modals/PartsBinModal.jsx';
import { ShowcaseExportModal } from './components/modals/ShowcaseExportModal.jsx';
import { FormulaDrawerModal } from './components/modals/FormulaDrawerModal.jsx';
import { CalculatorModal } from './components/modals/CalculatorModal.jsx';
import { CodeScratchpadModal } from './components/workshop/CodeScratchpadModal.jsx';
import { AmbientMixerPopover } from './components/modals/AmbientMixerPopover.jsx';
import { TrashModal } from './components/modals/TrashModal.jsx';
import { ShortcutModal } from './components/modals/ShortcutModal.jsx';
import { ShowcaseViewer } from './components/showcase/ShowcaseViewer.jsx';
import { CurioDeckView } from './components/deck/CurioDeckView.jsx';
import { MobileBottomNav } from './components/layout/MobileBottomNav.jsx';
import { ExamPaceStrip } from './components/layout/ExamPaceStrip.jsx';
import { settingsStore } from './services/settings.js';
import { testGeminiConnection, listAvailableModels } from './services/herta/client.js';
import { testOpenAiConnection, testAnthropicConnection } from './services/llmAdapter.js';
import { validateMqttUrl } from './services/mqttClient.js';
import { labActions } from './store/labStore.js';
import { mqttStore, mqttActions } from './store/mqttStore.js';
import { memoryActions } from './store/memoryStore.js';
import { inboxActions } from './store/inboxStore.js';
import { diffActions } from './store/diffStore.js';
import { inventoryActions } from './store/inventoryStore.js';
import { focusActions } from './store/focusStore.js';
import { slashMacroActions } from './store/slashMacroStore.js';
import { objectivesActions } from './store/objectivesStore.js';
import { formulaActions } from './store/formulaStore.js';
import { pastPaperActions } from './store/pastPaperStore.js';
import { dfmActions } from './store/dfmStore.js';
import { spoolActions } from './store/spoolStore.js';
import { kanbanActions } from './store/kanbanStore.js';
import { synapseActions } from './store/synapseStore.js';
import { graphPrefsActions } from './store/graphPrefsStore.js';
import { shortcutActions } from './store/shortcutStore.js';
import { onTimerComplete } from './store/timerStore.js';
import { fadeOutAmbient } from './lib/ambientAudio.js';
import { eventMatchesCombo } from './lib/shortcuts.js';
import { hertaActions } from './store/hertaStore.js';
import { updateSettings } from './services/settings.js';

export default function App() {
  const sandboxActive = useStore(sandboxStore, (s) => s.active);
  const showcaseMode = useStore(vaultStore, (s) => s.showcaseMode);
  const deckMode = useStore(vaultStore, (s) => s.deckMode);
  const workspacePreset = useStore(settingsStore, (s) => s.workspacePreset || 'workbench');
  const theme = useStore(settingsStore, (s) => s.theme || 'default');

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('theme-amber', 'theme-daylight');
    root.dataset.theme = theme;
    if (theme === 'amber') root.classList.add('theme-amber');
    else if (theme === 'daylight') root.classList.add('theme-daylight');
  }, [theme]);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('showcase') === '1') {
        vaultActions.openShowcase();
      }
      if (params.get('deck') === '1') {
        vaultActions.openDeck();
      }
      if (params.get('share_target') === '1') {
        const shared = [params.get('title'), params.get('text'), params.get('url')].filter(Boolean).join('\n');
        if (shared) {
          inboxActions.addItem({ text: shared, source: 'share_target' });
          vaultActions.toast('Shared note saved to Scratch Inbox.', 'success');
        }
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch { /* ignore URL parse error */ }
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      updateSettings({ ui: { sidebarOpen: false, dockOpen: false } });
    }
    vaultActions.boot();
    memoryActions.boot();
    inboxActions.boot();
    diffActions.boot();
    inventoryActions.boot();
    focusActions.boot();
    slashMacroActions.boot();
    objectivesActions.boot();
    formulaActions.boot();
    pastPaperActions.boot();
    dfmActions.boot();
    spoolActions.boot();
    kanbanActions.boot();
    synapseActions.boot();
    graphPrefsActions.boot();
    hertaActions.boot();
    labActions.refreshSavedModels();
    mqttActions.maybeAutoConnect();
    const unsubTimer = onTimerComplete(() => fadeOutAmbient(2.2));
    return () => unsubTimer();
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (eventMatchesCombo(e, shortcutActions.getCombo('commandPalette') || 'Ctrl+K')) {
        e.preventDefault();
        const cur = vaultStore.getState().modal;
        vaultActions.setModal(cur === 'command-palette' ? null : 'command-palette');
        return;
      }
      if (eventMatchesCombo(e, shortcutActions.getCombo('scratchInbox') || 'Alt+N')) {
        e.preventDefault();
        const cur = vaultStore.getState().modal;
        vaultActions.setModal(cur === 'scratch-inbox' ? null : 'scratch-inbox');
        return;
      }
      if (eventMatchesCombo(e, shortcutActions.getCombo('formulas') || 'Alt+F')) {
        e.preventDefault();
        const cur = vaultStore.getState().modal;
        vaultActions.setModal(cur === 'formulas' ? null : 'formulas');
        return;
      }
      if (eventMatchesCombo(e, shortcutActions.getCombo('calculator') || 'Alt+C')) {
        e.preventDefault();
        const cur = vaultStore.getState().modal;
        vaultActions.setModal(cur === 'calculator' ? null : 'calculator');
        return;
      }
      if (eventMatchesCombo(e, shortcutActions.getCombo('ptt') || 'Alt+Space')) {
        const el = document.activeElement;
        const tag = el?.tagName;
        const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el?.isContentEditable);
        if (!inInput) {
          e.preventDefault();
          updateSettings({ ui: { dockOpen: true } });
          setTimeout(() => window.dispatchEvent(new CustomEvent('curio:ptt-toggle')), 20);
          return;
        }
      }
      if (e.key === 'Escape') {
        if (e.shiftKey) {
          e.preventDefault();
          mqttActions.triggerEmergencyHalt('Shift+Esc global kill switch');
          return;
        }
        if (mqttStore.getState().pendingGraceMacro) {
          mqttActions.cancelPendingGraceMacro();
          return;
        }
        if (mqttStore.getState().pendingPublish) {
          mqttActions.abortPendingPublish();
          return;
        }
        const el = document.activeElement;
        const tag = el?.tagName;
        const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el?.isContentEditable);
        const vs = vaultStore.getState();
        const anyOverlayOpen = Boolean(vs.modal || vs.inspectCurioId || vs.scratchpadOpen || vs.confirmDialog);
        if (mqttStore.getState().armed && !anyOverlayOpen && !inInput) {
          e.preventDefault();
          mqttActions.triggerEmergencyHalt('Esc armed kill switch');
          return;
        }
        vaultActions.setInspectCurioId(null);
        vaultActions.closeConfirm();
        vaultActions.setModal(null);
        vaultActions.setScratchpadOpen(false);
        return;
      }
      const el = document.activeElement;
      const tag = el?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el?.isContentEditable);
      if (!inInput && eventMatchesCombo(e, shortcutActions.getCombo('shortcutHelp') || '?')) {
        e.preventDefault();
        const cur = vaultStore.getState().modal;
        vaultActions.setModal(cur === 'shortcuts' ? null : 'shortcuts');
        return;
      }
      if (e.key === '/' && !inInput && vaultStore.getState().centerTab === 'vault') {
        e.preventDefault();
        document.getElementById('vault-search')?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (showcaseMode) {
    return (
      <>
        <ShowcaseViewer />
        <ToastStack />
      </>
    );
  }

  if (deckMode) {
    return (
      <>
        <CurioDeckView />
        <ToastStack />
      </>
    );
  }

  return (
    <>
      <div data-surface="app" className={`no-print h-screen h-[100dvh] w-screen overflow-hidden flex flex-col bg-void text-slate-200 ${
        sandboxActive ? 'border-2 border-dashed border-amber-400/65' : ''
      } ${workspacePreset === 'commute' ? 'commute-mode' : ''}`}>
        <TopBar />
        <div className="flex-1 min-h-0 flex overflow-hidden relative">
          <LeftSidebar />
          <CenterStage />
          <RightDock />
        </div>
        <MobileBottomNav />

        <InspectModal onOpenModel={labActions.openModelForCurio} />
        <AccountModal />
        <SettingsModal
          onTestGemini={testGeminiConnection}
          onTestOpenAi={testOpenAiConnection}
          onTestAnthropic={testAnthropicConnection}
          onListModels={listAvailableModels}
          mqttUrlValidator={validateMqttUrl}
        />
        <ConfirmModal />
        <PasteJsonModal />
        <TimerModal />
        <ScratchpadDrawer />
        <SafetyGateModal />
        <CommandPaletteModal />
        <MemoryManagerModal />
        <ScratchInboxModal />
        <ConceptDiffModal />
        <PackExportModal />
        <PackImportModal />
        <PartsBinModal />
        <ShowcaseExportModal />
        <FormulaDrawerModal />
        <CalculatorModal />
        <CodeScratchpadModal />
        <AmbientMixerPopover />
        <TrashModal />
        <ShortcutModal />
        <ExamPaceStrip />
        <GlobalPasteRouter />
        <ToastStack />
      </div>
      <PanicSheetModal />
    </>
  );
}
