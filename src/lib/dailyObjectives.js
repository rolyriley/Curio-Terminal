/**
 * Daily "3 Objectives" Mission Strip pure model.
 * Auto-resets every local morning (`YYYY-MM-DD`).
 */
import { toLocalDateKey } from './focusStats.js';

export const DAILY_OBJECTIVES_STORAGE_KEY = 'curio.dailyObjectives.v1';

export function getLocalDateKey(now = Date.now()) {
  return toLocalDateKey(now);
}

export function createBlankObjectives(dateKey = getLocalDateKey()) {
  return {
    dateKey,
    items: [
      { id: 'obj_1', text: '', done: false },
      { id: 'obj_2', text: '', done: false },
      { id: 'obj_3', text: '', done: false },
    ],
    updatedAt: Date.now(),
  };
}

export function resolveDailyObjectives(saved, todayKey = getLocalDateKey()) {
  if (!saved || typeof saved !== 'object' || saved.dateKey !== todayKey || !Array.isArray(saved.items)) {
    return createBlankObjectives(todayKey);
  }
  const items = [0, 1, 2].map((i) => {
    const raw = saved.items[i] || {};
    return {
      id: `obj_${i + 1}`,
      text: String(raw.text || '').slice(0, 140),
      done: Boolean(raw.done),
    };
  });
  return {
    dateKey: todayKey,
    items,
    updatedAt: Number(saved.updatedAt) || Date.now(),
  };
}
