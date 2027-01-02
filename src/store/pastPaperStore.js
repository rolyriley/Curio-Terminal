import { createStore } from './createStore.js';
import { createCollectionStorage } from '../services/collectionStorage.js';
import { uid } from '../lib/schema.js';
import {
  DEFAULT_GRADE_BOUNDARIES,
  normalizeBoundaryRows,
  normalizePastPaper,
  toFirestorePastPaper,
  normalizeSyllabusItem,
  toFirestoreSyllabusItem,
} from '../lib/pastPaperModel.js';

const BOUNDARY_KEY = 'curio.gradeBoundaries.v1';

function loadBoundaries() {
  try {
    const raw = window.localStorage.getItem(BOUNDARY_KEY);
    if (!raw) return { ...DEFAULT_GRADE_BOUNDARIES };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_GRADE_BOUNDARIES };
    const out = { default: normalizeBoundaryRows(parsed.default) };
    for (const [k, v] of Object.entries(parsed)) {
      if (k === 'default') continue;
      out[k] = normalizeBoundaryRows(v);
    }
    return out;
  } catch {
    return { ...DEFAULT_GRADE_BOUNDARIES };
  }
}

function saveBoundaries(table) {
  try {
    window.localStorage.setItem(BOUNDARY_KEY, JSON.stringify(table));
  } catch { /* ignore */ }
}

const paperStorage = createCollectionStorage({
  storageKey: 'curio.pastPapers.v1',
  collectionName: 'pastPapers',
  normalize: normalizePastPaper,
  toFirestore: toFirestorePastPaper,
  sort: (a, b) => (b.loggedAt || 0) - (a.loggedAt || 0),
});

const syllabusStorage = createCollectionStorage({
  storageKey: 'curio.syllabus.v1',
  collectionName: 'syllabus',
  normalize: normalizeSyllabusItem,
  toFirestore: toFirestoreSyllabusItem,
  sort: (a, b) => (a.subject || '').localeCompare(b.subject || '') || (a.chapter || '').localeCompare(b.chapter || ''),
});

export const pastPaperStore = createStore({
  papers: paperStorage.loadLocal(),
  syllabus: syllabusStorage.loadLocal(),
  boundaries: typeof window !== 'undefined' ? loadBoundaries() : { ...DEFAULT_GRADE_BOUNDARIES },
  mode: 'local',
});

let booted = false;

export const pastPaperActions = {
  boot() {
    if (booted) return;
    booted = true;
    pastPaperStore.setState({
      papers: paperStorage.loadLocal(),
      syllabus: syllabusStorage.loadLocal(),
      boundaries: loadBoundaries(),
    });
    paperStorage.subscribeCloud({
      onModeChange: (mode) => pastPaperStore.setState({ mode }),
      onItems: (papers) => pastPaperStore.setState({ papers }),
    });
    syllabusStorage.subscribeCloud({
      onItems: (syllabus) => pastPaperStore.setState({ syllabus }),
    });
  },

  addPaper(input) {
    const clean = normalizePastPaper({ ...input, id: input.id || uid('pp'), loggedAt: input.loggedAt || Date.now() });
    if (!clean) return null;
    paperStorage.saveItem(clean);
    pastPaperStore.setState((s) => ({ papers: [clean, ...s.papers.filter((x) => x.id !== clean.id)].sort((a, b) => b.loggedAt - a.loggedAt) }));
    return clean;
  },

  deletePaper(id) {
    paperStorage.deleteItem(id);
    pastPaperStore.setState((s) => ({ papers: s.papers.filter((x) => x.id !== id) }));
  },

  addSyllabusItem({ subject, chapter, keyword = '' }) {
    const clean = normalizeSyllabusItem({
      id: uid('syl'),
      subject,
      chapter,
      keyword: keyword || chapter,
      done: false,
      updatedAt: Date.now(),
    });
    if (!clean) return null;
    syllabusStorage.saveItem(clean);
    pastPaperStore.setState((s) => ({
      syllabus: [...s.syllabus.filter((x) => x.id !== clean.id), clean]
        .sort((a, b) => a.subject.localeCompare(b.subject) || a.chapter.localeCompare(b.chapter)),
    }));
    return clean;
  },

  toggleSyllabusDone(id) {
    const target = pastPaperStore.getState().syllabus.find((x) => x.id === id);
    if (!target) return;
    const updated = normalizeSyllabusItem({ ...target, done: !target.done, updatedAt: Date.now() });
    syllabusStorage.saveItem(updated);
    pastPaperStore.setState((s) => ({ syllabus: s.syllabus.map((x) => (x.id === id ? updated : x)) }));
  },

  deleteSyllabusItem(id) {
    syllabusStorage.deleteItem(id);
    pastPaperStore.setState((s) => ({ syllabus: s.syllabus.filter((x) => x.id !== id) }));
  },

  setSubjectBoundaries(subjectKey, rows) {
    const key = String(subjectKey || 'default').trim() || 'default';
    const next = { ...pastPaperStore.getState().boundaries, [key]: normalizeBoundaryRows(rows) };
    saveBoundaries(next);
    pastPaperStore.setState({ boundaries: next });
  },

  replacePapers(items = []) {
    const clean = paperStorage.replaceAll(items);
    pastPaperStore.setState({ papers: clean });
    return clean;
  },

  replaceSyllabus(items = []) {
    const clean = syllabusStorage.replaceAll(items);
    pastPaperStore.setState({ syllabus: clean });
    return clean;
  },

  replaceBoundaries(table) {
    if (!table || typeof table !== 'object') return;
    const next = { default: normalizeBoundaryRows(table.default) };
    for (const [k, v] of Object.entries(table)) {
      if (k !== 'default') next[k] = normalizeBoundaryRows(v);
    }
    saveBoundaries(next);
    pastPaperStore.setState({ boundaries: next });
  },
};
