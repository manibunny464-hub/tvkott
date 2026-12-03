import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
import * as activity from '../../src/components/admin/upload-activity.js';
import { createPreviewCache } from '../../src/components/admin/movie-preview-cache.js';
import { episodeFileRemoval } from '../../src/lib/admin/episode-file-removal.js';
import { episodeVideoStorage, recordMediaKeys } from '../../src/lib/admin/episode-video-keys.js';

const source = (file) => readFileSync(new URL(`../../src/components/admin/${file}`, import.meta.url), 'utf8');

function runtime() {
  const listeners = new Map();
  const storage = new Map();
  const navigation = [];
  const cleanups = [];
  globalThis.window = {
    location: { origin: 'https://example.test' },
    addEventListener: (name, listener) => listeners.set(name, listener),
    removeEventListener: (name) => listeners.delete(name),
  };
  globalThis.sessionStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  };
  const hooks = {
    useState(value) { return [value, () => {}]; },
    useRef(current) { return { current }; },
    useEffect(work) { const cleanup = work(); if (cleanup) cleanups.push(cleanup); },
    useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot(); },
  };
  const jsx = (type, props) => ({ type, props });
  function load(code, dependencies = {}, overrides = {}) {
    const compiled = ts.transpileModule(code, {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const exports = {};
    const resolve = (name) => ({
      react: { ...hooks, ...overrides },
      'react/jsx-runtime': { jsx, jsxs: jsx },
      'next/link': 'link',
      'next/navigation': { usePathname: () => '/admin/movies', useRouter: () => ({ push: (href) => navigation.push(href) }) },
      './upload-activity': activity,
      ...dependencies,
    })[name] ?? {};
    new Function('require', 'exports', compiled)(resolve, exports);
    return exports;
  }
  const reload = () => load(source('background-uploads.js'));
  return { reload, load, listeners, navigation, cleanups };
}

function elements(tree, matches) {
  if (Array.isArray(tree)) return tree.flatMap((node) => elements(node, matches));
  if (!tree?.props) return [];
  return [...(matches(tree) ? [tree] : []), ...elements(tree.props.children, matches)];
}

test('summaries count individual uploads across movies and seasons', () => {
  assert.equal(activity.uploadSummary([
    { status: 'uploading' }, { status: 'verifying' }, { status: 'paused' },
    { status: 'failed' }, { status: 'interrupted' }, { status: 'completed' }, { status: 'cancelled' },
  ]), '2 in progress · 1 paused · 2 need attention');
  assert.equal(activity.uploadSummary([{ status: 'completed' }]), '');
});

test('Telugu displays consistently before and after the language list loads', () => {
  assert.equal(activity.uploadLanguageName('te'), 'Telugu');
  assert.equal(activity.uploadLanguageName('te', [{ code: 'te', englishName: 'Telugu' }]), 'Telugu');
  assert.equal(activity.uploadLanguageName('Custom Language'), 'Custom Language');
});

test('episode file deletion matches the confirmed URL and leaves other qualities and languages intact', () => {
  const te = {
    language: 'te', subtitleFile: 'subtitles/te.vtt', audioFile: 'episodes/audio.mp3',
    videoFiles: [{ quality: '720p', videoUrl: 'episodes/te720.mov' }, { quality: '1080p', videoUrl: 'episodes/te1080.mov' }],
  };
  const en = { language: 'en', videoFiles: [{ quality: '720p', videoUrl: 'episodes/en720.mov' }] };
  const episode = { thumbnailUrl: 'episode-thumbnails/cover.jpg', languages: [te, en] };
  assert.equal(episodeFileRemoval(episode, { kind: 'video', language: 'te', quality: '720p', url: 'episodes/stale.mov' }), null);
  const patch = episodeFileRemoval(episode, { kind: 'video', language: 'te', quality: '720p', url: te.videoFiles[0].videoUrl });
  assert.deepEqual(patch.languages[0].videoFiles, [te.videoFiles[1]]);
  assert.equal(patch.languages[1], en);
  assert.equal(episodeFileRemoval(episode, { kind: 'subtitle', language: 'te', url: te.subtitleFile }).languages[0].subtitleFile, '');
  assert.equal(episodeFileRemoval(episode, { kind: 'audio', language: 'te', url: te.audioFile }).languages[0].audioFile, '');
  assert.deepEqual(episodeFileRemoval(episode, { kind: 'thumbnail', url: episode.thumbnailUrl }), { thumbnailUrl: '' });
  const storage = episodeVideoStorage({ bucket: 'test-bucket', region: 'ap-south-1' }, {});
  const before = recordMediaKeys([episode], storage);
  const retained = recordMediaKeys([{ ...episode, ...patch }], storage);
  assert.deepEqual([...before].filter((key) => !retained.has(key)), ['episodes/te720.mov']);
});

test('preview switches share a signing request and refresh expired URLs', async (t) => {
  let now = 1000;
  t.mock.method(Date, 'now', () => now);
  const cache = createPreviewCache();
  let calls = 0;
  const load = async () => { calls++; return ['720p', '2160p']; };
  const first = cache('movie:assets', load, 5000);
  assert.equal(cache('movie:assets', load, 5000), first);
  assert.deepEqual(await first, ['720p', '2160p']);
  assert.equal(calls, 1);
  now += 5001;
  assert.notEqual(cache('movie:assets', load, 5000), first);
  await cache('movie:assets', load, 5000);
  assert.equal(calls, 2);
});

test('preview repairs transient errors and does not reuse a replaced subtitle', async () => {
  const cache = createPreviewCache();
  await assert.rejects(cache('movie:te:en:one', async () => { throw new Error('offline'); }, 5000), /offline/);
  assert.equal(await cache('movie:te:en:one', async () => 'old captions', 5000), 'old captions');
  assert.equal(await cache('movie:te:en:two', async () => 'new captions', 5000), 'new captions');
});

test('the browser reports confirmed S3 deletion and the actual failure reason separately', async (t) => {
  const { load, reload } = runtime();
  const { logMovieCleanup } = load(source('movie-quality-uploads.jsx') + '\nexport { logMovieCleanup };',
    { './background-uploads': reload() });
  const info = t.mock.method(console, 'info', () => {});
  const error = t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async () => Response.json({ cleanup: [
    { id: 'one', outcome: 'removed' }, { id: 'two', outcome: 'failed', reason: 'AccessDenied' },
  ] }));
  await logMovieCleanup('movie', ['one', 'two'], { quality: '480p' });
  assert.ok(info.mock.calls.some(({ arguments: args }) => args[0] === 'deleted from s3'));
  assert.ok(error.mock.calls.some(({ arguments: args }) =>
    args[0] === 's3 deletion failed — retry queued' && args[1]?.reason === 'AccessDenied'));
});

