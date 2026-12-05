import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import s3 from '@/lib/s3';
import SponsorAd from '@/models/SponsorAd';
import Subscription from '@/models/Subscription';
import { isSponsorKey, sponsorTargets } from './sponsor-policy';

export async function sponsorPlayback(content, episodes, userId, isPremium) {
  try {
    if (isPremium) return null;
    const ad = await SponsorAd.findOne({ key: 'preroll', enabled: true }).lean();
    if (!ad) return null;
    const subscribed = userId && await Subscription.exists({ userId, status: 'active', endDate: { $gt: new Date() } });
    const targets = sponsorTargets(ad, content, episodes, Boolean(subscribed));
    if (!targets.length || !ad.bucket) return null;
    const url = await getSignedUrl(s3, new GetObjectCommand({ Bucket: ad.bucket, Key: ad.videoKey }), { expiresIn: 3600 });
    const rawMidRolls = Array.isArray(ad.midRolls) ? ad.midRolls : [];
    const midRollAds = (await Promise.all(
      rawMidRolls.map(async (cue, index) => {
        const atSeconds = Number(cue?.atSeconds || 0);
        if (cue?.enabled === false || !Number.isFinite(atSeconds) || atSeconds <= 0) return null;
        const cueKey = cue.videoKey || ad.videoKey;
        const cueBucket = cue.bucket || ad.bucket;
        if (!cueBucket || !isSponsorKey(cueKey)) return null;
        const cueUrl = cueKey === ad.videoKey && cueBucket === ad.bucket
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
    return { title: ad.title, url, targets, midRollAds };
  } catch {
    // An unavailable sponsor must not prevent the viewer playing free content.
    return null;
  }
}
