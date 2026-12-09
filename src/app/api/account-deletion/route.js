import { createHash } from 'node:crypto';
import dbConnect from '@/lib/db';
import { assertAuthRateLimit } from '@/lib/admin/auth';
import mongoose from 'mongoose';

export async function POST(request) {
  const limited = assertAuthRateLimit(request, 'account-deletion');
  if (limited) return limited;
  const data = await request.json().catch(() => null);
  const mobile = typeof data?.mobile === 'string' ? data.mobile.trim() : '';
  const reason = typeof data?.reason === 'string' ? data.reason.trim() : '';
  if (!/^\d{10}$/.test(mobile)) return Response.json({ message: 'Enter a 10-digit mobile number.' }, { status: 400 });
  if (!reason || reason.length > 500) return Response.json({ message: 'Enter a reason up to 500 characters.' }, { status: 400 });
  if (data.confirmed !== true) return Response.json({ message: 'Confirm your deletion request.' }, { status: 400 });

  try {
    await dbConnect();
    const _id = createHash('sha256').update(mobile).digest('hex');
    await mongoose.connection.collection('accountdeletionrequests').updateOne(
      { _id, status: { $ne: 'pending' } },
      { $set: { contact: mobile, reason, status: 'pending', requestedAt: new Date() }, $unset: { reviewedAt: '', reviewedBy: '' } },
      { upsert: true },
    );
  } catch (error) {
    if (error.code !== 11000) {
      console.error('[account-deletion] Failed to record request', error.name);
      return Response.json({ message: 'Could not submit your request. Please try again.' }, { status: 503 });
    }
  }
  return Response.json({ success: true }, { status: 202 });
}