test('movie, subtitle, episode, and bulk links encode the correct target', () => {
  const movie = new URL(activity.movieUploadLink('one', 'te', '2160p'), 'https://example.test');
  assert.equal(movie.pathname, '/admin/movies/one/edit');
  assert.deepEqual(Object.fromEntries(movie.searchParams), { step: 'media', uploadLanguage: 'te', uploadQuality: '2160p' });
  assert.match(activity.movieUploadLink('two', 'en', 'subtitle'), /step=subtitles/);
  const target = { seriesId: 'series', seasonId: 'season2', episodeId: 'episode7', language: 'English & Telugu', quality: '720p' };
  const episode = new URL(activity.episodeUploadLink(target), 'https://example.test');
  assert.equal(episode.pathname, '/admin/series/series/edit');
  assert.deepEqual(Object.fromEntries(episode.searchParams), {
    section: 'episodes', seasonId: 'season2', uploadEpisode: 'episode7', uploadLanguage: 'English & Telugu', uploadQuality: '720p',
  });
  assert.match(activity.episodeUploadLink({ ...target, bulk: true }), /section=bulk/);
});

test('history survives reload without replaying paused or interrupted transfers', () => {
  const { reload } = runtime();
  const bg = reload();
  for (const status of Object.keys(activity.uploadStatusLabel)) {
    bg.setUploadActivity(status, { status, name: `${status}.mp4`, href: '/admin/movies/one/edit' }, { resume() {} });
  }
  bg.retargetUploads('unrelated', () => '/untouched');
  const restored = reload();
  restored.restoreUploads();
  const statuses = Object.fromEntries(restored.uploadActivity.getSnapshot().map((row) => [row.id, row.status]));
  assert.deepEqual(statuses, {
    uploading: 'interrupted', verifying: 'interrupted', paused: 'paused', completed: 'completed',
    failed: 'failed', cancelled: 'cancelled', interrupted: 'interrupted', cancelling: 'interrupted',
  });
  assert.deepEqual(restored.uploadActions('paused'), {});
  assert.equal(restored.findResumableUpload('/admin/movies/one/edit', 'paused.mp4'), 'paused');
  assert.equal(restored.findResumableUpload('/admin/movies/two/edit', 'paused.mp4'), undefined);
  restored.dismissUpload('completed');
  const afterDismissal = reload();
  afterDismissal.restoreUploads();
  assert.ok(!afterDismissal.uploadActivity.getSnapshot().some(({ id }) => id === 'completed'));
});

