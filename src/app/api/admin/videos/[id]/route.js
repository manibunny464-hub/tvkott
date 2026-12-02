import { requireAdmin } from '@/lib/admin/auth';
import { deleteAdminMedia, softDeleteMediaRecords } from '@/lib/admin/admin-media-deletion';
import { DELETE as deleteMovie } from '../../movies/[id]/route';
import { DELETE as deleteSeries } from '../../series/[id]/route';
import { getVideoDetail, normalizeVideo } from '@/lib/admin/data';
import dbConnect from '@/lib/db';
import Content from '@/models/Content';

export async function GET(request, context) {
  const { error } = await requireAdmin(request);
  if (error) return error;

  const { id } = await context.params;
  const detail = await getVideoDetail(id);

  if (!detail) {
    return Response.json(
      { success: false, message: 'Video not found' },
      { status: 404 }
    );
  }

  return Response.json({ success: true, ...detail });
}

export async function PUT(request, context) {
  const { error } = await requireAdmin(request, ['super_admin', 'editor']);
  if (error) return error;

  try {
    const { id } = await context.params;
    const body = await request.json();
    await dbConnect();

    const video = await Content.findByIdAndUpdate(
      id,
      {
        $set: {
          title: body.title,
          description: body.description,
          genres: body.genres,
          tags: body.tags,
          language: body.language,
          thumbnailUrl: body.thumbnailUrl,
          bannerUrl: body.bannerUrl,
          pricing: body.pricing,
          scheduledPublishAt: body.scheduledPublishAt || null,
          isActive: body.status ? body.status === 'Live' : body.isActive,
          isFeatured: Boolean(body.isFeatured),
          isTrending: Boolean(body.isTrending),
        },
      },
      { returnDocument: 'after', runValidators: true }
    ).lean();

    if (!video) {
      return Response.json(
        { success: false, message: 'Video not found' },
        { status: 404 }
      );
    }

    return Response.json({ success: true, video: normalizeVideo(video) });
  } catch (error) {
    console.error('[admin/videos/[id]:PUT] Error:', error);
    return Response.json(
      { success: false, message: 'Failed to update video' },
      { status: 500 }
    );
  }
}

export async function DELETE(request, context) {
  const { error } = await requireAdmin(request, ['super_admin']);
  if (error) return error;

  const { id } = await context.params;
  await dbConnect();
  const content = await Content.findById(id).select('type').lean();
  if (content?.type === 'movie') return deleteMovie(request, { params: { id } });
  if (content?.type === 'series') return deleteSeries(request, { params: { id } });
  await deleteAdminMedia(async (session) => ({
    records: await softDeleteMediaRecords(Content, { _id: id, type: { $nin: ['movie', 'series'] } }, session),
  }));
  return Response.json({ success: true });
}
