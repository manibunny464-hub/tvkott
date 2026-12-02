const managedKey = /^episodes\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,500}$/;

export function episodeVideoStorage(settings = {}, env = process.env) {
  const bucket = settings.bucket || env.S3_BUCKET_NAME;
  if (!bucket) return null;
  const region = settings.region || env.AWS_REGION;
  const bases = [
    region && `https://${bucket}.s3.${region}.amazonaws.com`,
    `https://${bucket}.s3.amazonaws.com`,
    settings.cdnUrl, env.CDN_URL, env.CLOUDFRONT_URL,
  ].filter(Boolean).map((base) => base.trim().replace(/\/+$/, ''));
  return { bucket, bases: [...new Set(bases)] };
}

export function managedEpisodeKey(value, storage) {
  if (typeof value !== 'string' || !storage) return null;
  if (managedKey.test(value)) return value;
  const url = value.split(/[?#]/, 1)[0];
  for (const base of storage.bases) {
    if (!url.startsWith(`${base}/`)) continue;
    const key = url.slice(base.length + 1);
    if (managedKey.test(key)) return key;
  }
  return null;
}

export function episodeVideoKeys(episode, storage) {
  const values = (episode?.languages || []).flatMap(({ videoFiles = [] }) =>
    videoFiles.flatMap(({ videoKey, videoUrl }) => [videoKey, videoUrl]));
  return new Set(values.map((value) => managedEpisodeKey(value, storage)).filter(Boolean));
}
