import mongoose from 'mongoose';
import { requireAdmin } from '@/lib/admin/auth';
import { serialize } from '@/lib/admin/data';
import dbConnect from '@/lib/db';
import PlaybackIssue from '@/models/PlaybackIssue';

const ALLOWED_STATUSES = ['Open', 'In Progress', 'Resolved', 'Closed'];

export async function PATCH(request, { params }) {
  const { error } = await requireAdmin(request, ['super_admin', 'editor']);
  if (error) return error;

  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) {
    return Response.json({ success: false, message: 'Invalid issue id' }, { status: 400 });
  }

  const body = await request.json();
  const update = {};
  if (body.status !== undefined) {
    if (!ALLOWED_STATUSES.includes(body.status)) {
      return Response.json({ success: false, message: 'Invalid status' }, { status: 400 });
    }
    update.status = body.status;
  }
  if (body.adminNotes !== undefined) {
    update.adminNotes = String(body.adminNotes || '');
  }

  await dbConnect();
  const issue = await PlaybackIssue.findByIdAndUpdate(id, update, { new: true })
    .populate('contentId', 'title type thumbnailUrl posterUrl slug')
    .populate('episodeId', 'title episodeNumber')
    .populate('userId', 'name phone email')
    .lean();

  if (!issue) {
    return Response.json({ success: false, message: 'Issue not found' }, { status: 404 });
  }

  return Response.json({ success: true, issue: serialize(issue) });
}

export async function DELETE(request, { params }) {
  const { error } = await requireAdmin(request, ['super_admin', 'editor']);
  if (error) return error;

  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) {
    return Response.json({ success: false, message: 'Invalid issue id' }, { status: 400 });
  }

  await dbConnect();
  const deleted = await PlaybackIssue.findByIdAndDelete(id).lean();
  if (!deleted) {
    return Response.json({ success: false, message: 'Issue not found' }, { status: 404 });
  }

  return Response.json({ success: true });
}
