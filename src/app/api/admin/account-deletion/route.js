import mongoose from 'mongoose';
import dbConnect from '@/lib/db';
import { requireAdmin } from '@/lib/admin/auth';
import AdminUser from '@/models/AdminUser';

async function requireDeletionReviewer(request) {
  const { admin, error } = await requireAdmin(request);
  if (error) return { error };
  if (admin.role === 'super_admin' && mongoose.isObjectIdOrHexString(admin.id)) {
    await dbConnect();
    const account = await AdminUser.findOne({ _id: admin.id, role: 'super_admin', isActive: true }).select('email').lean();
    if (account) return { admin: account };
  }
  return { error: Response.json({ message: 'Super Admin access required.' }, { status: 403 }) };
}

export async function GET(request) {
  const { error } = await requireDeletionReviewer(request);
  if (error) return error;
  const status = new URL(request.url).searchParams.get('status') === 'reviewed' ? 'reviewed' : 'pending';
  const requests = await mongoose.connection.collection('accountdeletionrequests')
    .find({ status }, { projection: { contact: 1, reason: 1, status: 1, requestedAt: 1, reviewedAt: 1 } })
    .sort({ requestedAt: status === 'pending' ? 1 : -1 }).limit(100).toArray();
  return Response.json({ requests }, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function PATCH(request) {
  const { admin, error } = await requireDeletionReviewer(request);
  if (error) return error;
  const { id, requestedAt } = (await request.json().catch(() => null)) ?? {};
  const revision = new Date(requestedAt);
  if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id) || !Number.isFinite(revision.getTime())) {
    return Response.json({ message: 'Invalid request.' }, { status: 400 });
  }
  const result = await mongoose.connection.collection('accountdeletionrequests').updateOne(
    { _id: id, status: 'pending', requestedAt: revision },
    { $set: { status: 'reviewed', reviewedAt: new Date(), reviewedBy: admin.email } },
  );
  if (!result.matchedCount) return Response.json({ message: 'This request changed. Refresh and try again.' }, { status: 409 });
  return Response.json({ success: true });
}
