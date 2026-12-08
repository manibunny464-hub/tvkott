import { viewerCatalogQuery } from '@/lib/seriesFilter';
import Language from '@/models/Language';
import dbConnect from '@/lib/db';
import SeasonTrailer from '@/models/SeasonTrailer';
import Content from '@/models/Content';
import Season from '@/models/Season';
import { getUserPreferredLanguages } from '@/lib/userLanguages';
import { getMasterSettings } from '@/lib/admin/data';
import { trailerPlaybackUrl } from '@/lib/trailer-playback';
import { movieTrailerVariants } from '@/lib/movie-trailer-variants';

function resolveUrl(raw) {
  if (!raw) return null;
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  const base = (process.env.CDN_URL || process.env.CLOUDFRONT_URL || '').replace(/\/$/, '');
  if (base) return `${base}/${raw}`;
  return `https://${process.env.S3_BUCKET_NAME}.s3.${process.env.AWS_REGION}.amazonaws.com/${raw}`;
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const page = Math.max(parseInt(searchParams.get('page')) || 1, 1);
    const limit = Math.max(1, Math.min(parseInt(searchParams.get('limit')) || 10, 50));
    const skip = (page - 1) * limit;

    const preferredLangs = await getUserPreferredLanguages(request);

    await dbConnect();

    const seriesFilter = { type: 'series', isDeleted: { $ne: true } };
    const [seriesIds, playableSeriesIds] = await Promise.all([
      Content.distinct('_id', seriesFilter),
      viewerCatalogQuery({ ...seriesFilter, isActive: true }).then((query) => Content.distinct('_id', query)),
    ]);
    const playableSeries = new Set(playableSeriesIds.map(String));

    const trailerQuery = {
      seriesId: { $in: seriesIds },
      isActive: true,
      $or: [
        { videoUrl: { $type: "string", $ne: "" } },
        { "languages.0": { $exists: true } }
      ]
    };
    if (preferredLangs.length) {
      const languages = await Language.find({ englishName: { $in: preferredLangs } }).select('code').lean();
      trailerQuery.language = { $in: [null, ...languages.map(({ code }) => code)] };
    }

    const [trailers, movies] = await Promise.all([
      SeasonTrailer.find(trailerQuery)
        .populate({ path: 'seriesId', select: 'title posterUrl bannerUrl thumbnailUrl genres ageRating description releaseYear type cast' })
        .populate({ path: 'seasonId', select: 'seasonNumber title poster' })
        .sort({ createdAt: -1, _id: -1 })
        .lean(),
      Content.find({ type: 'movie', isDeleted: { $ne: true } })
        .select('title posterUrl bannerUrl thumbnailUrl genres ageRating description releaseYear type createdAt isActive isComingSoon trailerUrl videoUrl +primaryLanguage +publishedMovie +localizations +inactiveMovieLanguages').lean(),
    ]);

    const resolvedTrailers = trailers.map((t) => {
      // Fallback for older documents that stored video in languages array
      let videoUrl = t.videoUrl;
      if (!videoUrl && Array.isArray(t.languages) && t.languages.length > 0) {
        const firstLang = t.languages[0];
        if (Array.isArray(firstLang.files) && firstLang.files.length > 0) {
          videoUrl = firstLang.files[0].videoUrl;
        }
      }

      if (!videoUrl || !t.seriesId) return null;

      return {
        _id: t._id,
        hasFullMovie: playableSeries.has(String(t.seriesId._id)),
        createdAt: t.createdAt,
        badge: t.createdAt && new Date(t.createdAt).getTime() > Date.now() - 14 * 86400000 ? 'NEW' : '',
        eyebrow: (Array.isArray(t.seriesId?.cast) ? t.seriesId.cast[0]?.name : t.seriesId?.cast?.actors?.[0]?.name) || '',
        videoUrl: resolveUrl(videoUrl),
        ...(t.language ? { language: t.language } : {}),
        series: t.seriesId ? {
          _id: t.seriesId._id,
          type: t.seriesId.type,
          title: t.seriesId.title,
          poster: resolveUrl(t.seriesId.posterUrl),
          banner: resolveUrl(t.seriesId.bannerUrl),
          thumbnail: resolveUrl(t.seriesId.thumbnailUrl),
          genres: t.seriesId.genres,
          ageRating: t.seriesId.ageRating || '',
          description: t.seriesId.description || '',
          releaseYear: t.seriesId.releaseYear
        } : null,
        season: t.seasonId ? {
          _id: t.seasonId._id,
          seasonNumber: t.seasonId.seasonNumber,
          title: t.seasonId.title,
          poster: resolveUrl(t.seasonId.poster)
        } : null
      };
    }).filter(Boolean);

    const languageRows = await Language.find({ isActive: true }).select('code englishName').lean();
    const preferredCodes = preferredLangs.length
      ? new Set(languageRows.filter(l => preferredLangs.includes(l.englishName)).map(l => l.code)) : null;
    for (const movie of movies) {
      const variants = movieTrailerVariants(movie);
      const available = variants.filter(v => v.language &&
        !movie.inactiveMovieLanguages?.includes(v.language) &&
        (!preferredCodes || preferredCodes.has(v.language)) &&
        v.trailerUrl);
      const variant = available.find(v => v.language === movie.primaryLanguage) ?? available[0];
      if (!variant) continue;
      const published = movie.publishedMovie?.find(row => row.language === variant.language);
      resolvedTrailers.push({
        _id: movie._id, language: variant.language, createdAt: movie.createdAt,
        videoUrl: resolveUrl(variant.trailerUrl),
        // Availability is independent of subscription access. Never expose media keys.
        hasFullMovie: Boolean(movie.isActive && !movie.isComingSoon && (movie.publishedMovie != null
          ? (published?.files || []).some(file =>
              typeof file.bucket === 'string' && file.bucket.trim() &&
              typeof file.key === 'string' && file.key.trim())
          : typeof movie.videoUrl === 'string' && movie.videoUrl.trim().length > 0)),
        series: { _id: movie._id, type: 'movie', title: variant.title || movie.title,
          poster: resolveUrl(variant.posterUrl || movie.posterUrl),
          banner: resolveUrl(movie.bannerUrl), thumbnail: resolveUrl(movie.thumbnailUrl),
          genres: movie.genres, ageRating: movie.ageRating || '',
          description: variant.description || movie.description || '', releaseYear: movie.releaseYear },
        season: null,
      });
    }
    resolvedTrailers.sort((a, b) => (new Date(b.createdAt).getTime() || 0) -
      (new Date(a.createdAt).getTime() || 0) || String(b._id).localeCompare(String(a._id)));
    const { storage } = await getMasterSettings();
    const playableTrailers = (await Promise.all(resolvedTrailers.map(async trailer => {
      const videoUrl = await trailerPlaybackUrl(trailer.videoUrl, storage);
      return videoUrl ? { ...trailer, videoUrl } : null;
    }))).filter(Boolean);
    const totalPages = Math.ceil(playableTrailers.length / limit);

    return Response.json({ success: true, trailers: playableTrailers.slice(skip, skip + limit), page, totalPages },
      { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    console.error('[public API/trailers] GET error:', err);
    return Response.json(
      { success: false, message: 'Failed to fetch trailers' },
      { status: 500 }
    );
  }
}

