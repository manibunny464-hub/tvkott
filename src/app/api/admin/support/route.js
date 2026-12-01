import { requireAdmin } from '@/lib/admin/auth';
import { serialize } from '@/lib/admin/data';
import dbConnect from '@/lib/db';
import SupportChat from '@/models/SupportChat';
import '@/models/User';

export async function GET(request) {
  const { error } = await requireAdmin(request);
  if (error) return error;

  await dbConnect();
  const chats = await SupportChat.find({})
    .populate('userId', 'name phone email')
    .sort({ lastMessageAt: -1 })
    .limit(200)
    .lean();

  return Response.json({
    success: true,
    chats: serialize(chats),
  });
}
