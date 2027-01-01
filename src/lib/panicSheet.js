import { isCurioDue } from './sm2.js';

export function filterPanicSheetCurios(curios = [], { filterMode = 'corrupted', sectorId = 'All', now = Date.now() } = {}) {
  const list = Array.isArray(curios) ? curios : [];
  let filtered = [];

  if (filterMode === 'corrupted') {
    filtered = list.filter((c) => c && c.drillable !== false && c.status !== 'repaired');
  } else if (filterMode === 'due') {
    filtered = list.filter((c) => c && c.drillable !== false && isCurioDue(c, now));
  } else if (filterMode === 'subject') {
    filtered = list.filter((c) => c && (sectorId === 'All' || c.sectorId === sectorId));
  } else {
    filtered = [...list];
  }

  return filtered.sort((a, b) => {
    const aCor = a.status !== 'repaired' ? 0 : 1;
    const bCor = b.status !== 'repaired' ? 0 : 1;
    if (aCor !== bCor) return aCor - bCor;
    return String(a.title || '').localeCompare(String(b.title || ''));
  });
}
