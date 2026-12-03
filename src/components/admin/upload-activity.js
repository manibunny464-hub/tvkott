const terminal = new Set(["completed", "failed", "cancelled", "interrupted"]);
const inFlight = new Set(["uploading", "verifying", "cancelling"]);
const languageNames = new Intl.DisplayNames(["en"], { type: "language", fallback: "code" });

export function uploadLanguageName(code, languages = []) {
  const configured = languages.find((language) => language.code === code)?.englishName;
  if (configured) return configured;
  try {
    return /^[a-z]{2,3}(?:[-_][a-z0-9]{2,8})*$/i.test(code) ? languageNames.of(code.replaceAll("_", "-")) : code;
  } catch {
    return code;
  }
}

export const uploadIsFinished = (status) => terminal.has(status);

export const uploadStatusLabel = {
  uploading: "Uploading", verifying: "Verifying", paused: "Paused",
  completed: "Completed", failed: "Failed", cancelled: "Cancelled",
  interrupted: "Interrupted", cancelling: "Cancelling",
};

export function restoreUploadActivity(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.filter((row) => row && typeof row.id === "string" && Object.hasOwn(uploadStatusLabel, row.status))
    .map((row) => inFlight.has(row.status) ? { ...row, status: "interrupted" } : row);
}

export function updateUploadActivity(rows, id, fields) {
  const previous = rows.find((row) => row.id === id);
  const row = { ...previous, ...fields, id };
  const next = previous ? rows.map((entry) => entry.id === id ? row : entry) : [row, ...rows];
  const history = next.filter((entry) => uploadIsFinished(entry.status)).slice(0, 30);
  return next.filter((entry) => !uploadIsFinished(entry.status) || history.includes(entry));
}

export function uploadSummary(rows) {
  const count = (statuses) => rows.filter(({ status }) => statuses.includes(status)).length;
  const active = count(["uploading", "verifying", "cancelling"]);
  const paused = count(["paused"]);
  const attention = count(["failed", "interrupted"]);
  return [active && `${active} in progress`, paused && `${paused} paused`, attention && `${attention} need attention`]
    .filter(Boolean).join(" · ");
}

export function movieUploadLink(movieId, language, quality) {
  const step = quality === "subtitle" ? "subtitles" : "media";
  return `/admin/movies/${encodeURIComponent(movieId)}/edit?${new URLSearchParams({ step, uploadLanguage: language, uploadQuality: quality })}`;
}

export function episodeUploadLink({ seriesId, seasonId, episodeId, language, quality, bulk }) {
  const query = new URLSearchParams({ section: bulk ? "bulk" : "episodes", seasonId, uploadLanguage: language, uploadQuality: quality });
  if (episodeId) query.set("uploadEpisode", episodeId);
  return `/admin/series/${encodeURIComponent(seriesId)}/edit?${query}`;
}
