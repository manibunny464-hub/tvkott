import mongoose from 'mongoose';
import { GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { requireAdmin } from '@/lib/admin/auth';
import { getMasterSettings } from '@/lib/admin/data';
import dbConnect from '@/lib/db';
import s3 from '@/lib/s3';
import Content from '@/models/Content';
import SponsorAd from '@/models/SponsorAd';
import { isSponsorKey } from '@/lib/sponsor-policy';

async function signPreview(bucket, key) {
  if (!key || !bucket) return '';
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: 900 });
}

function resolveTarget(rawContentId) {
  const id = String(rawContentId || '').trim();
  if (!id) return { key: 'preroll', contentId: null };
  if (!mongoose.Types.ObjectId.isValid(id)) throw new Error('Invalid movie or series selection');
  return { key: `content:${id}`, contentId: id };
}

async function response(ad, contentId = null, contents = undefined) {
  const previewUrl = await signPreview(ad?.bucket, ad?.videoKey);
  const rawMidRolls = Array.isArray(ad?.midRolls) ? ad.midRolls : [];
  const midRolls = await Promise.all(rawMidRolls.map(async (cue, index) => ({
    id: cue?.id || `mid-${index + 1}`,
    enabled: cue?.enabled !== false,
    title: cue?.title || '',
    videoKey: cue?.videoKey || '',
    atSeconds: Number(cue?.atSeconds || 0),
    previewUrl: await signPreview(cue?.bucket || ad?.bucket, cue?.videoKey),
  })));
  return Response.json({
    success: true,
    ...(contents ? { contents } : {}),
    ad: {
      contentId: contentId || '',
      mode: contentId ? (ad?.mode || 'inherit') : 'custom',
      enabled: ad?.enabled === true,
      title: ad?.title || '',
      videoKey: ad?.videoKey || '',
      previewUrl,
      midRolls,
    },
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function GET(request) {
  const { error } = await requireAdmin(request, 'plans');
  if (error) return error;
  try {
    const params = new URL(request.url).searchParams;
    const { key, contentId } = resolveTarget(params.get('contentId'));
    const withContents = params.get('withContents') === '1';
    await dbConnect();
    const [ad, contents] = await Promise.all([
      SponsorAd.findOne({ key }).lean(),
      withContents
        ? Content.find({ isDeleted: { $ne: true } }).select('title type pricing').sort({ title: 1 }).lean()
        : Promise.resolve(undefined),
    ]);
    return response(ad, contentId, contents?.map((c) => ({
      id: String(c._id),
      title: c.title || 'Untitled',
      type: c.type || 'movie',
      pricing: c.pricing || 'free',
    })));
  } catch (err) {
    return Response.json({ success: false, message: err.message }, { status: 400 });
  }
}

async function verifyVideoObject(bucket, key) {
  const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
  if (!head.ContentLength || head.ContentLength > 200 * 1024 * 1024 || !['video/mp4', 'video/webm'].includes(head.ContentType)) {
    throw new Error('Sponsor video must be MP4 or WebM, no larger than 200 MB');
  }
}

export async function PUT(request) {
  const { error } = await requireAdmin(request, ['super_admin']);
  if (error) return error;
  try {
    const body = await request.json();
    const { key, contentId } = resolveTarget(body.contentId);
    const mode = contentId
      ? (['inherit', 'custom', 'disabled'].includes(body.mode) ? body.mode : 'inherit')
      : 'custom';
    if (typeof body.enabled !== 'boolean') throw new Error('Choose whether sponsor ads are enabled');
    const title = String(body.title || '').trim();
    const videoKey = String(body.videoKey || '');
    if (title.length > 120) throw new Error('Sponsor name must be at most 120 characters');
    const rawMidRolls = Array.isArray(body.midRolls) ? body.midRolls : [];
    const hasCustomMidRollVideo = rawMidRolls.some((cue) => cue?.enabled !== false && String(cue?.videoKey || '').trim());
    if (mode === 'custom' && body.enabled && !title) {
      throw new Error('Enter a sponsor name before enabling ads');
    }
    if (mode === 'custom' && body.enabled && !videoKey && !hasCustomMidRollVideo) {
      throw new Error('Upload a pre-roll or mid-roll sponsor video before enabling ads');
    }
    await dbConnect();
    const existing = await SponsorAd.findOne({ key }).lean();
    const settings = await getMasterSettings();
    const savedVideo = videoKey && videoKey === existing?.videoKey;
    const bucket = (savedVideo && existing.bucket) || settings?.storage?.bucket || process.env.S3_BUCKET_NAME;
    if (videoKey) {
      if (!isSponsorKey(videoKey)) throw new Error('Choose an uploaded MP4 or WebM sponsor video');
    }
    // Turning an existing ad OFF must work even if its object was removed.
    if (mode === 'custom' && videoKey && (body.enabled || !savedVideo)) {
      await verifyVideoObject(bucket, videoKey);
    }
    const existingMidRolls = Array.isArray(existing?.midRolls) ? existing.midRolls : [];
    const midRolls = [];
    for (let i = 0; i < rawMidRolls.length; i += 1) {
      const cue = rawMidRolls[i] || {};
      const atSeconds = Math.round(Number(cue.atSeconds));
      if (!Number.isFinite(atSeconds) || atSeconds < 1) {
        throw new Error(`Mid-roll #${i + 1}: enter a valid time in seconds (at least 1)`);
      }
      const cueTitle = String(cue.title || '').trim();
      if (cueTitle.length > 120) throw new Error('Sponsor name must be at most 120 characters');
      const cueEnabled = cue.enabled !== false;
      const cueVideoKey = String(cue.videoKey || '');
      const cueId = String(cue.id || `mid-${i + 1}`).trim() || `mid-${i + 1}`;
      let cueBucket = '';
      if (cueVideoKey) {
        if (!isSponsorKey(cueVideoKey)) throw new Error('Choose an uploaded MP4 or WebM sponsor video');
        const prev = existingMidRolls.find((m) => m.videoKey === cueVideoKey);
        const isSavedCue = Boolean(prev && prev.videoKey === cueVideoKey);
        cueBucket = (isSavedCue && prev.bucket) || settings?.storage?.bucket || process.env.S3_BUCKET_NAME;
        if (mode === 'custom' && (cueEnabled || !isSavedCue)) {
          await verifyVideoObject(cueBucket, cueVideoKey);
        }
      }
      midRolls.push({
        id: cueId,
        enabled: cueEnabled,
        title: cueTitle,
        videoKey: cueVideoKey,
        bucket: cueVideoKey ? cueBucket : '',
        atSeconds,
      });
    }
    midRolls.sort((a, b) => a.atSeconds - b.atSeconds);
    const ad = await SponsorAd.findOneAndUpdate(
      { key },
      { $set: { key, contentId, mode, enabled: mode === 'custom' ? body.enabled : false, title, videoKey, bucket: videoKey ? bucket : '', midRolls } },
      { upsert: true, new: true, runValidators: true }
    ).lean();
    return response(ad, contentId);
  } catch (error) {
    return Response.json({ success: false, message: error.name === 'NoSuchKey' || error.name === 'NotFound' ? 'Upload the video before saving' : error.message }, { status: 400 });
  }
}
