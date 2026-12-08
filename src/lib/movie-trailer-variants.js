export function movieTrailerVariants(movie) {
  const variants = new Map((movie.publishedMovie || []).map((row) => [row.language, row]));
  for (const row of movie.localizations || []) {
    const published = variants.get(row.language);
    variants.set(row.language, { ...published, ...row, trailerUrl: row.trailerUrl ?? published?.trailerUrl });
  }
  if (movie.primaryLanguage && movie.publishedMovie == null) {
    const row = variants.get(movie.primaryLanguage);
    variants.set(movie.primaryLanguage, { ...row, language: movie.primaryLanguage, trailerUrl: row?.trailerUrl ?? movie.trailerUrl });
  }
  return [...variants.values()];
}
