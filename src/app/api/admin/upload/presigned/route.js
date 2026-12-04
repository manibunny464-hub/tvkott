import { randomUUID } from 'node:crypto';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { requireAdmin } from '@/lib/admin/auth';
import { isArtistPhotoType } from '@/lib/admin/artist-photos';
import { getMasterSettings } from '@/lib/admin/data';
import { cdnUrlForKey } from '@/lib/admin/media';
import { videoContentType } from '@/lib/admin/video-format';
import { s3UploadSigner } from '@/lib/s3';

export async function POST(request) {
  const { error } = await requireAdmin(request);
  if (error) return error;

  try {
    const { filename, contentType: requestedType, folder = 'uploads' } = await request.json();
    const contentType = folder === 'episodes' ? videoContentType(filename, requestedType) : requestedType;

    if (!filename || !contentType) {
      return Response.json(
        { success: false, message: 'filename and contentType are required' },
        { status: 400 }
      );
    }

    if (folder === 'sponsors') {
      const { error } = await requireAdmin(request, ['super_admin']);
      if (error) return error;
      if (!['video/mp4', 'video/webm'].includes(contentType) || !/\.(mp4|webm)$/i.test(filename)) {
        return Response.json({ success: false, message: 'Choose an MP4 or WebM sponsor video.' }, { status: 400 });
      }
    }
    if (folder === 'trailers') {
      const { error } = await requireAdmin(request, 'trailers');
      if (error) return error;
      if (!contentType.startsWith('video/')) {
        return Response.json({ success: false, message: 'Choose a valid video file.' }, { status: 400 });
      }
    }
    if (folder === 'artists') {
      const { error } = await requireAdmin(request, 'content');
      if (error) return error;
      if (!isArtistPhotoType(contentType)) {
        return Response.json({ success: false, message: 'Choose a supported image, such as JPEG, PNG or WebP.' }, { status: 400 });
      }
    }

    const settings = await getMasterSettings();
    const bucketName = folder === 'artists'
      ? process.env.S3_BUCKET_NAME
      : settings?.storage?.bucket || process.env.S3_BUCKET_NAME;

    if (!bucketName) {
      return Response.json(
        { success: false, message: 'S3 bucket is not configured in master settings or env' },
        { status: 500 }
      );
    }

    const cleanFilename = filename.replace(/[^a-zA-Z0-9.-]/g, '_').slice(0, folder === 'artists' ? 200 : undefined);
    const prefix = folder === 'artists' ? 'posters/artists' : folder;
    const uniqueName = ['trailers', 'artists', 'episodes', 'sponsors'].includes(folder);
    const key = `${prefix}/${uniqueName ? randomUUID() : Date.now()}-${cleanFilename}`;

    const command = new PutObjectCommand({
      Bucket: bucketName,
      Key: key,
      ContentType: contentType,
    });

    // Generate url valid for 15 minutes
    const uploadUrl = await getSignedUrl(s3UploadSigner, command, { expiresIn: 900 });

    if (folder === 'artists') {
      return Response.json({ success: true, uploadUrl, key, url: cdnUrlForKey(key, bucketName) });
    }

    // Build public URL / CDN URL
    let publicUrl = '';
    const cdnUrl = settings?.storage?.cdnUrl?.trim() || process.env.CDN_URL || process.env.CLOUDFRONT_URL;
    if (cdnUrl) {
      publicUrl = `${cdnUrl.replace(/\/+$/, '')}/${key}`;
    } else {
      const region = settings?.storage?.region || process.env.AWS_REGION || 'us-east-1';
      publicUrl = `https://${bucketName}.s3.${region}.amazonaws.com/${key}`;
    }

    return Response.json({
      success: true,
      uploadUrl,
      key,
      url: publicUrl,
    });
  } catch (err) {
    console.error('[presigned] Error generating S3 presigned URL:', err);
    return Response.json(
      { success: false, message: 'Failed to generate upload URL' },
      { status: 500 }
    );
  }
}
