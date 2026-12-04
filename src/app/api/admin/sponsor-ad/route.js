import { GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { requireAdmin } from '@/lib/admin/auth';
import { getMasterSettings } from '@/lib/admin/data';
import dbConnect from '@/lib/db';
import s3 from '@/lib/s3';
import SponsorAd from '@/models/SponsorAd';
import { isSponsorKey } from '@/lib/sponsor-policy';

async function response(ad) {
  const previewUrl = ad?.videoKey && ad.bucket
    ? await getSignedUrl(s3, new GetObjectCommand({ Bucket: ad.bucket, Key: ad.videoKey }), { expiresIn: 900 }) : '';
  return Response.json({ success: true, ad: { enabled: ad?.enabled === true, title: ad?.title || '', videoKey: ad?.videoKey || '', previewUrl } }, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function GET(request) {
  const { error } = await requireAdmin(request, 'plans');
  if (error) return error;
  await dbConnect();
  return response(await SponsorAd.findOne({ key: 'preroll' }).lean());
}

export async function PUT(request) {
  const { error } = await requireAdmin(request, ['super_admin']);
  if (error) return error;
  try {
    const body = await request.json();
    if (typeof body.enabled !== 'boolean') throw new Error('Choose whether sponsor ads are enabled');
    const title = String(body.title || '').trim();
    const videoKey = String(body.videoKey || '');
    if (title.length > 120) throw new Error('Sponsor name must be at most 120 characters');
    if (body.enabled && (!title || !videoKey)) throw new Error('Upload a sponsor video and enter its name before enabling ads');
    await dbConnect();
    const existing = await SponsorAd.findOne({ key: 'preroll' }).lean();
    const settings = await getMasterSettings();
    const savedVideo = videoKey && videoKey === existing?.videoKey;
    const bucket = (savedVideo && existing.bucket) || settings?.storage?.bucket || process.env.S3_BUCKET_NAME;
    if (videoKey) {
      if (!isSponsorKey(videoKey)) throw new Error('Choose an uploaded MP4 or WebM sponsor video');
    }
    // Turning an existing ad OFF must work even if its object was removed.
    if (videoKey && (body.enabled || !savedVideo)) {
      const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: videoKey }));
      if (!head.ContentLength || head.ContentLength > 200 * 1024 * 1024 || !['video/mp4', 'video/webm'].includes(head.ContentType)) {
        throw new Error('Sponsor video must be MP4 or WebM, no larger than 200 MB');
      }
    }
    const ad = await SponsorAd.findOneAndUpdate({ key: 'preroll' }, { $set: { enabled: body.enabled, title, videoKey, bucket: videoKey ? bucket : '' } }, { upsert: true, new: true, runValidators: true }).lean();
    return response(ad);
  } catch (error) {
    return Response.json({ success: false, message: error.name === 'NoSuchKey' || error.name === 'NotFound' ? 'Upload the video before saving' : error.message }, { status: 400 });
  }
}
