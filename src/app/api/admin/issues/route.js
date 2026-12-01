import { requireAdmin } from '@/lib/admin/auth';
import { serialize } from '@/lib/admin/data';
import dbConnect from '@/lib/db';
import PlaybackIssue from '@/models/PlaybackIssue';
import '@/models/Content';
import '@/models/Episode';
import '@/models/User';

export async function GET(request) {
  const { error } = await requireAdmin(request);
  if (error) return error;

  await dbConnect();
  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status') || '';
  const q = (searchParams.get('q') || '').trim().toLowerCase();

  const filter = {};
  if (status && status !== 'all') {
    filter.status = status;
  }

  const allIssues = await PlaybackIssue.find(filter)
    .populate('contentId', 'title type thumbnailUrl posterUrl slug')
    .populate('episodeId', 'title episodeNumber')
    .populate('userId', 'name phone email')
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();

  const filtered = q
    ? allIssues.filter((item) => {
        const movieTitle = (item.contentId?.title || item.contentTitle || '').toLowerCase();
        const issueType = (item.issueType || '').toLowerCase();
        const desc = (item.description || '').toLowerCase();
        const userStr = `${item.userId?.name || ''} ${item.userId?.phone || ''} ${item.userId?.email || ''}`.toLowerCase();
        return (
          movieTitle.includes(q) ||
          issueType.includes(q) ||
          desc.includes(q) ||
          userStr.includes(q)
        );
      })
    : allIssues;

  const counts = await PlaybackIssue.aggregate([
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);
  const summary = { total: 0, open: 0, inProgress: 0, resolved: 0, closed: 0 };
  for (const row of counts) {
    summary.total += row.count;
    if (row._id === 'Open') summary.open = row.count;
    else if (row._id === 'In Progress') summary.inProgress = row.count;
    else if (row._id === 'Resolved') summary.resolved = row.count;
    else if (row._id === 'Closed') summary.closed = row.count;
  }

  return Response.json({
    success: true,
    issues: serialize(filtered),
    summary,
  });
}
