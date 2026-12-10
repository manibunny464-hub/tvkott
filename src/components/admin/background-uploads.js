"use client";

import { useEffect, useSyncExternalStore } from "react";
import { restoreUploadActivity, updateUploadActivity } from "./upload-activity";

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

export function useUploadField(scope, field, initialValue, persist = false, replacer) {
  const store = uploadScope(scope);
  const snapshot = useUploadStore(store);
  const key = `tvk-admin-upload-draft:${scope}:${field}`;
  useEffect(() => {
    if (!persist || Object.hasOwn(store.getSnapshot(), field)) return;
    try {
      const saved = sessionStorage.getItem(key);
      if (saved !== null) store.set((current) => ({ ...current, [field]: JSON.parse(saved) }));
    } catch { /* The draft remains available in memory. */ }
  }, [store, field, key, persist]);
  return [
    Object.hasOwn(snapshot, field) ? snapshot[field] : initialValue,
    (next) => store.set((current) => {
      const value = typeof next === "function" ? next(Object.hasOwn(current, field) ? current[field] : initialValue) : next;
      if (persist) {
        try { sessionStorage.setItem(key, JSON.stringify(value, replacer)); }
        catch { /* The draft remains available in memory. */ }
      }
      return { ...current, [field]: value };
    }),
  ];
}

export const activeUploads = createUploadStore(0);
export const uploadActivity = createUploadStore([]);
const controls = new Map();
let restored = false;
const historyKey = "tvk-admin-upload-activity";

export function restoreUploads() {
  if (restored || typeof window === "undefined") return;
  restored = true;
  try { uploadActivity.set(restoreUploadActivity(JSON.parse(sessionStorage.getItem(historyKey)))); }
  catch { /* Transfers still work when session storage is unavailable. */ }
}

function saveActivity() {
  try { sessionStorage.setItem(historyKey, JSON.stringify(uploadActivity.getSnapshot())); }
  catch { /* Transfers still work when session storage is unavailable. */ }
}

export function setUploadActivity(id, fields, actions) {
  restoreUploads();
  const previous = uploadActivity.getSnapshot().find((row) => row.id === id);
  if (actions) controls.set(id, actions);
  if (fields.status === "completed" || fields.status === "cancelled") controls.delete(id);
  if (previous && Object.entries(fields).every(([key, value]) => previous[key] === value)) return;
  uploadActivity.set((rows) => updateUploadActivity(rows, id, fields));
  const retained = new Set(uploadActivity.getSnapshot().map((row) => row.id));
  for (const key of controls.keys()) if (!retained.has(key)) controls.delete(key);
  if (!previous || (fields.status && fields.status !== previous.status)) saveActivity();
}

export function uploadActions(id) {
  return controls.get(id) || {};
}

export function findResumableUpload(href, name) {
  restoreUploads();
  return uploadActivity.getSnapshot().find((row) =>
    ["paused", "interrupted"].includes(row.status) && row.href === href && row.name === name)?.id;
}

export function retargetUploads(scope, transform) {
  const rows = uploadActivity.getSnapshot();
  uploadActivity.set(rows.map((row) => row.scope === scope ? { ...row, href: transform(row.href) } : row));
  saveActivity();
}

export function dismissUpload(id) {
  uploadActivity.set((rows) => rows.filter((row) => row.id !== id));
  controls.delete(id);
  saveActivity();
}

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
