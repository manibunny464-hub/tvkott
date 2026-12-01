import mongoose from 'mongoose';
import dbConnect from '@/lib/db';
import { requireAuth } from '@/lib/authMiddleware';
import Content from '@/models/Content';
import Episode from '@/models/Episode';
import PlaybackIssue from '@/models/PlaybackIssue';

export async function POST(request) {
  const auth = await requireAuth(request);
  if (auth.error) return auth.error;
  if (!auth.user?.userId || auth.user.adminId) {
    return Response.json(
      { success: false, message: 'User session is required' },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const issueType = String(body.issueType || '').trim();
    const description = String(body.description || '').trim();
    const rawContentId = String(body.contentId || '').trim();
    const rawEpisodeId = String(body.episodeId || '').trim();
    const language = String(body.language || '').trim();
    const quality = String(body.quality || '').trim();
    const positionSeconds = Number(body.positionSeconds) || 0;

    if (!issueType) {
      return Response.json(
        { success: false, message: 'issueType is required' },
        { status: 400 }
      );
    }

    await dbConnect();

    let matchedContent = null;
    if (rawContentId && mongoose.isValidObjectId(rawContentId)) {
      matchedContent = await Content.findById(rawContentId)
        .select('_id title type')
        .lean();
    }

    let matchedEpisode = null;
    if (rawEpisodeId && mongoose.isValidObjectId(rawEpisodeId)) {
      matchedEpisode = await Episode.findById(rawEpisodeId)
        .select('_id title episodeNumber seriesId')
        .lean();
      if (!matchedContent && matchedEpisode?.seriesId) {
        matchedContent = await Content.findById(matchedEpisode.seriesId)
          .select('_id title type')
          .lean();
      }
    }

    const contentTitle =
      matchedContent?.title || String(body.contentTitle || '').trim();

    const issue = await PlaybackIssue.create({
      userId: auth.user.userId,
      contentId: matchedContent?._id || null,
      episodeId: matchedEpisode?._id || null,
      contentTitle,
      issueType,
      description,
      language,
      quality,
      positionSeconds: Math.max(0, Math.round(positionSeconds)),
      status: 'Open',
    });

    return Response.json({
      success: true,
      message: 'Issue reported successfully',
      issue: {
        id: issue._id.toString(),
        contentId: issue.contentId ? issue.contentId.toString() : null,
        contentTitle: issue.contentTitle,
        issueType: issue.issueType,
        status: issue.status,
      },
    });
  } catch (error) {
    console.error('[report-issue] Error:', error);
    return Response.json(
      { success: false, message: 'Failed to submit issue' },
      { status: 500 }
    );
  }
}
