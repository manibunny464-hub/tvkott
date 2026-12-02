import { GetObjectCommand } from '@aws-sdk/client-s3';
import { isArtistPhotoName, isArtistPhotoType } from '@/lib/admin/artist-photos';
import { getMasterSettings } from '@/lib/admin/data';
import s3 from '@/lib/s3';

export async function GET(_request, { params }) {
  const { name } = await params;
  if (!isArtistPhotoName(name)) return new Response(null, { status: 404 });

  try {
    const settings = await getMasterSettings();
    const Bucket = settings?.storage?.bucket || process.env.S3_BUCKET_NAME;
    if (!Bucket) return new Response(null, { status: 503 });

    const photo = await s3.send(new GetObjectCommand({ Bucket, Key: `artists/${name}` }));
    if (!photo.Body || !isArtistPhotoType(photo.ContentType)) {
      photo.Body?.destroy();
      return new Response(null, { status: 404 });
    }

    return new Response(photo.Body.transformToWebStream(), {
      headers: {
        'Content-Type': photo.ContentType,
        'Cache-Control': 'public, max-age=3600, s-maxage=86400',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    if ([403, 404].includes(error.$metadata?.httpStatusCode)) return new Response(null, { status: 404 });
    console.error('[artist-photo] Could not read photo:', error.name);
    return new Response(null, { status: 502 });
  }
}
