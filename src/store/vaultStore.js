import { createStore } from './createStore.js';
import { CloudSync, bootCloudSync } from '../services/cloudSync.js';
import {
  DEFAULT_PROFILE, normalizeBackup, normalizeCurio, normalizeSector, uid, byCreatedDesc,
} from '../lib/schema.js';
import { COLOR_STYLES, getLevelFromXP, getRankName } from '../lib/constants.js';
import { playSFX, setAudioEnabled } from '../lib/audio.js';
import { computeSm2Review, formatIntervalLabel } from '../lib/sm2.js';
import { computeSmoothedSchedule } from '../lib/decayForecast.js';
import { reviewLogActions } from './reviewLogStore.js';
import { trashActions } from './trashStore.js';
import { synapseActions } from './synapseStore.js';

export const vaultStore = createStore({
  sectors: [],
  curios: [],
  queue: [],
  countdowns: [],
  profile: { ...DEFAULT_PROFILE },
  syncStatus: { key: 'syncing', label: 'Connecting...' },
  authUser: null,
  firebaseConfigured: false,
  centerTab: 'graph',
  vaultSearch: '',
  vaultSector: 'All',
  vaultStatus: 'All',
  vaultPinnedOnly: false,
  inspectCurioId: null,
  editingCurioId: null,
  forgeDraft: null,
  repairCurioId: null,
  repairCombo: 0,
  graphLocalRootId: null,
  graphLocalDepth: 1,
  highlightedNodeIds: [],
  highlightQuery: '',
  focusNodeId: null,
  focusTick: 0,
  modal: null,
  scratchpadOpen: false,
  pendingSketchImage: null,
  showcaseMode: false,
  showcaseData: null,
  deckMode: false,
  splitPane: { open: false, module: 'scratchpad' },
  confirmDialog: null,
  toasts: [],
});

let booted = false;
let scratchpadTimer = null;
const set = (p) => vaultStore.setState(p);
const get = () => vaultStore.getState();
const saveProfile = (profile) => CloudSync.saveProfile(profile);

function toast(message, type = 'info', opts = {}) {
  const id = uid('toast');
  const durationMs = Math.max(1500, Number(opts?.durationMs) || 3000);
  const entry = {
    id,
    message,
    type,
    ...(opts?.actionLabel && typeof opts?.onAction === 'function'
      ? { actionLabel: opts.actionLabel, onAction: opts.onAction }
      : {}),
  };
  set((s) => ({ toasts: [...s.toasts.slice(-4), entry] }));
  setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), durationMs);
}

function awardXP(amount, reason) {
  const prev = get().profile;
  const prevLvl = getLevelFromXP(prev.xp || 0);
  const nextProfile = { ...prev, xp: (prev.xp || 0) + amount };
  const newLvl = getLevelFromXP(nextProfile.xp);
  set({ profile: nextProfile });
  saveProfile(nextProfile);
  if (newLvl > prevLvl) {
    playSFX('levelup');
    toast(`LEVEL UP! LV.${newLvl} // ${getRankName(newLvl)} (+${amount} XP)`, 'success');
  } else if (reason) {
    toast(`${reason} (+${amount} XP)`, 'success');
  }
}

