// Read and validation-only HTTP checks; never creates a paid plan or enables ads.
// Run against a local built server with its normal admin credentials in .env.local.
import assert from 'node:assert/strict';
const base = process.env.PLAN_TEST_BASE_URL || 'http://127.0.0.1:3105';
const request = (path, options = {}) => fetch(`${base}${path}`, options);
const anonymous = await request('/api/admin/sponsor-ad');
assert.equal(anonymous.status, 401);
assert.ok(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD, 'Admin credentials required');
const login = await request('/api/admin/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD }),
});
assert.equal(login.status, 200, 'Normal admin sign-in must succeed');
const cookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
assert.ok(cookie);
const headers = { Cookie: cookie, 'Content-Type': 'application/json' };
const response = await request('/api/admin/sponsor-ad', { headers });
assert.equal(response.status, 200);
const before = (await response.json()).ad;
assert.equal(typeof before.enabled, 'boolean');
for (const body of [
  { enabled: true, title: '', videoKey: '' },
  { enabled: true, title: 'Invalid path validation', videoKey: 'movies/full.mp4' },
  { enabled: 'false', title: '', videoKey: '' },
]) {
  const invalid = await request('/api/admin/sponsor-ad', { method: 'PUT', headers, body: JSON.stringify(body) });
  assert.equal(invalid.status, 400);
}
const invalidPlan = await request('/api/admin/plans', { method: 'POST', headers, body: JSON.stringify({ name: '', price: -1 }) });
assert.equal(invalidPlan.status, 400);
const after = (await (await request('/api/admin/sponsor-ad', { headers })).json()).ad;
assert.equal(after.enabled, before.enabled);
assert.equal(after.videoKey, before.videoKey);
console.log('PASS: anonymous access denied; authenticated settings read; three invalid ad writes and an invalid plan rejected; saved ad unchanged.');
