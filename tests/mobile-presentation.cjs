const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict'), path = require('node:path');
const root = path.resolve(__dirname, '..');
const presentationDefaults = JSON.parse(fs.readFileSync(path.join(root, 'src/lib/mobile-presentation.json'), 'utf8'));
const data = fs.readFileSync(path.join(root, 'src/lib/admin/data.js'), 'utf8');
const helpers = data.slice(data.indexOf('function publicUiUrl'), data.indexOf('export function sanitizeSettingsPayload')).replace('export function validateMobilePresentation', 'function validateMobilePresentation');
const context = { URL, presentationDefaults, Response, process: { env: {} }, console, defaults: {},
  getMasterSettings: async () => ({ storage: { bucket: 'private' }, mobileUi: { presentation: { ...presentationDefaults, otpResendSeconds: 90, premiumCancellationText: 'Admin message' } } }) };
vm.createContext(context);
vm.runInContext(helpers + '\nthis.validate = validateMobilePresentation;', context);
assert.equal(context.validate({}).otpResendSeconds, 45);
assert.equal(context.validate({otpResendSeconds: 90}).otpResendSeconds, 90);
for (const value of [{otpResendSeconds: 0}, {countryCodes: ['+1']}, {homeSections: [{source: 'private', id:'x', title:'x'}]}, {premiumImageUrl: 'javascript:alert(1)'}, {genreIcons: {drama: 'unknown'}}]) assert.throws(() => context.validate(value));
assert.equal(context.validate({premiumImageUrl: '/mobile/artwork/test.png'}).premiumImageUrl, '/mobile/artwork/test.png');
const source = fs.readFileSync(path.join(root, 'src/app/api/mobile/config/route.js'), 'utf8').replace(/^import .*;\r?\n/gm, '').replace('export async function GET', 'async function GET');
vm.runInContext(source + '\nthis.GET = GET;', context);
(async () => {
  const response = await context.GET({url: 'https://example.test/api/mobile/config'});
  const body = await response.json();
  assert.equal(body.config.presentation.otpResendSeconds, 90);
  assert.equal(body.config.presentation.premiumCancellationText, 'Admin message');
  assert.equal(body.config.storage, undefined);
  console.log('11 presentation validation and public-config checks passed.');
})().catch(e => { console.error(e); process.exitCode = 1; });
