import { useSyncExternalStore, useRef } from 'react';

/**
 * Minimal external store (no deps). Lets plain modules — e.g. Herta's tool
 * executors or the MQTT client — read and mutate state outside React.
 */
export function createStore(initial) {
  let state = initial;
  const listeners = new Set();
  const getState = () => state;
  const setState = (patch) => {
    const next = typeof patch === 'function' ? patch(state) : patch;
    if (next === state) return;
    state = { ...state, ...next };
    listeners.forEach((l) => l());
  };
  const subscribe = (l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  };
  return { getState, setState, subscribe };
}

function isPlainObject(v) {
  if (typeof v !== 'object' || v === null) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/** Shallow equality for plain objects and arrays; other objects compare by reference. */
export const shallowEqual = (a, b) => {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => Object.is(item, b[i]));
  }
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && Object.is(a[k], b[k]));
};

/** Subscribe to a slice of a store. Selector results are shallow-compared. */
export function useStore(store, selector = (s) => s) {
  const cache = useRef({ state: undefined, value: undefined });
  const getSnapshot = () => {
    const s = store.getState();
    if (cache.current.state === s) return cache.current.value;
    const v = selector(s);
    if (cache.current.state !== undefined && shallowEqual(cache.current.value, v)) {
      cache.current.state = s;
      return cache.current.value;
    }
    cache.current = { state: s, value: v };
    return v;
  };
  return useSyncExternalStore(store.subscribe, getSnapshot, getSnapshot);
}
