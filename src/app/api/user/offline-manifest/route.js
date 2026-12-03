import { getMasterSettings } from '@/lib/admin/data';
import mongoose from 'mongoose';
import dbConnect from '@/lib/db';
import { requireAuth } from '@/lib/authMiddleware';
import Content from '@/models/Content';
import { viewerCatalogQuery } from '@/lib/seriesFilter';
import Episode from '@/models/Episode';
import Subscription from '@/models/Subscription';
import { publishedMovieLanguages } from '@/lib/admin/movie-media';

const fail = (message, status) => Response.json({ success: false, message }, { status });
// Authorizes one downloadable MP4 variant. A manifest is not a completed download.
export async function POST(request) {
  const auth = await requireAuth(request);
  if (auth.error) return auth.error;
  if (!auth.user?.userId || auth.user.adminId) return fail('Sign in to download.', 403);
  try {
    const { contentId, episodeId, language, quality } = await request.json();
    if (!mongoose.isObjectIdOrHexString(contentId) || (episodeId && !mongoose.isObjectIdOrHexString(episodeId))) return fail('Invalid content.', 400);
    await dbConnect();
    const content = await Content.findOne(await viewerCatalogQuery({ _id: contentId, isActive: true, isDeleted: { $ne: true } })).lean();
    if (!content) return fail('Content unavailable.', 404);
    const episode = episodeId ? await Episode.findOne({ _id: episodeId, seriesId: contentId, status: 'Published', isActive: true, isDeleted: { $ne: true } }).lean() : null;
    if (episodeId && !episode) return fail('Episode unavailable.', 404);
    if (content.type === 'series' && !episode) return fail('Select an episode.', 400);
    if (episode ? !episode.isDownloadable : !content.isDownloadable) return fail('Downloads are disabled for this title.', 403);
    const now = new Date();
    const free = episode ? episode.isFree : content.pricing === 'free';
    const subscription = free ? null : await Subscription.findOne({ userId: auth.user.userId, status: { $in: ['active', 'cancelled'] }, endDate: { $gt: now } }).sort({ endDate: -1 }).lean();
    if (!free && !subscription?.featuresSnapshot?.offlineDownloads) return fail('Your plan does not include offline downloads.', 403);
    const settings = await getMasterSettings();
    const qualityRanks = ['360p', '480p', '720p', '1080p', '4K'];
    if (subscription && qualityRanks.indexOf(quality) > qualityRanks.indexOf(subscription.featuresSnapshot.videoQuality)) return fail('This quality is not included in your plan.', 403);
    const variants = episode ? episode.languages : await publishedMovieLanguages(content, true);
    const variant = variants?.find(v => v.language === language);
    const file = variant?.videoFiles?.find(f => f.quality === quality);
    if (!file?.videoUrl) return fail('Selected video is unavailable.', 404);
    const url = new URL(file.videoUrl, process.env.CDN_URL || process.env.CLOUDFRONT_URL || request.url);
    if (!/\.(mp4|mkv|mov|webm|m4v|avi|3gp|ts)$/i.test(url.pathname)) return fail('This title does not have a downloadable video version.', 409);
    if (!['https:', 'http:'].includes(url.protocol)) return fail('Invalid video URL.', 422);
    const expiry = Math.min(now.getTime() + 7 * 86400000, subscription ? new Date(subscription.endDate).getTime() : Infinity);
    return Response.json({ success: true, download: { contentId, episodeId: episodeId || '', language, quality, videoUrl: url.href,
      expiresAt: new Date(expiry).toISOString(), fileSize: file.fileSize || 0,
      subtitles: content.subtitlesEnabled === false || settings.player?.enableSubtitles === false ? [] : (variant.subtitles || (variant.subtitleFile ? [{ subtitleLanguage: language, url: variant.subtitleFile }] : []))
    } }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch { return fail('Could not prepare download.', 500); }
}
