import { validatePlanFeatures } from './featureValidator.js';

export function planInput(body, existing = {}) {
  const merged = { ...existing, ...body };
  const name = typeof merged.name === 'string' ? merged.name.trim() : '';
  if (!name) throw new Error('Plan name is required');
  const number = (value, label, min, integer = false) => {
    if (value === '' || value == null || !Number.isFinite(Number(value)) || Number(value) < min || (integer && !Number.isInteger(Number(value)))) {
      throw new Error(`${label} must be ${integer ? 'a whole number' : 'a number'} of at least ${min}`);
    }
    return Number(value);
  };
  const price = number(merged.price, 'Price', 1);
  if (Math.abs(price * 100 - Math.round(price * 100)) > 0.000001) throw new Error('Price can have at most two decimal places');
  const originalPrice = merged.originalPrice === '' || merged.originalPrice == null ? price : number(merged.originalPrice, 'Original price', price);
  const rawFeatures = { adsFree: true, premiumContentAccess: true, ...existing.features, ...body.features };
  for (const field of ['adsFree', 'premiumContentAccess', 'offlineDownloads', 'tvAccess']) {
    if (rawFeatures[field] !== undefined && typeof rawFeatures[field] !== 'boolean') throw new Error(`Invalid ${field}`);
  }
  if (rawFeatures.videoQuality && !['480p', '720p', '1080p', '4K'].includes(rawFeatures.videoQuality)) throw new Error('Invalid video quality');
  if (rawFeatures.simultaneousDevices !== undefined && number(rawFeatures.simultaneousDevices, 'Devices', 1, true) > 10) throw new Error('Devices cannot exceed 10');
  if (rawFeatures.monthlyDownloadLimit !== undefined) number(rawFeatures.monthlyDownloadLimit, 'Download limit', 0, true);
  for (const field of ['autoRenew', 'isActive']) {
    if (merged[field] !== undefined && typeof merged[field] !== 'boolean') throw new Error(`Invalid ${field}`);
  }
  const features = validatePlanFeatures(rawFeatures);
  return {
    name, price, originalPrice,
    duration: number(merged.duration ?? 30, 'Validity', 1, true),
    displayOrder: number(merged.displayOrder ?? 0, 'Display order', 0, true),
    label: String(merged.label ?? '').trim(),
    tagline: String(merged.tagline ?? '').trim(),
    isActive: merged.isActive ?? true,
    autoRenew: merged.autoRenew ?? false,
    features,
    iconFeatures: [
      { icon: 'hd', label: `Up to ${features.videoQuality} where available` },
      { icon: 'devices', label: `${features.simultaneousDevices} signed-in device${features.simultaneousDevices > 1 ? 's' : ''}` },
      ...(features.adsFree ? [{ icon: 'check', label: 'Ad-free viewing' }] : []),
      ...(features.offlineDownloads ? [{ icon: 'download', label: 'Downloads on eligible titles' }] : []),
      ...(features.tvAccess ? [{ icon: 'tv', label: 'TV access' }] : []),
    ],
  };
}
