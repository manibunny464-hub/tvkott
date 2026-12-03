const artistPhotoName = /^(?:\d{13}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})-[a-z0-9._-]{1,200}$/i;
const imageTypes = new Set([
  'image/avif', 'image/bmp', 'image/gif', 'image/jpeg', 'image/png',
  'image/webp', 'image/x-icon', 'image/vnd.microsoft.icon',
]);

export function isArtistPhotoType(type) {
  return imageTypes.has(type);
}

export function isArtistPhotoName(name) {
  return typeof name === 'string' && artistPhotoName.test(name);
}

export function artistPhotoUrl(origin, name) {
  return new URL(`/api/artists/photos/${encodeURIComponent(name)}`, origin).href;
}

export function resolveArtistPhoto(photo, origin, bucket, region) {
  if (!photo || !bucket || !region) return photo;
  try {
    const url = new URL(photo);
    const s3Host = `${bucket}.s3.${region}.amazonaws.com`;
    if (url.protocol !== 'https:' || url.host !== s3Host || !url.pathname.startsWith('/artists/')) return photo;
    const name = decodeURIComponent(url.pathname.slice('/artists/'.length));
    return isArtistPhotoName(name) ? artistPhotoUrl(origin, name) : photo;
  } catch {
    return photo;
  }
}
