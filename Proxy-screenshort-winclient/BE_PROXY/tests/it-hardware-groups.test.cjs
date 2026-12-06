const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const Fastify = require('fastify'), jwt = require('jsonwebtoken');
const { GroupController } = require('../src/controllers/group.controller');
const { GroupRepository } = require('../src/repositories/group.repository');
const { GroupService } = require('../src/services/group.service');
const { UserRepository } = require('../src/repositories/user.repository');
const { UserService } = require('../src/services/user.service');
const { UserModel } = require('../src/models/user.model');
const { AdminAccountModel } = require('../src/models/adminAccount.model');
const H = 'it-hardware', G = '000000000000000000000001', U = '000000000000000000000002', W = '000000000000000000000003';
const auth = { id: U, role: H, websites: [], fullAccess: true };
const group = { _id: G, name: 'Normal', websites: [W], server: { _id: W, name: 'Private node', mongoPass: 'secret' }, start_time: '08:00', end_time: '20:00' };
const reply = () => ({ code: 200, success(data) { this.data = data; }, error(message, code) { this.code = code; this.message = message; } });
const query = value => ({ exec: async () => value });
process.env.JWT_SECRET = 'hardware-groups-test';
process.env.SEPARATE_ADMIN_ACCOUNTS = 'true';
afterEach(() => mock.restoreAll());

function groupMocks() {
  mock.method(GroupRepository.prototype, 'findById', async () => group);
  mock.method(GroupRepository.prototype, 'findByName', async () => null);
}

test('hardware edits names/hours across websites and receives no server data', async () => {
  groupMocks();
  mock.method(GroupService.prototype, 'updateGroup', async (_id, data) => ({ ...group, ...data }));
  const r = reply();
  await new GroupController().update({ authUser: auth, params: { id: G }, body: { name: 'Renamed', start_time: '09:00', end_time: '21:00' } }, r);
  assert.equal(r.code, 200); assert.equal(r.data.name, 'Renamed'); assert.equal(r.data.start_time, '09:00'); assert.equal(r.data.server, undefined);
  const detail = reply(); await new GroupController().get({ authUser: auth, params: { id: G } }, detail);
  assert.equal(detail.code, 200); assert.equal(detail.data.server, undefined);
});

test('hardware cannot change routing, website bindings or unknown group fields', async () => {
  groupMocks();
  mock.method(GroupService.prototype, 'updateGroup', async () => assert.fail('forbidden group change'));
  for (const body of [{ server: W }, { websiteIds: [W] }, { oaKey: 'overwrite' }]) {
    const r = reply(); await new GroupController().update({ authUser: auth, params: { id: G }, body }, r);
    assert.equal(r.code, 403);
  }
});

test('hardware membership writes enforce roles even with global website access', async () => {
  groupMocks(); let targets = [{ _id: U, role: 'user', websites: [], group_id: null }];
  mock.method(UserRepository.prototype, 'findByIds', async () => targets);
  let assigned = 0, replaced = 0;
  mock.method(UserService.prototype, 'assignUsersToGroup', async (_ids, _group, filter) => {
    assert.deepEqual(filter, { role: { $in: ['user', H] } }); assigned++; return { matchedCount: 1, modifiedCount: 1 };
  });
  mock.method(GroupService.prototype, 'updateGroup', async () => group);
  mock.method(UserService.prototype, 'replaceUsersInGroup', async (_group, _ids, filter) => {
    assert.deepEqual(filter, { role: { $in: ['user', H] } }); replaced++;
  });
  for (const role of ['user', H, 'dev', 'oa', 'manager', 'leader', 'trainer']) {
    targets = [{ ...targets[0], role }];
    for (const operation of ['assignUsers', 'update']) {
      const r = reply(); await new GroupController()[operation]({ authUser: auth, params: { id: G }, body: operation === 'update' ? { userIds: [U] } : { userIds: [U], groupId: G } }, r);
      assert.equal(r.code, ['user', H].includes(role) ? 200 : 403, operation + ': ' + role);
    }
  }
  assert.equal(assigned, 2); assert.equal(replaced, 2);
});

test('clearing a group preserves members outside the hardware role scope', async () => {
  groupMocks(); mock.method(UserRepository.prototype, 'findByIds', async () => []);
  mock.method(GroupService.prototype, 'updateGroup', async () => group);
  let filter;
  mock.method(UserService.prototype, 'removeGroupUsers', async (_group, scope) => { filter = scope; });
  const r = reply(); await new GroupController().update({ authUser: auth, params: { id: G }, body: { userIds: [] } }, r);
  assert.equal(r.code, 200); assert.deepEqual(filter, { role: { $in: ['user', H] } });
});

test('assignment keeps the role restriction in the database update', async () => {
  let filter;
  mock.method(UserModel, 'updateMany', (match) => { filter = match; return query({ matchedCount: 1 }); });
  await new UserService(new UserRepository()).assignUsersToGroup([U], group, { role: { $in: ['user', H] } });
  assert.deepEqual(filter.role, { $in: ['user', H] }); assert.deepEqual(filter._id, { $in: [U] });
});

test('hardware group read/edit routes work while create/delete remain DEV-only', async () => {
  groupMocks(); mock.method(AdminAccountModel, 'findOne', () => query({ _id: U, username: 'hardware', role: H, websites: [] }));
  mock.method(GroupService.prototype, 'updateGroup', async (_id, body) => ({ ...group, ...body }));
  mock.method(UserRepository.prototype, 'findUnassignedUsers', async (_role, _site, websites) => { assert.equal(websites, undefined); return []; });
  const app = Fastify(); app.decorateReply('error', function(message, code) { return this.code(code).send({ message }); });
  app.decorateReply('success', function(data) { return this.send({ data }); });
  app.register(require('../src/routes/group.route').default, { prefix: '/groups' });
  const headers = { authorization: 'Bearer ' + jwt.sign({ sub: U, role: H }, process.env.JWT_SECRET) };
  try {
    for (const url of ['/groups/' + G, '/groups/unassigned-users']) assert.equal((await app.inject({ url, headers })).statusCode, 200);
    const response = await app.inject({ method: 'PUT', url: '/groups/' + G, headers, payload: { name: 'Updated' } });
    assert.equal(response.statusCode, 200); assert.equal(response.json().data.server, undefined);
    for (const [method, url] of [['POST', '/groups'], ['DELETE', '/groups/' + G]]) assert.equal((await app.inject({ method, url, headers })).statusCode, 403);
  } finally { await app.close(); }
});
