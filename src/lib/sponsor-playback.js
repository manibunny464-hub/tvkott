import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import s3 from '@/lib/s3';
import SponsorAd from '@/models/SponsorAd';
import Subscription from '@/models/Subscription';
import { isSponsorKey, sponsorTargets } from './sponsor-policy';

export async function sponsorPlayback(content, episodes, userId, isPremium) {
  try {
    if (isPremium) return null;
    const contentKey = content?._id ? `content:${content._id}` : null;
    const override = contentKey ? await SponsorAd.findOne({ key: contentKey }).lean() : null;
    if (override?.mode === 'disabled') return null;
    const ad = override?.mode === 'custom'
      ? (override.enabled ? override : null)
      : await SponsorAd.findOne({ key: 'preroll', enabled: true }).lean();
    if (!ad) return null;
    const subscribed = userId && await Subscription.exists({ userId, status: 'active', endDate: { $gt: new Date() } });
    const isSubscribed = Boolean(subscribed);
    if (isSubscribed) return null;
    const rawMidRolls = Array.isArray(ad.midRolls) ? ad.midRolls : [];
    const hasMainVideo = isSponsorKey(ad.videoKey) && Boolean(ad.bucket);
    const hasMidRollVideo = rawMidRolls.some((cue) => cue?.enabled !== false && Number(cue?.atSeconds || 0) > 0 && isSponsorKey(cue.videoKey) && Boolean(cue.bucket || ad.bucket));
    if (!hasMainVideo && !hasMidRollVideo) return null;
    const targets = sponsorTargets({ enabled: true, videoKey: hasMainVideo ? ad.videoKey : rawMidRolls.find((c) => isSponsorKey(c.videoKey))?.videoKey }, content, episodes, false);
    if (!targets.length) return null;
    const url = hasMainVideo
      ? await getSignedUrl(s3, new GetObjectCommand({ Bucket: ad.bucket, Key: ad.videoKey }), { expiresIn: 3600 })
      : '';
    const midRollAds = (await Promise.all(
      rawMidRolls.map(async (cue, index) => {
        const atSeconds = Number(cue?.atSeconds || 0);
        if (cue?.enabled === false || !Number.isFinite(atSeconds) || atSeconds <= 0) return null;
        const cueKey = cue.videoKey || ad.videoKey;
        const cueBucket = cue.bucket || ad.bucket;
        if (!cueBucket || !isSponsorKey(cueKey)) return null;
        const cueUrl = cueKey === ad.videoKey && cueBucket === ad.bucket && url
          ? url
          : await getSignedUrl(s3, new GetObjectCommand({ Bucket: cueBucket, Key: cueKey }), { expiresIn: 3600 });
        return {
          id: cue.id || `mid-${index + 1}`,
          title: (cue.title || ad.title || '').trim(),
          url: cueUrl,
          atSeconds: Math.round(atSeconds),
          targets,
        };
      })
    )).filter(Boolean);
    if (!url && !midRollAds.length) return null;
    return { title: ad.title || '', url, targets, midRollAds };
  } catch {
    // An unavailable sponsor must not prevent the viewer playing free content.
    return null;
  }
}