test('episode draft media survives refresh and history links follow an episode after Save', () => {
  const { reload } = runtime();
  const bg = reload();
  const [, setEdits] = bg.useUploadField('episode-a', 'media', {}, true);
  setEdits({ video: 'https://example.test/video' });
  bg.setUploadActivity('one', { scope: 'episode-a', status: 'completed', href: '/admin/episodes?uploadEpisode=new' });
  bg.setUploadActivity('two', { scope: 'episode-b', status: 'completed', href: '/admin/episodes?uploadEpisode=new' });
  bg.retargetUploads('episode-a', (href) => href.replace('new', 'saved'));
  const restored = reload();
  restored.restoreUploads();
  assert.match(restored.uploadActivity.getSnapshot().find(({ id }) => id === 'one').href, /saved/);
  assert.match(restored.uploadActivity.getSnapshot().find(({ id }) => id === 'two').href, /new/);
  restored.useUploadField('episode-a', 'media', {}, true);
  assert.deepEqual(restored.useUploadField('episode-a', 'media', {}, true)[0], { video: 'https://example.test/video' });
  assert.deepEqual(restored.useUploadField('episode-b', 'media', {}, true)[0], {});
});

test('the panel groups titles and shows the right commands without interrupting another upload', () => {
  const { load, reload, navigation } = runtime();
  const bg = reload();
  const movie = activity.movieUploadLink('one', 'te', '2160p');
  const episode = activity.episodeUploadLink({ seriesId: 'series', seasonId: 's2', episodeId: 'e3', language: 'en', quality: '720p' });
  const add = (id, status, group, title, href, actions) =>
    bg.setUploadActivity(id, { group, title, href, name: id, status, percent: 46 }, actions);
  add('4K', 'uploading', 'movie:one', 'Movie One', movie, {
    pause: () => bg.setUploadActivity('4K', { status: 'paused' }),
    resume: () => bg.setUploadActivity('4K', { status: 'uploading' }),
    cancel: () => bg.setUploadActivity('4K', { status: 'cancelled' }),
  });
  add('1080p', 'completed', 'movie:one', 'Movie One', movie);
  add('Episode 3', 'uploading', 'series:series', 'Series Two', episode);
  add('Failed upload', 'failed', 'movie:two', 'Movie Two', movie, {
    retry: () => bg.setUploadActivity('Failed upload', { status: 'uploading' }),
  });
  const { default: Panel } = load(source('admin-upload-status.jsx'), { './background-uploads': bg }, { useState: () => [true, () => {}] });
  const button = (label) => elements(Panel(), (node) => node.type === 'button' && node.props.children === label)[0];
  const titles = elements(Panel(), (node) => node.type === 'h3').map((node) => node.props.children);
  assert.deepEqual(titles.sort(), ['Movie One', 'Movie Two', 'Series Two']);
  assert.equal(elements(Panel(), (node) => node.type === 'progress').length, 2);
  button('Pause').props.onClick();
  assert.ok(button('Resume'));
  button('Resume').props.onClick();
  button('Cancel').props.onClick();
  assert.equal(bg.uploadActivity.getSnapshot().find(({ id }) => id === 'Episode 3').status, 'uploading');
  button('Retry').props.onClick();
  assert.equal(bg.uploadActivity.getSnapshot().find(({ id }) => id === 'Failed upload').status, 'uploading');
  const link = elements(Panel(), (node) => node.type === 'link' && node.props.children === 'Episode 3')[0];
  link.props.onNavigate({ preventDefault() {} });
  const destination = new URL(navigation[0], 'https://example.test');
  assert.equal(destination.searchParams.get('uploadEpisode'), 'e3');
  assert.ok(destination.searchParams.get('uploadFocus'));
  assert.equal(bg.uploadActivity.getSnapshot().find(({ id }) => id === '1080p').status, 'completed');
});

