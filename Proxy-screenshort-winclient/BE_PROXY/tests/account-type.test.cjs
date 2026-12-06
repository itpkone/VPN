const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { UserController } = require('../src/controllers/user.controller');
const { UserRepository } = require('../src/repositories/user.repository');
afterEach(() => mock.restoreAll());
for (const accountType of ['user', 'admin']) {
  test(`${accountType} category is filtered before pagination and retains scope`, async () => {
    let filter;
    mock.method(UserRepository.prototype, 'findAccountsPagedDeduped', async (match) => {
      filter = match; return { data: [], total: 0 };
    });
    const reply = { success() {}, error(msg) { assert.fail(msg); } };
    await new UserController().list({query: {accountType}, authUser: {role: 'manager', fullAccess: false, websites: ['000000000000000000000001']}}, reply);
    assert.deepEqual(filter.$and, [{role: accountType === 'user' ? 'user' : {$ne: 'user'}}]);
    assert.ok(filter.websites);
    assert.ok(filter.role);
  });
}
test('invalid category is rejected', async () => {
  let status;
  await new UserController().list({query:{accountType:'everyone'}, authUser:{role:'dev',fullAccess:true,websites:[]}}, {error(_msg, code){status=code;}});
  assert.equal(status,400);
});
