import { canAssignArtistType } from '@/lib/admin/artist-types';
import { resolveArtistPhoto } from '@/lib/admin/artist-photos';
import { getMasterSettings } from '@/lib/admin/data';
import dbConnect from '@/lib/db';
import Artist from '@/models/Artist';
import { requireAdmin } from '@/lib/admin/auth';

function escapeRegex(string) {
  return string.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const type = searchParams.get('type');
    const search = searchParams.get('search');

    await dbConnect();

    const query = {};
    if (type) {
      query.type = type;
    }
    if (search && search.trim()) {
      query.name = { $regex: escapeRegex(search.trim()), $options: 'i' };
    }

    const artists = await Artist.find(query).sort({ name: 1 }).lean();
    const settings = await getMasterSettings();
    const bucket = settings?.storage?.bucket || process.env.S3_BUCKET_NAME;
    const region = settings?.storage?.region || process.env.AWS_REGION;
    return Response.json({
      success: true,
      artists: artists.map((artist) => ({
        ...artist,
        photo: resolveArtistPhoto(artist.photo, request.url, bucket, region),
      })),
    });
  } catch (error) {
    console.error('[api/artists] GET error:', error);
    return Response.json(
      { success: false, message: error.message || 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  const { error } = await requireAdmin(request, 'content');
  if (error) return error;

  try {
    const body = await request.json();
    const { name, type, bio, photo } = body;

    if (!name || !type) {
      return Response.json(
        { success: false, message: 'Name and type are required' },
        { status: 400 }
      );
    }

    await dbConnect();

    if (!(await canAssignArtistType(type))) {
      return Response.json({ success: false, message: 'Select an active artist type.' }, { status: 400 });
    }

    const artist = await Artist.create({
      name,
      type,
      bio: bio || '',
      photo: photo || '',
    });

    return Response.json({ success: true, artist });
  } catch (error) {
    console.error('[api/artists] POST error:', error);
    return Response.json(
      { success: false, message: error.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