test('history limits finished rows while keeping all active uploads', () => {
  let rows = [];
  for (let index = 0; index < 40; index++) rows = activity.updateUploadActivity(rows, String(index), { status: 'completed' });
  rows = activity.updateUploadActivity(rows, 'active', { status: 'uploading' });
  rows = activity.updateUploadActivity(rows, 'paused', { status: 'paused' });
  assert.equal(rows.length, 32);
  assert.ok(rows.some(({ id }) => id === 'active'));
  assert.ok(rows.some(({ id }) => id === 'paused'));
});

async function waitFor(predicate) {
  for (let attempt = 0; attempt < 150; attempt++) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail('Transfer did not reach the expected state');
}

test('a movie transfer resumes the same row, verifies once, and survives the editor unmounting', async (t) => {
  const { reload, load, cleanups, listeners } = runtime();
  const bg = reload();
  const { MovieQualityRow, useMovieUploadEntries } = load(
    source('movie-quality-uploads.jsx') + '\nexport { MovieQualityRow };',
    { './background-uploads': bg, '@/lib/admin/video-format': { videoContentType: () => 'video/mp4' } },
  );
  const asset = { name: 'movie.mp4', size: 4, duration: 32 };
  const transfers = [];
  const requests = [];
  let finishVerification;
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const body = JSON.parse(options.body);
    requests.push(body.mediaAction);
    if (body.mediaAction === 'start') return Response.json({ success: true, partSize: 4, completedParts: [] });
    if (body.mediaAction === 'sign') return Response.json({ success: true, url: 'https://example.test/part' });
    return new Promise((resolve) => { finishVerification = () => resolve(Response.json({ success: true, asset })); });
  });
  const originalXhr = globalThis.XMLHttpRequest;
  globalThis.XMLHttpRequest = class {
    upload = {};
    open() {}
    send() { transfers.push(this); }
    abort() { this.onabort(); this.onloadend?.(); }
    finish() { this.status = 200; this.onload(); this.onloadend?.(); }
  };
  t.after(() => { globalThis.XMLHttpRequest = originalXhr; });
  const props = { movieId: 'movie', title: 'Movie', language: 'te', quality: '2160p', readDuration: async () => 32, onPreview() {} };
  const file = new File(['data'], asset.name);
  elements(MovieQualityRow(props), (node) => node.type === 'input')[0].props.onChange({ target: { files: [file] } });
  await waitFor(() => transfers.length === 1);
  assert.ok(listeners.has('beforeunload'));
  const [row] = bg.uploadActivity.getSnapshot();
  assert.equal(row.status, 'uploading');
  cleanups.splice(0).forEach((cleanup) => cleanup());
  bg.uploadActions(row.id).pause();
  await waitFor(() => bg.activeUploads.getSnapshot() === 0);
  assert.equal(bg.uploadActivity.getSnapshot()[0].status, 'paused');
  bg.uploadActions(row.id).resume();
  await waitFor(() => transfers.length === 2);
  transfers[1].finish();
  await waitFor(() => !!finishVerification);
  assert.equal(bg.uploadActivity.getSnapshot()[0].status, 'verifying');
  assert.equal(useMovieUploadEntries('movie', [])[0].asset, null);
  finishVerification();
  await waitFor(() => bg.activeUploads.getSnapshot() === 0);
  assert.deepEqual(bg.uploadActivity.getSnapshot().map(({ id, status }) => ({ id, status })), [{ id: row.id, status: 'completed' }]);
  assert.deepEqual(useMovieUploadEntries('movie', [])[0].asset, asset);
  assert.equal(requests.filter((request) => request === 'complete').length, 1);
  assert.equal(listeners.has('beforeunload'), false);
});

