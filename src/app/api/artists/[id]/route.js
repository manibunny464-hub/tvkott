import { deleteAdminMedia } from '@/lib/admin/admin-media-deletion';
import { canAssignArtistType } from '@/lib/admin/artist-types';
import dbConnect from '@/lib/db';
import Artist from '@/models/Artist';
import { requireAdmin } from '@/lib/admin/auth';

export async function PUT(request, { params }) {
  const { error } = await requireAdmin(request, 'content');
  if (error) return error;

  try {
    const { id } = await params;
    const body = await request.json();
    const { name, type, bio, photo } = body;

    if (!name || !type) {
      return Response.json(
        { success: false, message: 'Name and type are required' },
        { status: 400 }
      );
    }

    await dbConnect();

    const existing = await Artist.findById(id).select('type').lean();
    if (!existing) return Response.json({ success: false, message: 'Artist not found.' }, { status: 404 });
    if (!(await canAssignArtistType(type, existing.type))) {
      return Response.json({ success: false, message: 'Select an active artist type.' }, { status: 400 });
    }

    const update = { $set: { name, type, bio: bio || '', ...(photo !== undefined ? { photo: photo || '' } : {}) } };
    let artist;
    if (photo === '') {
      await deleteAdminMedia(async (session) => {
        const before = await Artist.findById(id).session(session).lean();
        artist = await Artist.findByIdAndUpdate(id, update, { session, new: true, runValidators: true });
        return { records: before?.photo && artist ? [{ photo: before.photo }] : [] };
      });
    } else {
      artist = await Artist.findByIdAndUpdate(id, update, { new: true, runValidators: true });
    }

    if (!artist) {
      return Response.json(
        { success: false, message: 'Artist not found' },
        { status: 404 }
      );
    }

    return Response.json({ success: true, artist });
  } catch (error) {
    console.error('[api/artists/[id]] PUT error:', error);
    return Response.json(
      { success: false, message: error.message || 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function DELETE(request, { params }) {
  const { error } = await requireAdmin(request, 'content');
  if (error) return error;

  try {
    const { id } = await params;

    await dbConnect();

    let artist;
    await deleteAdminMedia(async (session) => {
      artist = await Artist.findByIdAndDelete(id, { session }).lean();
      return { records: artist ? [artist] : [] };
    });

    if (!artist) {
      return Response.json(
        { success: false, message: 'Artist not found' },
        { status: 404 }
      );
    }

    return Response.json({ success: true });
  } catch (error) {
    console.error('[api/artists/[id]] DELETE error:', error);
    return Response.json(
      { success: false, message: error.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