export const vaultActions = {
  boot() {
    if (booted) return;
    booted = true;
    bootCloudSync({
      onData: (kind, payload) => {
        if (kind === 'profile') {
          setAudioEnabled(Boolean(payload?.soundEnabled));
          set({ profile: { ...DEFAULT_PROFILE, ...payload } });
        } else {
          set({ [kind]: payload });
        }
      },
      onStatus: (key, label) => {
        const { configured } = CloudSync.getStatus();
        set({ syncStatus: { key, label }, firebaseConfigured: configured });
      },
      onUser: (user) => {
        const { configured } = CloudSync.getStatus();
        set({ authUser: user || null, firebaseConfigured: configured });
      },
    });
  },

  toast,
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  setCenterTab: (tab) => set({ centerTab: tab }),
  setModal: (modal) => set({ modal }),
  openShowcase: (data = null) => set({ showcaseMode: true, showcaseData: data || null }),
  exitShowcase: () => set({ showcaseMode: false, showcaseData: null }),
  openDeck: () => set({ deckMode: true }),
  exitDeck: () => set({ deckMode: false }),
  setSplitPane: (patch) => set((s) => ({ splitPane: { ...(s.splitPane || { open: false, module: 'scratchpad' }), ...patch } })),
  openSplitPane: (moduleId) => set((s) => ({ splitPane: { ...(s.splitPane || {}), open: true, module: moduleId || 'scratchpad' } })),
  setPendingSketchImage: (dataUrl) => set({ pendingSketchImage: dataUrl || null }),
  setScratchpadOpen: (open) => set((s) => ({ scratchpadOpen: typeof open === 'boolean' ? open : !s.scratchpadOpen })),
  setInspectCurioId: (id) => set({ inspectCurioId: id }),
  setVaultFilter: (patch) => set(patch),
  openConfirm: (title, message, onConfirm) => set({ confirmDialog: { title, message, onConfirm } }),
  closeConfirm: () => set({ confirmDialog: null }),
  awardXP,

  toggleSound() {
    const next = { ...get().profile, soundEnabled: !get().profile.soundEnabled };
    setAudioEnabled(next.soundEnabled);
    set({ profile: next });
    if (next.soundEnabled) playSFX('click');
    saveProfile(next);
    toast(`Terminal Audio ${next.soundEnabled ? 'ON' : 'MUTED'}.`, 'info');
  },

  updateScratchpad(text) {
    const next = { ...get().profile, scratchpad: text };
    set({ profile: next });
    clearTimeout(scratchpadTimer);
    scratchpadTimer = setTimeout(() => saveProfile(get().profile), 700);
  },

  addSector(name, icon, color) {
    const cleanName = String(name || '').trim();
    if (!cleanName) return null;
    const exists = get().sectors.find((s) => s.name.toLowerCase() === cleanName.toLowerCase());
    if (exists) {
      toast(`Sector "${cleanName}" already exists.`, 'warn');
      return exists;
    }
    const sector = normalizeSector({
      id: uid('sec'),
      name: cleanName,
      icon: (icon || '◈').trim() || '◈',
      color: COLOR_STYLES[color] ? color : 'sky',
    });
    set((s) => ({ sectors: [...s.sectors, sector] }));
    CloudSync.saveSector(sector);
    playSFX('click');
    return sector;
  },

  deleteSector(id) {
    const sec = get().sectors.find((s) => s.id === id);
    if (!sec) return;
    const affected = [];
    const nextCurios = get().curios.map((c) => {
      if (c.sectorId !== id) return c;
      const updated = { ...c, sectorId: 'none', updatedAt: Date.now() };
      affected.push(updated);
      return updated;
    });
    set((s) => ({
      sectors: s.sectors.filter((x) => x.id !== id),
      curios: nextCurios,
      vaultSector: s.vaultSector === id ? 'All' : s.vaultSector,
    }));
    CloudSync.deleteSector(id);
    affected.forEach((c) => CloudSync.saveCurio(c));
    toast(`Deleted Sector "${sec.name}".`, 'info');
  },

  forgeCurio(input) {
    const linkedIds = [...new Set(Array.isArray(input.linkedIds) ? input.linkedIds.filter(Boolean) : [])];
    const tags = Array.isArray(input.tags)
      ? [...new Set(input.tags.map((t) => String(t).trim().replace(/^#/, '').toLowerCase()).filter(Boolean))]
      : [];
    const curio = normalizeCurio({
      id: uid('curio'),
      title: String(input.title || '').trim(),
      sectorId: input.sectorId || 'none',
      template: input.template || 'study',
      rarity: input.rarity || 'common',
      status: 'corrupted',
      drillable: input.drillable !== false,
      streak: 0,
      pinned: false,
      lore: String(input.lore || '').trim(),
      examSpec: String(input.examSpec || '').trim(),
      negativeTrap: String(input.negativeTrap || '').trim(),
      tags,
      linkedIds,
      modelRef: input.modelRef || null,
      equationConfig: input.equationConfig || null,
      tier: input.tier,
      mandatoryKeywords: input.mandatoryKeywords,
      examinerTraps: input.examinerTraps,
      origin: input.origin === 'herta' ? 'herta' : 'manual',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    const targetsToSync = [];
    const updatedList = get().curios.map((item) => {
      if (!linkedIds.includes(item.id) || item.linkedIds.includes(curio.id)) return item;
      const upd = { ...item, linkedIds: [...item.linkedIds, curio.id], updatedAt: Date.now() };
      targetsToSync.push(upd);
      return upd;
    });
    set({ curios: [curio, ...updatedList].sort(byCreatedDesc), editingCurioId: null, forgeDraft: null });
    CloudSync.saveCurio(curio);
    targetsToSync.forEach((t) => CloudSync.saveCurio(t));
    playSFX('forge');
    awardXP(25, `Forged "${curio.title}"`);
    return curio;
  },

  updateCurio(id, patch) {
    let saved = null;
    const next = get().curios.map((c) => {
      if (c.id !== id) return c;
      saved = normalizeCurio({ ...c, ...patch, id: c.id, updatedAt: Date.now() });
      return saved;
    });
    if (!saved) return null;
    set({ curios: next });
    CloudSync.saveCurio(saved);
    return saved;
  },

  deleteCurio(id) {
    const removed = get().curios.find((c) => c.id === id) || null;
    const updatedOthers = [];
    const next = get().curios
      .filter((c) => c.id !== id)
      .map((c) => {
        if (!c.linkedIds?.includes(id)) return c;
        const u = { ...c, linkedIds: c.linkedIds.filter((lid) => lid !== id), updatedAt: Date.now() };
        updatedOthers.push(u);
        return u;
      });
    set((s) => ({
      curios: next,
      inspectCurioId: s.inspectCurioId === id ? null : s.inspectCurioId,
      repairCurioId: s.repairCurioId === id ? null : s.repairCurioId,
      graphLocalRootId: s.graphLocalRootId === id ? null : s.graphLocalRootId,
    }));
    CloudSync.deleteCurio(id);
    updatedOthers.forEach((c) => CloudSync.saveCurio(c));
    synapseActions.removeForCurio(id);
    if (removed) {
      const entry = trashActions.softDelete('curio', removed, removed.title);
      toast(`Moved "${removed.title}" to Trash.`, 'info', {
        durationMs: 5000,
        actionLabel: 'Undo',
        onAction: () => entry && trashActions.restore(entry.trashId),
      });
    } else {
      toast('Curio removed.', 'info');
    }
  },

  togglePinCurio(id) {
    const c = get().curios.find((x) => x.id === id);
    if (!c) return;
    playSFX('click');
    vaultActions.updateCurio(id, { pinned: !c.pinned });
  },

  toggleCurioStatus(id) {
    const c = get().curios.find((x) => x.id === id);
    if (!c) return;
    const nextStatus = c.status === 'corrupted' ? 'repaired' : 'corrupted';
    vaultActions.updateCurio(id, { status: nextStatus, streak: nextStatus === 'corrupted' ? 0 : c.streak });
    toast(`Curio marked as ${nextStatus.toUpperCase()}.`, 'info');
  },

  setCurioStatus(id, status) {
    const norm = String(status ?? '').trim().toLowerCase();
    if (norm !== 'repaired' && norm !== 'corrupted') return null;
    const c = get().curios.find((x) => x.id === id);
    if (!c) return null;
    const nextStreak = norm === 'repaired' ? (c.streak || 0) + 1 : 0;
    const updated = vaultActions.updateCurio(id, { status: norm, streak: nextStreak });
    playSFX(norm === 'repaired' ? 'repair' : 'miss');
    toast(`Curio "${c.title}" marked ${norm.toUpperCase()}.`, norm === 'repaired' ? 'success' : 'warn');
    return updated;
  },

  ensureCurioLink(idA, idB, { silent = false } = {}) {
    if (!idA || !idB || idA === idB) return false;
    const a = get().curios.find((x) => x.id === idA);
    const b = get().curios.find((x) => x.id === idB);
    if (!a || !b) return false;
    const alreadyA = a.linkedIds.includes(idB);
    const alreadyB = b.linkedIds.includes(idA);
    if (!alreadyA) vaultActions.updateCurio(idA, { linkedIds: [...new Set([...a.linkedIds, idB])] });
    if (!alreadyB) vaultActions.updateCurio(idB, { linkedIds: [...new Set([...b.linkedIds, idA])] });
    if (!silent && (!alreadyA || !alreadyB)) {
      playSFX('forge');
      awardXP(5, `Linked "${a.title}" ↔ "${b.title}"`);
    }
    return true;
  },

  removeCurioLink(idA, idB, { silent = false } = {}) {
    if (!idA || !idB || idA === idB) return false;
    const a = get().curios.find((x) => x.id === idA);
    const b = get().curios.find((x) => x.id === idB);
    if (!a || !b) return false;
    if (a.linkedIds.includes(idB)) vaultActions.updateCurio(idA, { linkedIds: a.linkedIds.filter((x) => x !== idB) });
    if (b.linkedIds.includes(idA)) vaultActions.updateCurio(idB, { linkedIds: b.linkedIds.filter((x) => x !== idA) });
    if (!silent) toast(`Unlinked "${a.title}" and "${b.title}".`, 'info');
    return true;
  },

  toggleCurioWireLink(idA, idB) {
    if (idA === idB) return;
    const a = get().curios.find((x) => x.id === idA);
    const b = get().curios.find((x) => x.id === idB);
    if (!a || !b) return;
    const unlink = a.linkedIds.includes(idB);
    if (unlink) {
      vaultActions.removeCurioLink(idA, idB);
    } else {
      vaultActions.ensureCurioLink(idA, idB);
    }
  },

  attachModelToCurio: (curioId, modelRef) => vaultActions.updateCurio(curioId, { modelRef: modelRef || null }),

  gradeRepair(id, rating, opts = {}) {
    const c = get().curios.find((x) => x.id === id);
    if (!c) return;
    const combo = get().repairCombo;
    const sched = computeSm2Review(c, rating);
    const sec = get().sectors.find((s) => s.id === c.sectorId);
    reviewLogActions.record({
      curioId: c.id,
      rating: sched.rating,
      errorTag: opts?.errorTag || null,
      subject: sec?.name || 'General',
      chapter: c.tags?.[0] || c.title,
    });
    const patch = {
      status: sched.status,
      streak: sched.streak,
      intervalDays: sched.intervalDays,
      easeFactor: sched.easeFactor,
      nextReviewAt: sched.nextReviewAt,
    };
    const nextLabel = formatIntervalLabel(sched.intervalDays);

    if (sched.rating === 'again') {
      set({ repairCombo: 0 });
      vaultActions.updateCurio(id, patch);
      playSFX('miss');
      toast('Again — re-queued for immediate recall.', 'error');
    } else if (sched.rating === 'hard') {
      const nextCombo = combo + 1;
      set({ repairCombo: nextCombo });
      vaultActions.updateCurio(id, patch);
      playSFX('click');
      awardXP(10, `Hard — next review in ${nextLabel}`);
    } else if (sched.rating === 'easy') {
      const nextCombo = combo + 1;
      set({ repairCombo: nextCombo });
      vaultActions.updateCurio(id, patch);
      playSFX('repair');
      awardXP(20 + Math.min(nextCombo * 2, 20), `Easy — "${c.title}" (${nextLabel})`);
    } else {
      const nextCombo = combo + 1;
      set({ repairCombo: nextCombo });
      vaultActions.updateCurio(id, patch);
      playSFX('repair');
      awardXP(15 + Math.min(nextCombo * 2, 20), `Repaired "${c.title}" (${nextLabel})`);
    }
  },

  corruptAllDrillable() {
    const now = Date.now();
    const updated = [];
    const next = get().curios.map((c) => {
      if (c.drillable === false) return c;
      const u = { ...c, status: 'corrupted', streak: 0, intervalDays: 0, nextReviewAt: now, updatedAt: now };
      updated.push(u);
      return u;
    });
    set({ curios: next, repairCombo: 0 });
    updated.forEach((c) => CloudSync.saveCurio(c));
    toast('All drillable Curios reset for pre-exam sweep.', 'warn');
  },

  smoothBacklog(dailyCap) {
    const plan = computeSmoothedSchedule(get().curios, { dailyCap });
    if (plan.movedCount === 0) {
      toast('Review schedule is already within your daily cap.', 'info');
      return plan;
    }
    const updateById = new Map(plan.updates.map((u) => [u.id, u.nextReviewAt]));
    const now = Date.now();
    const changed = [];
    const next = get().curios.map((c) => {
      if (!updateById.has(c.id)) return c;
      // Preserve intervalDays, easeFactor, status, streak — shift ONLY nextReviewAt.
      const updated = { ...c, nextReviewAt: updateById.get(c.id), updatedAt: now };
      changed.push(updated);
      return updated;
    });
    set({ curios: next });
    changed.forEach((c) => CloudSync.saveCurio(c));
    playSFX('click');
    toast(`Smoothed ${plan.movedCount} card${plan.movedCount === 1 ? '' : 's'} (peak ${plan.beforePeak} → ${plan.afterPeak}/day).`, 'success');
    return plan;
  },

  wipeVault() {
    set({
      sectors: [], curios: [], queue: [], countdowns: [],
      profile: { ...DEFAULT_PROFILE },
      vaultSector: 'All', repairCurioId: null, graphLocalRootId: null, inspectCurioId: null,
    });
    setAudioEnabled(false);
    CloudSync.wipeAllData();
    synapseActions.clearAll();
    toast('Vault wiped completely blank.', 'info');
  },

  addQueueItem(text) {
    const clean = String(text || '').trim();
    if (!clean) return;
    const item = { id: uid('q'), text: clean, createdAt: Date.now() };
    set((s) => ({ queue: [item, ...s.queue] }));
    CloudSync.saveQueueItem(item);
    playSFX('click');
    toast('Parked in Curiosity Queue.', 'info');
  },

  removeQueueItem(id) {
    set((s) => ({ queue: s.queue.filter((q) => q.id !== id) }));
    CloudSync.deleteQueueItem(id);
  },

  promoteQueueToForge(id) {
    const q = get().queue.find((x) => x.id === id);
    if (!q) return;
    vaultActions.removeQueueItem(id);
    set({ editingCurioId: null, forgeDraft: { title: q.text, template: 'insight' }, centerTab: 'forge' });
  },

  addCountdown(title, date) {
    const clean = String(title || '').trim();
    if (!clean || !date) return;
    const cd = { id: uid('cd'), title: clean, date };
    set((s) => ({ countdowns: [...s.countdowns, cd] }));
    CloudSync.saveCountdown(cd);
    playSFX('click');
  },

  deleteCountdown(id) {
    set((s) => ({ countdowns: s.countdowns.filter((cd) => cd.id !== id) }));
    CloudSync.deleteCountdown(id);
  },

  restoreFromBackup(parsed) {
    const norm = normalizeBackup(parsed);
    const nextProfile = norm.profile || get().profile;
    const nextState = {
      sectors: norm.sectors, curios: norm.curios, queue: norm.queue,
      countdowns: norm.countdowns, profile: nextProfile,
    };
    set({
      ...nextState,
      vaultSector: 'All', vaultStatus: 'All', vaultSearch: '', vaultPinnedOnly: false,
      repairCurioId: null, graphLocalRootId: null, inspectCurioId: null, editingCurioId: null,
    });
    setAudioEnabled(Boolean(nextProfile.soundEnabled));
    CloudSync.replaceAllData(nextState);
    if (Array.isArray(norm.synapses)) {
      synapseActions.replaceAllSynapses(norm.synapses);
    }
    if (Array.isArray(norm.pathways)) {
      synapseActions.replaceAllPathways(norm.pathways);
    }
    playSFX('forge');
    const synNote = Array.isArray(norm.synapses) && norm.synapses.length > 0 ? `, ${norm.synapses.length} Synapses` : '';
    const pwNote = Array.isArray(norm.pathways) && norm.pathways.length > 0 ? `, ${norm.pathways.length} Pathways` : '';
    toast(`Restored ${norm.curios.length} Curios, ${norm.sectors.length} Sectors${synNote}${pwNote} (${norm.format}).`, 'success');
    return {
      format: norm.format,
      curiosCount: norm.curios.length,
      sectorsCount: norm.sectors.length,
      synapsesCount: norm.synapses?.length || 0,
      pathwaysCount: norm.pathways?.length || 0,
    };
  },

  applyPackImport({ nextSectors = [], nextCurios = [], changedCurios = [], addedSectors = [] } = {}) {
    set({
      sectors: nextSectors,
      curios: nextCurios,
    });
    addedSectors.forEach((s) => CloudSync.saveSector(s));
    changedCurios.forEach((c) => CloudSync.saveCurio(c));
    playSFX('forge');
  },

  async signOutLocalReset() {
    await CloudSync.signOutUser();
    set({
      sectors: [], curios: [], queue: [], countdowns: [],
      profile: { ...DEFAULT_PROFILE },
      vaultSector: 'All', repairCurioId: null, graphLocalRootId: null, inspectCurioId: null,
    });
    setAudioEnabled(false);
    toast('Signed out of this device.', 'info');
  },

  highlightGraphNodes(query) {
    const q = String(query || '').trim().toLowerCase();
    const { curios, sectors } = get();
    const matchedIds = [];
    const matchedTitles = [];
    curios.forEach((c) => {
      const hay = [
        c.title, c.lore, c.examSpec, c.negativeTrap, c.status,
        ...(c.tags || []),
        ...(c.mandatoryKeywords || []),
        ...(c.examinerTraps || []),
        c.modelRef?.name || '',
      ].join(' ').toLowerCase();
      if (!q || hay.includes(q)) {
        matchedIds.push(c.id);
        matchedTitles.push(c.title);
      }
      if (c.modelRef && q && c.modelRef.name.toLowerCase().includes(q)) matchedIds.push(`model:${c.modelRef.id}`);
    });
    sectors.forEach((sec) => {
      if (q && sec.name.toLowerCase().includes(q)) {
        matchedIds.push(`sector:${sec.id}`);
        matchedTitles.push(sec.name);
      }
    });
    const unique = [...new Set(matchedIds)];
    set({
      centerTab: 'graph',
      highlightedNodeIds: unique,
      highlightQuery: String(query || '').trim(),
      focusNodeId: unique[0] || null,
      focusTick: Date.now(),
    });
    return { matchedIds: unique, matchedTitles: [...new Set(matchedTitles)] };
  },

  clearGraphHighlight: () => set({ highlightedNodeIds: [], highlightQuery: '', focusNodeId: null }),
  openLocalGraph: (curioId) => set({ inspectCurioId: null, graphLocalRootId: curioId, graphLocalDepth: 1, centerTab: 'graph' }),
  cycleLocalGraphDepth: () => set((s) => ({ graphLocalDepth: s.graphLocalDepth === 1 ? 2 : 1 })),
  exitLocalGraph: () => set({ graphLocalRootId: null }),
  jumpToRepair: (curioId) => set({ inspectCurioId: null, repairCurioId: curioId, centerTab: 'repair' }),
  editCurio: (curioId) => set({ inspectCurioId: null, editingCurioId: curioId, forgeDraft: null, centerTab: 'forge' }),
  forgeFromGhostTitle: (title) => set({ inspectCurioId: null, editingCurioId: null, forgeDraft: { title }, centerTab: 'forge' }),
  cancelForgeEdit: () => set({ editingCurioId: null, forgeDraft: null }),
  setRepairCurioId: (id) => set({ repairCurioId: id }),

  scratchpadToQueue() {
    const text = (get().profile.scratchpad || '').trim();
    if (!text) return toast('Scratchpad is empty.', 'info');
    vaultActions.addQueueItem(text.slice(0, 220));
  },

  scratchpadToForge() {
    const text = (get().profile.scratchpad || '').trim();
    const lines = text.split('\n').filter(Boolean);
    set({
      scratchpadOpen: false,
      editingCurioId: null,
      forgeDraft: text ? { title: (lines[0] || '').slice(0, 70), lore: text } : null,
      centerTab: 'forge',
    });
  },
};

trashActions.registerRestoreHandler('curio', (raw) => {
  const curio = normalizeCurio({ ...raw, updatedAt: Date.now() });
  if (!curio?.id) return;
  set((s) => ({ curios: [curio, ...s.curios.filter((c) => c.id !== curio.id)].sort(byCreatedDesc) }));
  CloudSync.saveCurio(curio);
});
