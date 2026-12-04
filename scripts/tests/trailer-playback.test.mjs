import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';

const source = (await readFile(new URL('../../src/lib/trailer-playback.js', import.meta.url), 'utf8'))
  .replace(/^import .*;\r?\n/gm, '');
const prefix = `const s3 = {};
class GetObjectCommand { constructor(input) { this.input = input; } }
async function getSignedUrl(client, command, options) {
  return JSON.stringify({ ...command.input, expiresIn: options.expiresIn });
}
`;
const { trailerPlaybackUrl } = await import(`data:text/javascript;base64,${Buffer.from(prefix + source).toString('base64')}`);
const storage = { bucket: 'trailer-test', cdnUrl: 'https://cdn.test' };

test('private uploaded trailers receive expiring signed GET URLs', async () => {
  const result = JSON.parse(await trailerPlaybackUrl('https://trailer-test.s3.amazonaws.com/trailers/peddi.mp4', storage));
  assert.deepEqual(result, { Bucket: 'trailer-test', Key: 'trailers/peddi.mp4', expiresIn: 3600 });
  assert.equal(JSON.parse(await trailerPlaybackUrl('https://cdn.test/trailers/peddi.mp4?old=signature', storage)).Key, 'trailers/peddi.mp4');
});

test('never signs full movies or arbitrary storage keys', async () => {
  for (const path of ['movies/full.mp4', 'trailers/../secret', 'trailers/%2e%2e%2fsecret']) {
    assert.equal(await trailerPlaybackUrl(`https://cdn.test/${path}`, storage), null);
  }
});

test('rejects broken internal development URLs and preserves external HTTPS trailers', async () => {
  for (const url of ['http://10.152.190.10/demo/videos/trailer.mp4', 'https://192.168.1.1/test.mp4', '', null]) {
    assert.equal(await trailerPlaybackUrl(url, storage), null);
  }
  assert.equal(await trailerPlaybackUrl('https://external.test/trailer.mp4', storage), 'https://external.test/trailer.mp4');
});