test('movie uploads batch signing and keep six PUTs running while skipping resumed parts', async (t) => {
  const { reload, load } = runtime();
  const bg = reload();
  const { MovieQualityRow } = load(source('movie-quality-uploads.jsx') + '\nexport { MovieQualityRow };', {
    './background-uploads': bg,
    '@/lib/admin/video-format': { videoContentType: () => 'video/mp4' },
  });
  const signed = [];
  const sent = [];
  const transfers = [];
  let completed = 0;
  let peak = 0;
  t.mock.method(globalThis, 'fetch', async (_url, { body }) => {
    const input = JSON.parse(body);
    if (input.mediaAction === 'start') return Response.json({ success: true, partSize: 1, completedParts: [1, 5] });
    if (input.mediaAction === 'sign') {
      assert.ok(input.partNumbers.length <= 12);
      signed.push(input.partNumbers);
      return Response.json({ success: true, parts: input.partNumbers.map((partNumber) => ({ partNumber, url: String(partNumber) })) });
    }
    completed++;
    return Response.json({ success: true, asset: { name: 'movie.mp4', size: 20, duration: 32 } });
  });
  const originalXhr = globalThis.XMLHttpRequest;
  globalThis.XMLHttpRequest = class {
    upload = {};
    open(_method, url) { this.part = Number(url); }
    send() {
      sent.push(this.part);
      transfers.push(this);
      peak = Math.max(peak, transfers.length);
    }
    finish() { this.status = 200; this.onload(); this.onloadend?.(); }
  };
  t.after(() => { globalThis.XMLHttpRequest = originalXhr; });
  const row = MovieQualityRow({ movieId: 'movie', title: 'Movie', language: 'te', quality: '2160p', readDuration: async () => 32, onPreview() {} });
  elements(row, (node) => node.type === 'input')[0].props.onChange({ target: { files: [new File(['x'.repeat(20)], 'movie.mp4')] } });
  await waitFor(() => transfers.length === 6);
  assert.equal(signed.length, 1);
  for (let processed = 0; processed < 18; processed++) {
    await waitFor(() => transfers.length > 0);
    transfers.shift().finish();
  }
  await waitFor(() => bg.activeUploads.getSnapshot() === 0);
  assert.equal(peak, 6);
  assert.equal(signed.length, 2);
  assert.deepEqual([...sent].sort((a, b) => a - b), Array.from({ length: 20 }, (_, index) => index + 1).filter((value) => value !== 1 && value !== 5));
  assert.equal(completed, 1);
});

test('permanent deletion requires confirmation and sends the selected quality and revision', async (t) => {
  const { reload, load } = runtime();
  const bg = reload();
  const { MovieQualityRow, useMovieUploadEntries } = load(
    source('movie-quality-uploads.jsx') + '\nexport { MovieQualityRow };',
    { './background-uploads': bg, '@/components/ui/button': { Button: 'button' } },
  );
  const asset = { name: 'movie.mkv', size: 100, revision: 'e'.repeat(64) };
  const pending = { name: 'replacement.mkv', size: 200 };
  const sent = [];
  let confirmed = false;
  let refreshed = false;
  t.mock.method(globalThis, 'fetch', async (_url, { body }) => {
    sent.push(JSON.parse(body));
    return Response.json({ success: true, pending });
  });
  const props = {
    movieId: 'movie', language: 'te', quality: '720p', current: { asset, pending },
    confirmDelete: async () => confirmed, onAssetDeleted: () => { refreshed = true; },
  };
  const remove = elements(MovieQualityRow(props), (node) => node.type === 'button' && node.props.children === 'Permanently delete')[0];
  await remove.props.onClick();
  assert.deepEqual(sent, []);
  confirmed = true;
  await remove.props.onClick();
  assert.deepEqual(sent, [{ language: 'te', quality: '720p', revision: asset.revision, mediaAction: 'asset-delete' }]);
  assert.deepEqual(useMovieUploadEntries('movie', []), [{ language: 'te', quality: '720p', asset: null, pending }]);
  assert.equal(refreshed, true);
});

