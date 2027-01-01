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
import { SafetyGateModal } from './components/modals/SafetyGateModal.jsx';
import { CommandPaletteModal } from './components/modals/CommandPaletteModal.jsx';
import { MemoryManagerModal } from './components/modals/MemoryManagerModal.jsx';
import { ScratchInboxModal } from './components/modals/ScratchInboxModal.jsx';
import { PanicSheetModal } from './components/modals/PanicSheetModal.jsx';
import { ConceptDiffModal } from './components/modals/ConceptDiffModal.jsx';
import { PackExportModal } from './components/modals/PackExportModal.jsx';
import { PackImportModal } from './components/modals/PackImportModal.jsx';
import { PartsBinModal } from './components/modals/PartsBinModal.jsx';
import { ExamPaceStrip } from './components/layout/ExamPaceStrip.jsx';
import { testGeminiConnection, listAvailableModels } from './services/herta/client.js';
import { testOpenAiConnection, testAnthropicConnection } from './services/llmAdapter.js';
import { validateMqttUrl } from './services/mqttClient.js';
import { labActions } from './store/labStore.js';
import { mqttStore, mqttActions } from './store/mqttStore.js';
import { memoryActions } from './store/memoryStore.js';
import { inboxActions } from './store/inboxStore.js';
import { diffActions } from './store/diffStore.js';
import { inventoryActions } from './store/inventoryStore.js';
import { hertaActions } from './store/hertaStore.js';

export default function App() {
  const sandboxActive = useStore(sandboxStore, (s) => s.active);

  useEffect(() => {
    vaultActions.boot();
    memoryActions.boot();
    inboxActions.boot();
    diffActions.boot();
    inventoryActions.boot();
    hertaActions.boot();
    labActions.refreshSavedModels();
    mqttActions.maybeAutoConnect();
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
        e.preventDefault();
        const cur = vaultStore.getState().modal;
        vaultActions.setModal(cur === 'command-palette' ? null : 'command-palette');
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && String(e.key || '').toLowerCase() === 'n') {
        e.preventDefault();
        const cur = vaultStore.getState().modal;
        vaultActions.setModal(cur === 'scratch-inbox' ? null : 'scratch-inbox');
        return;
      }
      if (e.key === 'Escape') {
        if (e.shiftKey) {
          e.preventDefault();
          mqttActions.triggerEmergencyHalt('Shift+Esc global kill switch');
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
      const tag = document.activeElement?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (e.key === '/' && !inInput && vaultStore.getState().centerTab === 'vault') {
        e.preventDefault();
        document.getElementById('vault-search')?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <>
      <div className={`no-print h-screen h-[100dvh] w-screen overflow-hidden flex flex-col bg-void text-slate-200 ${
        sandboxActive ? 'border-2 border-dashed border-amber-400/65' : ''
      }`}>
        <TopBar />
        <div className="flex-1 min-h-0 flex overflow-hidden relative">
          <LeftSidebar />
          <CenterStage />
          <RightDock />
        </div>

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
        <ExamPaceStrip />
        <ToastStack />
      </div>
      <PanicSheetModal />
    </>
  );
}
