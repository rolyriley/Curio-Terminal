/**
 * Parts Bin & Salvage Inventory data model and query helper.
 * Pure module (zero DOM/store imports so it runs directly in Node tests).
 */
import { stripBase64ImagesForStorage } from '../../lib/imageAttach.js';

export const INVENTORY_CATEGORIES = [
  'bearings',
  'fasteners',
  'encoders',
  'motors',
  'electronics',
  'optics',
  'filament',
  'salvaged',
];

export function normalizeInventoryItem(raw) {
  const it = raw && typeof raw === 'object' ? raw : {};
  const catRaw = String(it.category || 'electronics').trim().toLowerCase();
  const category = INVENTORY_CATEGORIES.includes(catRaw) ? catRaw : 'salvaged';
  const qty = Math.max(0, Math.floor(Number(it.qty) || 0));
  const unitCostMYR = Math.max(0, Math.round((Number(it.unitCostMYR) || 0) * 100) / 100);
  return {
    id: String(it.id || '').trim(),
    name: stripBase64ImagesForStorage(String(it.name || '').trim()).slice(0, 120),
    category,
    qty,
    measuredDims: stripBase64ImagesForStorage(String(it.measuredDims || '').trim()).slice(0, 80),
    notes: stripBase64ImagesForStorage(String(it.notes || '').trim()).slice(0, 400),
    unitCostMYR,
    updatedAt: Number(it.updatedAt) || Date.now(),
  };
}

export function toFirestoreInventoryItem(raw) {
  const n = normalizeInventoryItem(raw);
  return {
    name: n.name,
    category: n.category,
    qty: n.qty,
    measuredDims: n.measuredDims,
    notes: n.notes,
    unitCostMYR: n.unitCostMYR,
    updatedAt: n.updatedAt,
  };
}

export function sortInventoryItems(list = []) {
  return [...(Array.isArray(list) ? list : [])].sort(
    (a, b) => String(a?.name || '').localeCompare(String(b?.name || '')),
  );
}

export function queryInventory(items = [], { query = '', category = '' } = {}) {
  const q = String(query || '').trim().toLowerCase();
  const cat = String(category || '').trim().toLowerCase();
  const validCat = cat && cat !== 'all' ? cat : '';
  const all = Array.isArray(items) ? items : [];

  const matched = all.filter((it) => {
    if (!it) return false;
    if (validCat && String(it.category || '').toLowerCase() !== validCat) return false;
    if (!q) return true;
    const hay = [it.name, it.category, it.measuredDims, it.notes].join(' ').toLowerCase();
    return hay.includes(q);
  });

  return {
    ok: true,
    total: all.length,
    matchedCount: matched.length,
    items: matched.slice(0, 30).map((it) => ({
      id: it.id,
      name: it.name,
      category: it.category,
      qty: it.qty,
      measuredDims: it.measuredDims,
      unitCostMYR: it.unitCostMYR,
      notes: it.notes,
    })),
  };
}