test('episode video and subtitle show independent progress, draft completion, and targeted actions', async () => {
  const { reload, load } = runtime();
  const bg = reload();
  const admin = ts.createSourceFile('admin-app.jsx', source('admin-app.jsx'), ts.ScriptTarget.ES2022, true, ts.ScriptKind.JSX);
  const component = (name) => admin.statements.find((statement) => statement.name?.text === name).getText(admin);
  const transfers = [];
  function createTransfer(_file, progress) {
    let finish, reject;
    const promise = new Promise((resolve, fail) => { finish = resolve; reject = fail; });
    const transfer = { promise, finish, progress, pause() {}, resume() {}, cancel() { reject(new Error('Upload cancelled')); } };
    transfers.push(transfer);
    return transfer;
  }
  const hooks = `import { useRef, useState } from 'react';
    import { createMultipartUpload, createSubtitleUpload, readVideoDuration, useUploadField,
      trackBackgroundUpload, setUploadActivity, uploadScope, cn, UploadCloud, Input,
      videoContentType, videoFileAccept } from 'test-dependencies';\n`;
  const { CompactVideoUploader, CompactSubtitleUploader } = load(
    hooks + component('CompactVideoUploader') + '\n' + component('CompactSubtitleUploader') + '\nexport { CompactVideoUploader, CompactSubtitleUploader };',
    { 'test-dependencies': {
      ...bg, createMultipartUpload: (file, _folder, progress) => createTransfer(file, progress),
      createSubtitleUpload: createTransfer, videoContentType: () => 'video/mp4', videoFileAccept: 'video/*',
      readVideoDuration: async () => 20, cn: (...values) => values.filter(Boolean).join(' '), UploadCloud: 'icon', Input: 'input',
    } },
  );
  const scope = 'episode-a';
  const target = { seriesId: 'series', seasonId: 's2', episodeId: 'e3', language: 'te' };
  const results = [];
  const selection = (tree, file) => elements(tree, (node) => node.props.type === 'file')[0].props.onChange({ target: { files: [file] } });
  const details = (quality) => ({ title: 'Series', group: 'series:series', href: activity.episodeUploadLink({ ...target, quality }) });
  selection(CompactVideoUploader({ scope, activityDetails: details('720p'), langName: 'te', quality: '720p', onFileChange: (value) => results.push(value) }), new File(['video'], 'episode.mp4'));
  selection(CompactSubtitleUploader({ scope, activityDetails: details('subtitle'), langName: 'te', onFileChange: (value) => results.push(value) }), new File(['subtitle'], 'episode.vtt'));
  assert.equal(bg.activeUploads.getSnapshot(), 2);
  const video = bg.uploadActivity.getSnapshot().find(({ name }) => name === 'episode.mp4');
  const subtitle = bg.uploadActivity.getSnapshot().find(({ name }) => name === 'episode.vtt');
  bg.uploadActions(video.id).pause();
  assert.equal(bg.uploadActivity.getSnapshot().find(({ id }) => id === video.id).status, 'paused');
  assert.equal(bg.uploadActions(subtitle.id).pause, undefined);
  bg.uploadActions(video.id).resume();
  transfers[0].progress(50, 2, 1);
  bg.uploadActions(subtitle.id).cancel();
  transfers[0].finish({ url: 'video', key: 's3-key' });
  await waitFor(() => bg.activeUploads.getSnapshot() === 0);
  assert.deepEqual(results, [{ url: 'video', key: 's3-key', size: 5, duration: 20, type: 'video/mp4' }]);
  assert.equal(bg.uploadActivity.getSnapshot().find(({ id }) => id === video.id).status, 'completed');
  assert.equal(bg.uploadActivity.getSnapshot().find(({ id }) => id === subtitle.id).status, 'cancelled');
  assert.match(video.href, /uploadEpisode=e3/);
});
