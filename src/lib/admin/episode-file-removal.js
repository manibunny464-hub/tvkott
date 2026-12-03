// Match the saved URL the admin confirmed, so a stale editor cannot remove
// a newer upload in the same language and quality slot.
export function episodeFileRemoval(episode, input) {
  const { kind, language, quality, url } = input;
  if (typeof url !== 'string' || !url) return null;
  if (kind === 'thumbnail' && !language) {
    return episode.thumbnailUrl === url ? { thumbnailUrl: '' } : null;
  }
  const index = (episode.languages || []).findIndex((row) => row.language === language);
  if (index < 0) return null;
  const row = episode.languages[index];
  const languages = [...episode.languages];
  if (kind === 'video') {
    const files = row.videoFiles || [];
    const file = files.findIndex((item) => item.quality === quality && item.videoUrl === url);
    if (file < 0) return null;
    languages[index] = { ...row, videoFiles: files.filter((_, i) => i !== file) };
  } else {
    const field = { subtitle: 'subtitleFile', audio: 'audioFile', thumbnail: 'thumbnailUrl' }[kind];
    if (!field || row[field] !== url) return null;
    languages[index] = { ...row, [field]: '' };
  }
  return { languages };
}
