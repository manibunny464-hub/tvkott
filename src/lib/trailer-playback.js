import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import s3 from '@/lib/s3';

// Only sign saved trailer objects, never arbitrary movie or private storage keys.
export async function trailerPlaybackUrl(raw, storage = {}) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const bucket = storage.bucket || process.env.S3_BUCKET_NAME;
  const region = process.env.AWS_REGION;
  const bases = [
    bucket && `https://${bucket}.s3.${region}.amazonaws.com/`,
    bucket && `https://${bucket}.s3.amazonaws.com/`,
    storage.cdnUrl, process.env.CDN_URL, process.env.CLOUDFRONT_URL,
  ].filter(Boolean).map(base => base.replace(/\/$/, '') + '/');
  const base = bases.find(candidate => raw.startsWith(candidate));
  let key = base ? raw.slice(base.length).split('?')[0] : raw;
  try { key = decodeURIComponent(key); } catch { return null; }
  if (bucket && /^(trailers|demo\/videos)\/[a-zA-Z0-9._-]+$/.test(key)) {
    return getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: 3600 });
  }
  // Do not return internal development URLs to mobile viewers.
  try {
    const url = new URL(raw);
    if (base || url.protocol !== 'https:' ||
        /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(url.hostname)) return null;
    return url.toString();
  } catch { return null; }
}
