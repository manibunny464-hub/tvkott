import mongoose from 'mongoose';
import dbConnect from '@/lib/db';
import { requireAuth } from '@/lib/authMiddleware';
import Notification from '@/models/Notification';

// Restore only this user's recently cleared notifications for the UI Undo action.
export async function POST(request) {
  const { success, user, message } = await requireAuth(request);
  if (!success || !user?.userId) return Response.json({ success: false, message: message || 'Authentication required' }, { status: 401 });
  let body;
  try { body = await request.json(); } catch {
    return Response.json({ success: false, message: 'Invalid JSON' }, { status: 400 });
  }
  const ids = body?.ids;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 100 || ids.some(id => typeof id !== 'string' || !mongoose.isObjectIdOrHexString(id))) {
    return Response.json({ success: false, message: 'Provide 1 to 100 valid notification IDs' }, { status: 400 });
  }
  try {
    await dbConnect();
    const result = await Notification.updateMany({
      _id: { $in: ids }, userId: user.userId, isCleared: true,
      clearedAt: { $gte: new Date(Date.now() - 5 * 60 * 1000) },
    }, { $set: { isCleared: false }, $unset: { clearedAt: '' } });
    return Response.json({ success: true, restored: result.modifiedCount }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return Response.json({ success: false, message: 'Unable to restore notifications' }, { status: 500 });
  }
}
