import { timingSafeEqual } from 'node:crypto';
import dbConnect from '@/lib/db';
import { processEpisodeVideoCleanup } from '@/lib/admin/episode-video-cleanup';

export const maxDuration = 60;

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ success: false }, { status: 503 });
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(request.headers.get('authorization') || '');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return Response.json({ success: false }, { status: 401 });
  }
  await dbConnect();
  await processEpisodeVideoCleanup();
  return Response.json({ success: true });
}
