import assert from 'node:assert/strict';
import test from 'node:test';
import { planInput } from '../../src/lib/subscription/plan-input.js';
import { isSponsorKey, sponsorTargets } from '../../src/lib/sponsor-policy.js';

test('paid plans require real prices and validity; partial updates preserve benefits', () => {
  for (const price of ['', null, -1, 0, 'abc', 1.234]) assert.throws(() => planInput({ name: 'Monthly', price }));
  for (const duration of [0, -2, 1.5]) assert.throws(() => planInput({ name: 'Monthly', price: 149, duration }));
  const existing = planInput({ name: 'Monthly', price: 149, duration: 30, features: { simultaneousDevices: 2, offlineDownloads: true, videoQuality: '1080p' } });
  const hidden = planInput({ isActive: false }, existing);
  assert.equal(hidden.price, 149);
  assert.deepEqual(hidden.features, existing.features);
  assert.equal(hidden.isActive, false);
  assert.equal(hidden.autoRenew, false);
});

test('displayed benefits follow actual entitlements', () => {
  const plan = planInput({ name: 'Monthly', price: 149 });
  assert.equal(plan.features.adsFree, true);
  assert.equal(plan.features.offlineDownloads, false);
  assert.ok(!plan.iconFeatures.some(f => /download|4k|TV/i.test(f.label)));
  assert.throws(() => planInput({ name: 'Monthly', price: 149, features: { adsFree: 'false' } }));
  assert.throws(() => planInput({ name: 'Monthly', price: 149, features: { simultaneousDevices: 11 } }));
});

test('sponsors are restricted to uploaded sponsor keys', () => {
  assert.equal(isSponsorKey('sponsors/upload-123.mp4'), true);
  for (const key of ['movies/full.mp4', 'sponsors/../movie.mp4', 'https://example.com/a.mp4', 'sponsors/a.exe', '']) assert.equal(isSponsorKey(key), false);
});

test('ads are opt-in, free content only, and never shown to subscribers or trailers', () => {
  const ad = { enabled: true, videoKey: 'sponsors/upload.mp4' };
  const movie = { _id: 'movie', type: 'movie', pricing: 'free' };
  assert.deepEqual(sponsorTargets(ad, movie, [], false), ['movie']);
  assert.deepEqual(sponsorTargets({ ...ad, enabled: false }, movie, [], false), []);
  assert.deepEqual(sponsorTargets(ad, movie, [], true), []);
  assert.deepEqual(sponsorTargets(ad, { ...movie, pricing: 'paid' }, [], false), []);
  assert.deepEqual(sponsorTargets(ad, { ...movie, type: 'trailer' }, [], false), []);
  assert.deepEqual(sponsorTargets(ad, { type: 'series' }, [{ _id: 'free', isFree: true }, { _id: 'paid', isFree: false }], false), ['free']);
});
