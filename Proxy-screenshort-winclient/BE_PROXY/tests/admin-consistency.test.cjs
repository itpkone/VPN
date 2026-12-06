const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { Types } = require('mongoose');
const { GroupModel: Group } = require('../src/models/group.model');
const { UserModel: User } = require('../src/models/user.model');
const { UserController } = require('../src/controllers/user.controller');
const { GroupController } = require('../src/controllers/group.controller');
const A = '000000000000000000000001';
const B = '000000000000000000000002';
const G = '000000000000000000000003';
const U = '000000000000000000000004';
const S = '000000000000000000000005';
const query = data => ({ populate() { return this; }, select() { return this; }, exec: async () => data });
const auth = (sites = [A, B]) => ({ role: 'manager', websites: sites, fullAccess: false });
const response = () => ({ code: 200, success(data) { this.data = data; }, error(_message, code) { this.code = code; } });
afterEach(() => mock.restoreAll());

for (const [label, groupId] of [['populated', { _id: new Types.ObjectId(G), websites: [A] }], ['ObjectId', new Types.ObjectId(G)]]) {
  test(`account website edits validate the retained ${label} group`, async () => {
    const account = { _id: U, username: 'member', role: 'user', websites: [A], group_id: groupId };
    mock.method(User, 'findById', () => query(account));
    mock.method(Group, 'findById', id => { assert.equal(String(id), G); return query({ _id: G, websites: [A] }); });
    const result = response();
    await new UserController().update({ authUser: auth(), params: { id: U }, body: { websiteIds: [B] } }, result);
    assert.equal(result.code, 403);
    assert.deepEqual(account.websites, [A]);
  });
}

test('account website edits accept compatible retained groups or explicit unassignment', async () => {
  let saves = 0;
  let account;
  mock.method(User, 'findById', () => query(account));
  mock.method(Group, 'findById', () => query({ _id: G, websites: [A] }));
  for (const body of [{ websiteIds: [A, B] }, { websiteIds: [B], group_id: null }]) {
    account = { _id: U, username: 'member', role: 'user', websites: [A], group_id: new Types.ObjectId(G),
      save: async function() { saves++; return this; } };
    const result = response();
    await new UserController().update({ authUser: auth(), params: { id: U }, body }, result);
    assert.equal(result.code, 200);
    assert.deepEqual(account.websites.map(String), body.websiteIds);
    if (body.group_id === null) assert.equal(account.group_id, null);
  }
  assert.equal(saves, 2);
});

test('unrelated account edits do not validate or mutate a retained group', async () => {
  const account = { _id: U, username: 'member', name: 'Old', role: 'user', websites: [A], group_id: new Types.ObjectId(G),
    save: async function() { return this; } };
  mock.method(User, 'findById', () => query(account));
  mock.method(Group, 'findById', () => assert.fail('unrelated edit must not look up group'));
  const result = response();
  await new UserController().update({ authUser: auth(), params: { id: U }, body: { name: 'New' } }, result);
  assert.equal(result.code, 200);
  assert.equal(account.name, 'New');
  assert.equal(String(account.group_id), G);
});

test('group membership uses the effective group websites before any writes', async () => {
  const group = { _id: G, server: S, websites: [A] };
  const member = { _id: U, role: 'user', websites: [B], group_id: null };
  mock.method(Group, 'findById', () => query(group));
  mock.method(User, 'find', () => query([member]));
  let groupWrites = 0, memberWrites = 0;
  mock.method(Group, 'findByIdAndUpdate', (_id, changes) => { groupWrites++; return query({ ...group, ...changes }); });
  mock.method(User, 'updateMany', () => { memberWrites++; return query({ modifiedCount: 1 }); });
  const rejected = response();
  await new GroupController().update({ authUser: auth(), params: { id: G }, body: { userIds: [U] } }, rejected);
  assert.equal(rejected.code, 403);
  assert.equal(groupWrites, 0);
  assert.equal(memberWrites, 0);
  const accepted = response();
  await new GroupController().update({ authUser: auth(), params: { id: G }, body: { websiteIds: [B], userIds: [U] } }, accepted);
  assert.equal(accepted.code, 200);
  assert.equal(groupWrites, 1);
  assert.equal(memberWrites, 2);
});

test('group replacement keeps shared and hidden members outside the write filter', async () => {
  const shared = { _id: U, role: 'user', websites: [A, B], group_id: new Types.ObjectId(G) };
  mock.method(Group, 'findById', () => query({ _id: G, server: S, websites: [A, B] }));
  mock.method(User, 'find', () => query([shared]));
  mock.method(Group, 'findByIdAndUpdate', () => query({ _id: G, server: S, websites: [A, B] }));
  const filters = [];
  mock.method(User, 'updateMany', filter => { filters.push(JSON.parse(JSON.stringify(filter))); return query({ modifiedCount: 0 }); });
  const result = response();
  await new GroupController().update({ authUser: auth([A]), params: { id: G }, body: { userIds: [U] } }, result);
  assert.equal(result.code, 200);
  assert.equal(filters.length, 2);
  for (const filter of filters) {
    assert.deepEqual(filter.websites, { $in: [A], $not: { $elemMatch: { $nin: [A] } } });
    assert.equal(filter.role.$in.includes('dev'), false);
    assert.equal(filter.role.$in.includes('oa'), false);
  }
});

test('unassigned Admin users expose the safe DTO without credential or session fields', async () => {
  const account = new User({ _id: U, username: 'member', name: 'Member', password: 'hash-secret', role: 'user',
    websites: [A], group_id: null, status: true, totpSecret: 'encrypted-secret', totpSessionUntil: 123456,
    totpLastStep: 42, deviceId: 'device', vpn_config: 'vless://secret', ip: '192.0.2.2' });
  mock.method(User, 'find', filter => {
    assert.deepEqual(filter.websites, { $in: [A] });
    return query([account]);
  });
  const result = response();
  await new GroupController().unassignedUsers({ authUser: { role: 'trainer', websites: [A], fullAccess: false }, query: {} }, result);
  assert.equal(result.code, 200);
  assert.equal(result.data[0].username, 'member');
  for (const field of ['password', 'totpSecret', 'totpSessionUntil', 'totpLastStep', 'deviceId', 'vpn_config', 'ip']) {
    assert.equal(Object.hasOwn(result.data[0], field), false, field);
  }
});
