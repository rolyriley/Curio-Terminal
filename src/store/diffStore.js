import { createStore } from './createStore.js';
import { diffStorage } from '../services/diff/diffStorage.js';
import { normalizeConceptDiff, sortConceptDiffs } from '../services/diff/diffModel.js';
import { vaultStore, vaultActions } from './vaultStore.js';
import { uid } from '../lib/schema.js';

export const diffStore = createStore({
  savedDiffs: [],
  slotAId: null,
  slotBId: null,
  syncMode: 'local',
});

let booted = false;

export const diffActions = {
  boot() {
    if (booted) return;
    booted = true;
    const localItems = diffStorage.loadLocal();
    diffStore.setState({ savedDiffs: localItems, syncMode: 'local' });

    diffStorage.subscribeCloud({
      onModeChange: (mode) => diffStore.setState({ syncMode: mode }),
      onItems: (cloudItems) => diffStore.setState({ savedDiffs: cloudItems }),
    });
  },

  pinForDiff(curioId) {
    if (!curioId) return;
    const curio = vaultStore.getState().curios.find((c) => c.id === curioId);
    const label = curio ? `"${curio.title}"` : 'Curio';
    const { slotAId, slotBId } = diffStore.getState();

    if (!slotAId || (slotAId && slotBId)) {
      diffStore.setState({ slotAId: curioId, slotBId: null });
      vaultActions.toast(`Pinned ${label} as Concept A — pick one more to compare.`, 'info');
      return;
    }

    if (slotAId === curioId) {
      vaultActions.setModal('concept-diff');
      return;
    }

    diffStore.setState({ slotBId: curioId });
    vaultActions.setModal('concept-diff');
  },

  setSlots(aId, bId) {
    diffStore.setState({
      slotAId: aId || null,
      slotBId: bId || null,
    });
  },

  swapSlots() {
    diffStore.setState((s) => ({ slotAId: s.slotBId, slotBId: s.slotAId }));
  },

  clearSlots() {
    diffStore.setState({ slotAId: null, slotBId: null });
  },

  saveCurrentDiff(notes = '', hertaDistinctions = '') {
    const { slotAId, slotBId, savedDiffs } = diffStore.getState();
    if (!slotAId || !slotBId || slotAId === slotBId) {
      vaultActions.toast('Select two distinct Curios to save a diff pair.', 'warn');
      return null;
    }
    const curios = vaultStore.getState().curios;
    const curioA = curios.find((c) => c.id === slotAId);
    const curioB = curios.find((c) => c.id === slotBId);
    const existing = savedDiffs.find(
      (d) => (d.curioAId === slotAId && d.curioBId === slotBId)
        || (d.curioAId === slotBId && d.curioBId === slotAId),
    );
    const now = Date.now();
    const record = normalizeConceptDiff({
      id: existing?.id || uid('diff'),
      curioAId: slotAId,
      curioBId: slotBId,
      titleA: curioA?.title || existing?.titleA || 'Concept A',
      titleB: curioB?.title || existing?.titleB || 'Concept B',
      notes: String(notes ?? existing?.notes ?? ''),
      hertaDistinctions: String(hertaDistinctions || existing?.hertaDistinctions || ''),
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    });

    diffStore.setState((s) => ({
      savedDiffs: sortConceptDiffs([record, ...s.savedDiffs.filter((x) => x.id !== record.id)]),
    }));
    diffStorage.saveDiff(record);
    vaultActions.toast(`Saved diff: ${record.titleA} ⇄ ${record.titleB}`, 'success');
    return record;
  },

  loadSavedDiff(diff) {
    if (!diff) return;
    diffStore.setState({ slotAId: diff.curioAId || null, slotBId: diff.curioBId || null });
    vaultActions.setModal('concept-diff');
  },

  deleteSavedDiff(id) {
    if (!id) return;
    diffStore.setState((s) => ({ savedDiffs: s.savedDiffs.filter((x) => x.id !== id) }));
    diffStorage.deleteDiff(id);
    vaultActions.toast('Removed saved diff pair.', 'info');
  },
};
