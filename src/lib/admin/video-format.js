const videoTypes = new Map(Object.entries({
  mp4: 'video/mp4',
  m4v: 'video/x-m4v',
  mov: 'video/quicktime',
  qt: 'video/quicktime',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
  avi: 'video/x-msvideo',
  mpg: 'video/mpeg',
  mpeg: 'video/mpeg',
  m2v: 'video/mpeg',
  ts: 'video/mp2t',
  m2ts: 'video/mp2t',
  mts: 'video/mp2t',
  vob: 'video/dvd',
  wmv: 'video/x-ms-wmv',
  asf: 'video/x-ms-asf',
  flv: 'video/x-flv',
  ogv: 'video/ogg',
  '3gp': 'video/3gpp',
  '3g2': 'video/3gpp2',
  mxf: 'video/mxf',
  dv: 'video/dv',
  rm: 'video/vnd.rn-realvideo',
  rmvb: 'video/vnd.rn-realvideo',
}));

export const videoFileAccept = ['video/*', ...Array.from(videoTypes.keys(), (ext) => `.${ext}`)].join(',');

export function videoFileExtension(name) {
  return typeof name === 'string' ? name.match(/\.([a-z0-9]{1,12})$/i)?.[1].toLowerCase() || '' : '';
}

export function videoContentType(name, type) {
  return videoTypes.get(videoFileExtension(name)) ||
    (typeof type === 'string' && /^video\/[a-z0-9][a-z0-9.+-]{0,126}$/i.test(type) ? type.toLowerCase() : '');
}
