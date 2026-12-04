export const isSponsorKey = (key) => typeof key === 'string' && /^sponsors\/[a-zA-Z0-9._-]+\.(mp4|webm)$/i.test(key);

// Missing settings are OFF. Ads never unlock paid content or accompany trailers.
export function sponsorTargets({ enabled, videoKey }, content, episodes, premium) {
  if (enabled !== true || !isSponsorKey(videoKey) || premium) return [];
  if (content.type === 'movie') return content.pricing === 'free' ? [String(content._id)] : [];
  if (content.type === 'series') return episodes.filter(ep => ep.isFree === true).map(ep => String(ep._id));
  return [];
}
