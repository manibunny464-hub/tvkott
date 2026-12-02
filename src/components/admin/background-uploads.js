"use client";

import { useSyncExternalStore } from "react";

export function createUploadStore(initialValue) {
  let value = initialValue;
  const listeners = new Set();
  return {
    getSnapshot: () => value,
    getServerSnapshot: () => initialValue,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next) {
      const updated = typeof next === "function" ? next(value) : next;
      if (Object.is(updated, value)) return;
      value = updated;
      for (const listener of listeners) listener();
    },
  };
}

export function useUploadStore(store) {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
}

const scopedStores = new Map();
const emptyScope = createUploadStore({});

export function uploadScope(key) {
  if (typeof window === "undefined") return emptyScope;
  if (!scopedStores.has(key)) scopedStores.set(key, createUploadStore({}));
  return scopedStores.get(key);
}

export function useUploadField(scope, field, initialValue) {
  const store = uploadScope(scope);
  const snapshot = useUploadStore(store);
  return [
    Object.hasOwn(snapshot, field) ? snapshot[field] : initialValue,
    (next) => store.set((current) => ({
      ...current,
      [field]: typeof next === "function" ? next(Object.hasOwn(current, field) ? current[field] : initialValue) : next,
    })),
  ];
}

export const activeUploads = createUploadStore(0);

function warnBeforeLeaving(event) {
  event.preventDefault();
  event.returnValue = "";
}

export async function trackBackgroundUpload(work, scope) {
  if (!activeUploads.getSnapshot()) window.addEventListener("beforeunload", warnBeforeLeaving);
  activeUploads.set((count) => count + 1);
  const store = scope === undefined ? null : uploadScope(scope);
  store?.set((previous) => ({ ...previous, active: (previous.active || 0) + 1 }));
  try {
    return await work();
  } finally {
    store?.set((previous) => ({ ...previous, active: previous.active - 1 }));
    activeUploads.set((count) => count - 1);
    if (!activeUploads.getSnapshot()) window.removeEventListener("beforeunload", warnBeforeLeaving);
  }
}
