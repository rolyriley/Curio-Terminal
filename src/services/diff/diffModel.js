/**
 * Concept Diff Matrix data model, boundary-condition extraction, and Herta prompt helpers.
 * Pure module (zero DOM/store imports so it runs directly in Node tests).
 */
import { stripBase64ImagesForStorage } from '../../lib/imageAttach.js';

export function normalizeConceptDiff(raw) {
  const d = raw && typeof raw === 'object' ? raw : {};
  const id = String(d.id || '').trim();
  return {
    id,
    curioAId: String(d.curioAId || '').trim(),
    curioBId: String(d.curioBId || '').trim(),
    titleA: stripBase64ImagesForStorage(String(d.titleA || '').trim()).slice(0, 120),
    titleB: stripBase64ImagesForStorage(String(d.titleB || '').trim()).slice(0, 120),
    notes: stripBase64ImagesForStorage(String(d.notes || '').trim()).slice(0, 1200),
    hertaDistinctions: stripBase64ImagesForStorage(String(d.hertaDistinctions || '').trim()).slice(0, 2000),
    createdAt: Number(d.createdAt) || Date.now(),
    updatedAt: Number(d.updatedAt) || Date.now(),
  };
}

export function toFirestoreConceptDiff(raw) {
  const n = normalizeConceptDiff(raw);
  return {
    curioAId: n.curioAId,
    curioBId: n.curioBId,
    titleA: n.titleA,
    titleB: n.titleB,
    notes: n.notes,
    hertaDistinctions: n.hertaDistinctions,
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
  };
}

export function sortConceptDiffs(list = []) {
  return [...(Array.isArray(list) ? list : [])].sort(
    (a, b) => (Number(b?.updatedAt) || 0) - (Number(a?.updatedAt) || 0),
  );
}

const BOUNDARY_RE = /(valid\s+(?:when|for|only)|only\s+(?:if|when|for|at)|assum(?:e|es|ption|ptions|ing)|boundar(?:y|ies)|condition(?:s)?|limit(?:s|ed)?|approxima(?:te|tion)|neglect(?:s|ing)?|ignore(?:s|d)?|constant\s+|ideal\s+|steady[-\s]state|equilibrium|small[-\s]angle|laminar|incompressible|frictionless|zero[-\s]resistance|\b(?:when|if|unless|provided)\b|[<>≤≥]=?)/i;

export function extractBoundaryConditions(curio) {
  if (!curio || typeof curio !== 'object') return 'No Curio selected.';
  const source = [String(curio.examSpec || ''), String(curio.lore || '')].join('\n');
  const segments = source
    .split(/[\n;]+|(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const hits = [];
  const seen = new Set();
  for (const seg of segments) {
    if (!BOUNDARY_RE.test(seg)) continue;
    const key = seg.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    hits.push(seg);
    if (hits.length >= 4) break;
  }

  if (hits.length > 0) return hits.join('\n• ').replace(/^/, '• ');
  return 'No explicit boundary condition detected — verify domain assumptions (units, sign conventions, validity regime).';
}

export function buildDiffComparison(curioA, curioB) {
  return [
    {
      key: 'lore',
      label: 'First-Principles Lore',
      tone: 'violet',
      a: curioA?.lore || '—',
      b: curioB?.lore || '—',
    },
    {
      key: 'examSpec',
      label: 'Exam Spec',
      tone: 'cyan',
      a: curioA?.examSpec || '—',
      b: curioB?.examSpec || '—',
    },
    {
      key: 'boundary',
      label: 'Boundary Conditions & Assumptions',
      tone: 'amber',
      a: curioA ? extractBoundaryConditions(curioA) : '—',
      b: curioB ? extractBoundaryConditions(curioB) : '—',
    },
    {
      key: 'negativeTrap',
      label: 'Careless Traps (Negative Curio)',
      tone: 'rose',
      a: curioA?.negativeTrap || 'None recorded.',
      b: curioB?.negativeTrap || 'None recorded.',
    },
  ];
}

export function buildHertaDiffPrompt(curioA, curioB) {
  if (!curioA || !curioB) return '';
  return [
    `Compare these two Curios side-by-side and highlight the EXACT mark-scheme distinctions examiners test:`,
    `1) Where students mix them up.`,
    `2) Different boundary conditions / assumptions / validity regimes.`,
    `3) Exact formula, unit, or sign differences (compact markdown table preferred).`,
    '',
    `[CONCEPT A] ${curioA.title}`,
    `Lore: ${curioA.lore || '(none)'}`,
    `Exam Spec: ${curioA.examSpec || '(none)'}`,
    `Negative Curio: ${curioA.negativeTrap || '(none)'}`,
    '',
    `[CONCEPT B] ${curioB.title}`,
    `Lore: ${curioB.lore || '(none)'}`,
    `Exam Spec: ${curioB.examSpec || '(none)'}`,
    `Negative Curio: ${curioB.negativeTrap || '(none)'}`,
  ].join('\n');
}
