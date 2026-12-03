const qualities = ['2160p', '1080p', '720p', '480p', '360p'];

function populated(paths) {
  return paths.map((path) => ({ [path]: { $regex: '\\S' } }));
}

export const episodeHasVideo = {
  $or: populated([
    'languages.videoFiles.videoUrl', 'videoUrl', 'hlsMasterUrl', 'hlsManifestUrl',
    'videoKey_HD', 'videoKey_SD', ...qualities.map((quality) => `videoUrls.${quality}`),
  ]),
};

export const movieHasVideo = {
  $or: [
    ...populated(['publishedMovie.files.key']),
    {
      publishedMovie: { $exists: false },
      $or: populated(['videoUrl', 'hlsMasterUrl', 'hlsManifestUrl', ...qualities.map((quality) => `videoUrls.${quality}`)]),
    },
  ],
};

export function catalogWithMedia(filter, seriesIds) {
  if (filter.type === 'movie') return { $and: [filter, movieHasVideo] };
  if (filter.type === 'series') return { $and: [filter, { _id: { $in: seriesIds } }] };
  return { $and: [filter, { $or: [
    { type: 'movie', ...movieHasVideo },
    { type: 'series', _id: { $in: seriesIds } },
    { type: { $nin: ['movie', 'series'] } },
  ] }] };
}
