/**
 * Zero-Trace "Sandbox" Store — strictly ephemeral RAM-only session state.
 * NEVER imports localStorage or CloudSync. Exiting wipes all temporary data cleanly.
 */
import { createStore } from './createStore.js';
import { vaultActions } from './vaultStore.js';
import { createWelcomeMessage } from '../services/herta/chatModel.js';
import { uid } from '../lib/schema.js';

function createSandboxWelcome() {
  return {
    ...createWelcomeMessage(),
    id: uid('sbx_welcome'),
    text: '**[ZERO-TRACE SANDBOX ACTIVE]** — Messages, scratchpad notes, and temporary graph nodes stay strictly in memory. Nothing is saved to Firestore or `<USER_MEMORY>`. Exit Sandbox to wipe cleanly, or promote specific items to your Vault.',
  };
}

export const sandboxStore = createStore({
  active: false,
  messages: [],
  scratchpad: '',
  tempCurios: [],
  synthesisChallenge: null,
});

export const sandboxActions = {
  enterSandbox() {
    if (sandboxStore.getState().active) return;
    sandboxStore.setState({
      active: true,
      messages: [createSandboxWelcome()],
      scratchpad: '',
      tempCurios: [],
      synthesisChallenge: null,
    });
    vaultActions.toast('Zero-Trace Sandbox ON — memory-only, zero cloud/memory writes.', 'warn');
  },

  exitSandbox({ force = false } = {}) {
    const s = sandboxStore.getState();
    if (!s.active) return;
    const hasTemp = s.tempCurios.length > 0 || s.scratchpad.trim().length > 0 || s.messages.some((m) => !m.synthetic);
    if (!force && hasTemp) {
      vaultActions.openConfirm(
        'Exit Zero-Trace Sandbox?',
        'Closing Sandbox immediately wipes temporary chat messages, scratchpad text, and unpromoted graph nodes from memory.',
        () => sandboxActions.exitSandbox({ force: true }),
      );
      return;
    }
    sandboxStore.setState({
      active: false,
      messages: [],
      scratchpad: '',
      tempCurios: [],
      synthesisChallenge: null,
    });
    vaultActions.toast('Sandbox wiped cleanly.', 'info');
  },

  toggleSandbox() {
    if (sandboxStore.getState().active) sandboxActions.exitSandbox();
    else sandboxActions.enterSandbox();
  },

  setMessages(updater) {
    sandboxStore.setState((s) => ({
      messages: typeof updater === 'function' ? updater(s.messages) : updater,
    }));
  },

  setScratchpad(text) {
    sandboxStore.setState({ scratchpad: String(text ?? '') });
  },

  addTempCurio(input = {}) {
    const id = uid('tmp');
    const temp = {
      id,
      title: String(input.title || 'Temp Sandbox Node').trim() || 'Temp Sandbox Node',
      sectorId: input.sectorId || 'none',
      template: input.template || 'insight',
      rarity: 'rare',
      status: 'corrupted',
      drillable: true,
      streak: 0,
      pinned: false,
      lore: String(input.lore || '').trim() || 'Ephemeral sandbox thought.',
      examSpec: String(input.examSpec || '').trim() || 'Draft spec — promote to Vault to persist.',
      negativeTrap: String(input.negativeTrap || '').trim(),
      tags: Array.isArray(input.tags) ? input.tags : ['sandbox'],
      linkedIds: Array.isArray(input.linkedIds) ? input.linkedIds : [],
      createdAt: Date.now(),
      isEphemeral: true,
    };
    sandboxStore.setState((s) => ({ tempCurios: [temp, ...s.tempCurios] }));
    return temp;
  },

  removeTempCurio(tempId) {
    sandboxStore.setState((s) => ({ tempCurios: s.tempCurios.filter((c) => c.id !== tempId) }));
  },

  promoteTempCurio(tempId) {
    const temp = sandboxStore.getState().tempCurios.find((c) => c.id === tempId);
    if (!temp) return null;
    const forged = vaultActions.forgeCurio({
      title: temp.title,
      sectorId: temp.sectorId,
      template: temp.template || 'study',
      rarity: temp.rarity || 'rare',
      lore: temp.lore,
      examSpec: temp.examSpec,
      negativeTrap: temp.negativeTrap,
      tags: (temp.tags || []).filter((t) => t !== 'sandbox'),
      linkedIds: temp.linkedIds || [],
      drillable: true,
      origin: 'herta',
    });
    sandboxActions.removeTempCurio(tempId);
    return forged;
  },

  setSynthesisChallenge(challenge) {
    sandboxStore.setState({ synthesisChallenge: challenge || null });
  },

  clearSynthesisChallenge() {
    sandboxStore.setState({ synthesisChallenge: null });
  },

  promoteSynthesisChallenge() {
    const ch = sandboxStore.getState().synthesisChallenge;
    if (!ch || !ch.responseText) return null;
    const forged = vaultActions.forgeCurio({
      title: ch.title || `Synthesis: ${(ch.sourceTitles || []).join(' × ').slice(0, 60)}`,
      sectorId: 'none',
      template: 'study',
      rarity: 'mythic',
      lore: ch.responseText,
      examSpec: `Multi-node synthesis chaining: ${(ch.sourceTitles || []).join(' → ')}`,
      negativeTrap: 'Verify every boundary condition when chaining multiple laws across topics.',
      tags: ['synthesis', 'boss-fight'],
      linkedIds: Array.isArray(ch.sourceCurioIds) ? ch.sourceCurioIds : [],
      drillable: true,
      origin: 'herta',
    });
    sandboxActions.clearSynthesisChallenge();
    return forged;
  },
};
