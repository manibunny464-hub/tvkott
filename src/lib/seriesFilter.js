import dbConnect from '@/lib/db';
import Season from '@/models/Season';
import Episode from '@/models/Episode';
import Content from '@/models/Content';
import { catalogWithMedia, episodeHasVideo } from './catalog-media-rules';

export async function viewerCatalogQuery(filter, seriesIds) {
  return catalogWithMedia(filter, seriesIds ?? (filter.type === 'movie' ? [] : await getValidSeriesIds()));
}

/**
 * A series needs a viewer-ready episode and video on every non-deleted episode in its catalog.
 *
 * @param {string[]} [preferredLangs] Optional array of preferred languages to filter by
 * @returns {Promise<string[]>} Array of valid series content IDs
 */
export async function getValidSeriesIds(preferredLangs = [], seriesId) {
  await dbConnect();

  const seasons = await Season.find({
    isDeleted: { $ne: true }, ...(seriesId ? { seriesId } : {}),
  }, { _id: 1, seriesId: 1, isActive: 1 }).lean();
  const seasonIds = seasons.map((season) => season._id);
  const activeSeasonIds = seasons.filter((season) => season.isActive !== false).map((season) => season._id);
  if (!activeSeasonIds.length) return [];
  const seasonSeriesIds = [...new Set(seasons.map((season) => String(season.seriesId)))];
  const incomplete = await Episode.distinct('seriesId', {
    seasonId: { $in: seasonIds }, isDeleted: { $ne: true }, $nor: [episodeHasVideo],
  });

  const episodeQuery = {
    seriesId: { $in: seasonSeriesIds, $nin: incomplete },
    seasonId: { $in: activeSeasonIds },
    isDeleted: { $ne: true },
    isActive: { $ne: false },
    status: { $nin: ['Draft', 'Scheduled', 'Inactive'] },
    $and: [episodeHasVideo],
  };

  const languageMatch = Array.isArray(preferredLangs) && preferredLangs.length ? {
    $or: [
      { 'languages.language': { $in: preferredLangs } },
      { language: { $in: preferredLangs } },
    ],
  } : {};

  // Find series IDs that have at least 1 non-deleted, active, published episode
  let validSeriesObjectIds = await Episode.distinct('seriesId', { ...episodeQuery, ...languageMatch });

  // If specific language was requested but episode records don't have language specified,
  // verify whether the parent Content has the requested language and has published episodes
  if (Array.isArray(preferredLangs) && preferredLangs.length > 0 && validSeriesObjectIds.length === 0) {
    const seriesWithLang = await Content.distinct('_id', {
      _id: { $in: seasonSeriesIds },
      $or: [
        { language: { $in: preferredLangs } },
        { languages: { $in: preferredLangs } },
      ],
      isActive: true,
      isDeleted: { $ne: true },
    });
    if (seriesWithLang.length > 0) {
      validSeriesObjectIds = await Episode.distinct('seriesId', {
        ...episodeQuery,
        seriesId: { $in: seriesWithLang, $nin: incomplete },
      });
    }
  }

  return validSeriesObjectIds.map((id) => id.toString());
}

export async function viewerSeriesHasVideos(seriesId) {
  if (!/^[a-f0-9]{24}$/i.test(String(seriesId || ''))) return false;
  const series = await Content.exists({ _id: seriesId, type: 'series', isActive: true, isDeleted: { $ne: true } });
  return Boolean(series) && (await getValidSeriesIds([], seriesId)).length > 0;
}
