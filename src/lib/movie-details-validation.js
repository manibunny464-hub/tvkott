export function movieReleaseYearError(value) {
  if (value === undefined || value === null || value === '') return '';
  return /^[1-9]\d{3}$/.test(String(value)) ? '' : 'Enter a four-digit release year.';
}
