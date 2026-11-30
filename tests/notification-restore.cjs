const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = readFileSync(require('node:path').join(__dirname, '../src/app/api/user/notifications/restore/route.js'), 'utf8').replace(/^\uFEFF/, '').replace(/^import .*;\r?\n/gm, '').replace('export async function POST', 'async function POST') + '\nthis.POST = POST;';
async function run(body, user = { userId: 'owner1' }) {
  let write;
  const context = { Response, Date, mongoose: { isObjectIdOrHexString: s => /^[0-9a-f]{24}$/.test(s) }, requireAuth: async () => ({ success: !!user, user }), dbConnect: async () => {}, Notification: { updateMany: async (filter, update) => { write = { filter, update }; return { modifiedCount: 1 }; } } };
  vm.createContext(context); vm.runInContext(source, context);
  const response = await context.POST({ json: async () => body });
  return { response, write };
}
(async () => {
  const valid = await run({ ids: ['aaaaaaaaaaaaaaaaaaaaaaaa'] });
  assert.equal(valid.response.status, 200);
  assert.equal(valid.write.filter.userId, 'owner1');
  assert.equal(valid.write.filter.isCleared, true);
  assert.ok(Date.now() - valid.write.filter.clearedAt.$gte.getTime() >= 299000);
  assert.equal(valid.write.update.$set.isCleared, false);
  const invalid = await run({ ids: ['bad'] });
  assert.equal(invalid.response.status, 400); assert.equal(invalid.write, undefined);
  const unauthorized = await run({ ids: ['aaaaaaaaaaaaaaaaaaaaaaaa'] }, null);
  assert.equal(unauthorized.response.status, 401); assert.equal(unauthorized.write, undefined);
  const tooMany = await run({ ids: Array(101).fill('aaaaaaaaaaaaaaaaaaaaaaaa') });
  assert.equal(tooMany.response.status, 400); assert.equal(tooMany.write, undefined);
  console.log('4 notification restore checks passed: owner scope, recent deletion, invalid input, authentication.');
})().catch(error => { console.error(error); process.exitCode = 1; });
