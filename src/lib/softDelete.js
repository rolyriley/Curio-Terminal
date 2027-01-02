/**
 * Pure soft-delete / Trash Bin collection helpers.
 */

export const MAX_TRASH_ITEMS = 100;

export function createTrashEntry(kind, item, label = '') {
  if (!item || typeof item !== 'object') return null;
  return {
    trashId: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    kind: String(kind || 'curio'),
    label: String(label || item.title || item.name || item.id || 'Deleted item').slice(0, 100),
    deletedAt: Date.now(),
    payload: JSON.parse(JSON.stringify(item)),
  };
}

export function pushTrashEntry(list = [], entry) {
  if (!entry) return Array.isArray(list) ? [...list] : [];
  return [entry, ...(Array.isArray(list) ? list : [])].slice(0, MAX_TRASH_ITEMS);
}

export function popTrashEntry(list = [], trashId) {
  const arr = Array.isArray(list) ? list : [];
  const entry = arr.find((x) => x.trashId === trashId) || null;
  const remaining = entry ? arr.filter((x) => x.trashId !== trashId) : [...arr];
  return { entry, remaining };
}
