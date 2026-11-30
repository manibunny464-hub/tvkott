const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict'), path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../src/app/api/auth/send-otp/route.js'), 'utf8')
  .replace(/^import .*;\r?\n/gm, '').replace('export async function POST', 'async function POST');
let query, recent = true, created = 0;
const context = { Response, Date, crypto: require('node:crypto'), process: {env: {NODE_ENV: 'production'}},
  presentationDefaults: {otpResendSeconds: 45}, dbConnect: async () => {},
  getMasterSettings: async () => ({mobileUi: {presentation: {otpResendSeconds: 90}}}),
  Otp: {findOne: value => { query = value; return {select: () => ({lean: async () => recent ? {_id: 'recent'} : null})}; }, create: async () => {created++;}},
  authErrorResponse: error => {throw error;} };
vm.createContext(context); vm.runInContext(source + '\nthis.POST = POST;', context);
(async () => {
  const request = {json: async () => ({phone: '9999999999'})};
  const limited = await context.POST(request);
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).resendSeconds, 90);
  assert(Math.abs(Date.now() - query.createdAt.$gt.getTime() - 90000) < 1000);
  assert.equal(created, 0);
  recent = false;
  const allowed = await context.POST(request), body = await allowed.json();
  assert.equal(allowed.status, 200); assert.equal(body.resendSeconds, 90);
  assert.equal(body.otp, undefined); assert.equal(created, 1);
  console.log('8 OTP configuration checks passed; no real OTPs or SMS sent.');
})().catch(e => { console.error(e); process.exitCode = 1; });
