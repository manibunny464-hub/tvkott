import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import s3 from '@/lib/s3';
import SponsorAd from '@/models/SponsorAd';
import Subscription from '@/models/Subscription';
import { sponsorTargets } from './sponsor-policy';

export async function sponsorPlayback(content, episodes, userId, isPremium) {
  try {
    if (isPremium) return null;
    const ad = await SponsorAd.findOne({ key: 'preroll', enabled: true }).lean();
    if (!ad) return null;
    const subscribed = userId && await Subscription.exists({ userId, status: 'active', endDate: { $gt: new Date() } });
    const targets = sponsorTargets(ad, content, episodes, Boolean(subscribed));
    if (!targets.length || !ad.bucket) return null;
    const url = await getSignedUrl(s3, new GetObjectCommand({ Bucket: ad.bucket, Key: ad.videoKey }), { expiresIn: 3600 });
    return { title: ad.title, url, targets };
  } catch {
    // An unavailable sponsor must not prevent the viewer playing free content.
    return null;
  }
}
