export function createPreviewCache() {
  const entries = new Map();
  return (key, load, maxAge) => {
    const cached = entries.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.request;
    const request = Promise.resolve().then(load).catch((error) => {
      if (entries.get(key)?.request === request) entries.delete(key);
      throw error;
    });
    entries.delete(key);
    entries.set(key, { request, expiresAt: Date.now() + maxAge });
    if (entries.size > 32) entries.delete(entries.keys().next().value);
    return request;
  };
}
