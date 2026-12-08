const managedKey = /^episodes\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,500}$/;
const managedMedia = /^(?:episodes|movies|raw|raw-videos|trailers|posters|banners|subtitles|episode-thumbnails|artists|cast|transcoded)\/[a-zA-Z0-9][a-zA-Z0-9._-]*(?:\/[a-zA-Z0-9][a-zA-Z0-9._-]*)*$/;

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
  return storageKey(value, storage, managedKey);
}

export function managedMediaKey(value, storage) {
  return storageKey(value, storage, managedMedia);
}

function storageKey(value, storage, pattern) {
  if (typeof value !== 'string' || !storage) return null;
  if (pattern.test(value)) return value;
  const url = value.split(/[?#]/, 1)[0];
  for (const base of storage.bases) {
    if (!url.startsWith(`${base}/`)) continue;
    const key = url.slice(base.length + 1);
    if (pattern.test(key)) return key;
  }
  return null;
}

export const recordMediaPaths = [
  'poster', 'posterUrl', 'bannerUrl', 'thumbnailUrl', 'imageUrl', 'photo', 'trailerUrl', 'trailerPosterUrl',
  'videoKey', 'rawVideoKey', 'videoKey_HD', 'videoKey_SD', 'videoUrl', 'hlsMasterUrl', 'hlsMasterKey', 'hlsManifestUrl',
  'videoSource.key', 'videoSource.url', 'videoSource.s3Key', 'renditions.s3Key', 'renditions.s3Url',
  'localizations.posterUrl', 'localizations.bannerUrl', 'localizations.thumbnailUrl', 'localizations.trailerUrl',
  'publishedMovie.posterUrl', 'publishedMovie.bannerUrl', 'publishedMovie.thumbnailUrl', 'publishedMovie.trailerUrl',
  'publishedMovie.files.key', 'cast.photo', 'cast.imageUrl', 'cast.actors.photo', 'cast.directors.photo', 'cast.writers.photo',
  'cast.additional.people.photo', 'cast.legacy.imageUrl',
  'languages.thumbnailUrl', 'languages.subtitleFile', 'languages.audioFile', 'languages.videoUrl', 'languages.videoKey',
  'languages.videoFiles.videoKey', 'languages.videoFiles.videoUrl',
  ...['2160p', '1080p', '720p', '480p', '360p'].flatMap((quality) =>
    [`videoUrls.${quality}`, `qualities.${quality}.s3Key`, `qualities.${quality}.s3Url`]),
];

function valuesAt(value, path) {
  if (Array.isArray(value)) return value.flatMap((item) => valuesAt(item, path));
  if (!path.length) return [value];
  return value == null ? [] : valuesAt(value[path[0]], path.slice(1));
}

export function recordMediaKeys(records, storage, includeRelative = true) {
  return new Set(records.flatMap((record) => recordMediaPaths.flatMap((path) => valuesAt(record, path.split('.'))))
    .filter((value) => includeRelative || (typeof value === 'string' && value.startsWith('https://')))
    .map((value) => managedMediaKey(value, storage)).filter(Boolean));
}

export function episodeVideoKeys(episode, storage) {
  const values = (episode?.languages || []).flatMap(({ videoFiles = [] }) =>
    videoFiles.flatMap(({ videoKey, videoUrl }) => [videoKey, videoUrl]));
  return new Set(values.map((value) => managedEpisodeKey(value, storage)).filter(Boolean));
}
