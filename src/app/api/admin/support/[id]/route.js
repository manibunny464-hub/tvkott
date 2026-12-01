import mongoose from 'mongoose';
import { requireAdmin } from '@/lib/admin/auth';
import { serialize } from '@/lib/admin/data';
import dbConnect from '@/lib/db';
import SupportChat from '@/models/SupportChat';

export async function GET(request, { params }) {
  const { error } = await requireAdmin(request);
  if (error) return error;

  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) {
    return Response.json({ success: false, message: 'Invalid chat id' }, { status: 400 });
  }

  await dbConnect();
  const chat = await SupportChat.findByIdAndUpdate(
    id,
    { $set: { unreadByAdmin: 0 } },
    { new: true }
  )
    .populate('userId', 'name phone email')
    .lean();

  if (!chat) {
    return Response.json({ success: false, message: 'Chat not found' }, { status: 404 });
  }

  return Response.json({ success: true, chat: serialize(chat) });
}

export async function POST(request, { params }) {
  const { error } = await requireAdmin(request, ['super_admin', 'editor']);
  if (error) return error;

  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) {
    return Response.json({ success: false, message: 'Invalid chat id' }, { status: 400 });
  }

  const body = await request.json();
  const text = String(body.text || '').trim();
  if (!text) {
    return Response.json({ success: false, message: 'Reply text is required' }, { status: 400 });
  }

  await dbConnect();
  const now = new Date();
  const chat = await SupportChat.findByIdAndUpdate(
    id,
    {
      $push: { messages: { sender: 'admin', text, createdAt: now } },
      $set: { lastMessageAt: now, unreadByAdmin: 0 },
      $inc: { unreadByUser: 1 },
    },
    { new: true }
  )
    .populate('userId', 'name phone email')
    .lean();

  if (!chat) {
    return Response.json({ success: false, message: 'Chat not found' }, { status: 404 });
  }

  return Response.json({ success: true, chat: serialize(chat) });
}

export async function PATCH(request, { params }) {
  const { error } = await requireAdmin(request, ['super_admin', 'editor']);
  if (error) return error;

  const { id } = await params;
  if (!mongoose.isValidObjectId(id)) {
    return Response.json({ success: false, message: 'Invalid chat id' }, { status: 400 });
  }

  const body = await request.json();
  const status = body.status === 'Resolved' ? 'Resolved' : 'Open';

  await dbConnect();
  const chat = await SupportChat.findByIdAndUpdate(
    id,
    { $set: { status } },
    { new: true }
  )
    .populate('userId', 'name phone email')
    .lean();

  if (!chat) {
    return Response.json({ success: false, message: 'Chat not found' }, { status: 404 });
  }

  return Response.json({ success: true, chat: serialize(chat) });
}
