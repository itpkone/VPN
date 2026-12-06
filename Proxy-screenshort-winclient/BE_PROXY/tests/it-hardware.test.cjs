const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const Fastify = require('fastify'), jwt = require('jsonwebtoken');
const rank = require('../src/utils/rank');
const scope = require('../src/utils/scope');
const { AdminAccountModel } = require('../src/models/adminAccount.model');
const { UserRepository } = require('../src/repositories/user.repository');
const { UserService } = require('../src/services/user.service');
const { UserController } = require('../src/controllers/user.controller');
const { GroupModel } = require('../src/models/group.model');
const { GroupController } = require('../src/controllers/group.controller');
const frontend = {};
new Function('exports', ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../../Admin_PROXY_FE/src/utils/roles.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText)(frontend);
const H = 'it-hardware', A = '000000000000000000000001', ID = '000000000000000000000002';
const auth = { id: ID, role: H, websites: [], fullAccess: true };
const query = value => ({ exec: async () => value });
const reply = () => ({ code: 200, data: null, success(data) { this.data = data; }, error(message, code) { this.code = code; this.message = message; } });
process.env.JWT_SECRET = 'it-hardware-test-secret';
process.env.SEPARATE_ADMIN_ACCOUNTS = 'true';
afterEach(() => mock.restoreAll());

test('hardware can see/create exactly user and hardware in backend and frontend', () => {
  assert.equal(rank.canLoginBackend(H), true);
  assert.deepEqual(rank.visibleRoles(H).sort(), [H, 'user'].sort());
  assert.deepEqual(rank.creatableRoles(H).sort(), [H, 'user'].sort());
  assert.deepEqual(frontend.visibleRoles(H).sort(), [H, 'user'].sort());
  assert.deepEqual(frontend.creatableRoles(H).sort(), [H, 'user'].sort());
  assert.equal(rank.canViewScreenRole(H), false);
  assert.equal(frontend.canViewScreen(H), false);
  for (const role of ['trainer', 'leader', 'manager', 'oa', 'dev']) assert.equal(rank.canSeeRole(H, role), false);
  assert.equal(rank.canEditTarget(H, 'user'), true);
  assert.equal(rank.canEditTarget(H, H), true);
  assert.equal(frontend.canMutateTarget(H, H), true);
  assert.equal(rank.canSeeRole('dev', H), true);
  assert.equal(rank.canCreateRole('dev', H), true);
  for (const role of ['trainer', 'leader', 'manager', 'oa']) assert.equal(rank.canSeeRole(role, H), false);
});

test('hardware website access is global but account visibility remains restricted', () => {
  assert.deepEqual(scope.websiteScopeFilter(auth), {});
  assert.deepEqual(scope.roleRankFilter(auth), { role: { $in: ['user', H] } });
  assert.equal(scope.idsWithinScope(auth, [A]), true);
  assert.equal(scope.docWithinScope(auth, []), true);
  assert.equal(frontend.hasGlobalWebsiteAccess(H), true);
});

test('hardware navigation permits accounts and groups but not infrastructure', () => {
  for (const url of ['/user-manage', '/admin-manage', '/groups']) assert.equal(frontend.canAccessPage(H, url), true);
  for (const url of ['/', '/servers', '/settings', '/blocks', '/websites']) assert.equal(frontend.canAccessPage(H, url), false);
});

test('hardware schema accepts an administrator with no websites', async () => {
  await new AdminAccountModel({ username: 'hardware', name: 'Hardware', password: 'hash', role: H, websites: [] }).validate();
});

test('hardware user DTO strips nested group infrastructure without affecting DEV', () => {
  const { adminUserDto } = require('../src/utils/adminUser');
  const lookup = { _id: ID, name: 'Normal shift', start_time: '08:00', end_time: '20:00', websites: [A] };
  const group = { ...lookup, server: { _id: A, name: 'Private node' }, oaKey: 'internal-key' };
  const user = { _id: ID, role: 'user', group_id: group };
  assert.deepEqual(adminUserDto(user, auth).group_id, lookup);
  assert.deepEqual(adminUserDto(user, { ...auth, role: 'dev' }).group_id, group);
  assert.deepEqual(user.group_id, group);
});

test('hardware can create both permitted account types without inheriting DEV', async () => {
  mock.method(UserRepository.prototype, 'findAccountByUsername', async () => null);
  mock.method(UserService.prototype, 'createUser', async input => ({ ...input, _id: ID }));
  for (const role of ['user', H]) {
    const r = reply();
    await new UserController().create({ authUser: auth, body: { username: 'new', name: 'New', password: 'secret', role, websiteIds: role === 'user' ? [A] : [] } }, r);
    assert.equal(r.code, 200, r.message); assert.equal(r.data.role, role); assert.equal(r.data.password, undefined);
  }
});

test('hardware cannot expand a role filter to reveal DEV accounts', async () => {
  mock.method(UserRepository.prototype, 'findAccountsPagedDeduped', async () => assert.fail('forbidden query'));
  const r = reply(); await new UserController().list({ authUser: auth, query: { accountType: 'admin', role: 'dev' } }, r);
  assert.equal(r.code, 200); assert.equal(r.data.total, 0);
});

test('hardware can edit/delete users and hardware, but not other administrator roles', async () => {
  let target = { _id: ID, username: 'member', role: 'user', websites: [A] };
  mock.method(UserRepository.prototype, 'findManagedById', async () => target);
  mock.method(UserService.prototype, 'updateUser', async (_id, input) => ({ ...target, ...input }));
  let deletions = 0;
  mock.method(UserService.prototype, 'deleteUser', async () => { deletions++; });
  mock.method(UserService.prototype, 'killUser', async () => {});
  for (const role of ['user', H]) {
    target = { ...target, role, websites: role === H ? [] : [A] };
    const r = reply(); await new UserController().update({ authUser: auth, params: { id: ID }, body: { name: 'Edited' } }, r);
    assert.equal(r.code, 200, r.message); assert.equal(r.data.name, 'Edited');
    const removed = reply(); await new UserController().delete({ authUser: auth, params: { id: ID } }, removed);
    assert.equal(removed.code, 200, removed.message);
  }
  assert.equal(deletions, 2);
  const promotion = reply();
  await new UserController().update({ authUser: auth, params: { id: ID }, body: { role: 'dev' } }, promotion);
  assert.equal(promotion.code, 403);
  for (const role of ['trainer', 'leader', 'manager', 'oa', 'dev']) {
    target = { ...target, role };
    for (const operation of ['update', 'delete']) {
      const denied = reply();
      await new UserController()[operation]({ authUser: auth, params: { id: ID }, body: { role: 'dev' } }, denied);
      assert.equal(denied.code, 403);
    }
  }
  assert.equal(deletions, 2);
});

for (const actor of [H, 'trainer', 'leader', 'manager', 'oa', 'user']) {
  test(`${actor} cannot create DEV through create or bulk endpoints`, async () => {
    mock.method(UserService.prototype, 'createUser', async () => assert.fail('DEV must not be created'));
    const req = { authUser: { ...auth, role: actor }, body: { username: 'forged', name: 'Forged', password: 'secret', role: 'dev' } };
    const r = reply(); await new UserController().create(req, r); assert.equal(r.code, 403);
    const bulk = reply(); await new UserController().bulkCreate({ ...req, body: { users: [req.body] } }, bulk);
    assert.equal(bulk.data.created.length, 0); assert.equal(bulk.data.errors.length, 1);
  });
}

test('hardware group list includes permitted members without infrastructure', async () => {
  const { GroupRepository } = require('../src/repositories/group.repository');
  mock.method(GroupRepository.prototype, 'findAllWithUsers', async (sites, roles) => {
    assert.equal(sites, undefined); assert.deepEqual(roles, { role: { $in: ['user', H] } });
    return [{ _id: ID, name: 'Normal shift', websites: [A], server: { name: 'Private' }, oaKey: 'secret', users: [{ _id: A, username: 'member' }] }];
  });
  const r = reply(); await new GroupController().list({ authUser: auth }, r);
  assert.equal(r.code, 200, r.message); assert.equal(r.data[0].name, 'Normal shift');
  assert.equal(r.data[0].server, undefined); assert.equal(r.data[0].oaKey, undefined);
  assert.deepEqual(r.data[0].users, [{ _id: A, username: 'member' }]);
});

test('real route guards accept hardware, reject restricted routes and use the current database role', async () => {
  mock.method(AdminAccountModel, 'findOne', () => query({ _id: ID, username: 'hardware', role: H, websites: [] }));
  mock.method(UserRepository.prototype, 'findAccountsPagedDeduped', async match => {
    assert.deepEqual(match.role, { $in: ['user', H] }); assert.equal(match.websites, undefined);
    return { data: [], total: 0 };
  });
  const app = Fastify();
  app.decorateReply('error', function(message, code) { return this.code(code).send({ message }); });
  app.decorateReply('success', function(data) { return this.send({ data }); });
  app.register(require('../src/routes/user.route').default, { prefix: '/users' });
  app.register(require('../src/routes/group.route').default, { prefix: '/groups' });
  app.register(require('../src/routes/serverRoutes').default, { prefix: '/server' });
  app.register(require('../src/routes/userScreen.route').default, { prefix: '/screens' });
  const headers = { authorization: 'Bearer ' + jwt.sign({ sub: ID, role: 'dev' }, process.env.JWT_SECRET) };
  try {
    assert.equal((await app.inject({ url: '/users?accountType=admin', headers })).statusCode, 200);
    for (const [method, url] of [['GET', '/server'], ['GET', '/screens/getscreens'], ['POST', '/groups'], ['DELETE', '/groups/' + ID]]) {
      assert.equal((await app.inject({ method, url, headers })).statusCode, 403, url);
    }
  } finally { await app.close(); }
});

test('OTP route permits hardware to reset VPN users but denies other target roles and actors', async () => {
  let actor = H, targetRole = 'user', resets = 0;
  mock.method(AdminAccountModel, 'findOne', () => query({ _id: ID, username: 'operator', role: actor, websites: [A] }));
  mock.method(UserRepository.prototype, 'findById', async () => ({ _id: A, role: targetRole, websites: [A] }));
  mock.method(UserRepository.prototype, 'resetTotp', async id => { assert.equal(id, A); resets++; });
  const app = Fastify();
  app.decorateReply('error', function(message, code) { return this.code(code).send({ message }); });
  app.decorateReply('success', function(data) { return this.send({ data }); });
  app.register(require('../src/routes/user.route').default, { prefix: '/users' });
  const headers = { authorization: 'Bearer ' + jwt.sign({ sub: ID, role: H }, process.env.JWT_SECRET) };
  const reset = () => app.inject({ method: 'PATCH', url: '/users/' + A + '/reset-otp', headers });
  try {
    assert.equal((await reset()).statusCode, 200);
    for (const role of ['dev', 'manager', 'leader', 'trainer', 'oa', H]) {
      targetRole = role;
      assert.equal((await reset()).statusCode, 403, role);
    }
    targetRole = 'user';
    for (const role of ['manager', 'leader', 'trainer', 'oa']) {
      actor = role;
      assert.equal((await reset()).statusCode, 403, role);
    }
    actor = 'dev'; assert.equal((await reset()).statusCode, 200);
    assert.equal(resets, 2);
  } finally { await app.close(); }
});

test('OTP reset never updates a same-name account with a different role', async () => {
  const { UserModel } = require('../src/models/user.model');
  mock.method(UserModel, 'findById', () => ({ select: () => query({ username: 'member', role: 'user' }) }));
  mock.method(UserModel, 'updateMany', (filter, update) => {
    assert.deepEqual(filter, { username: 'member', role: 'user' });
    assert.deepEqual(update.$set, { totpSecret: null, totpEnrolled: false, totpLastStep: null, totpSessionUntil: null });
    return query({ modifiedCount: 1 });
  });
  await new UserRepository().resetTotp(ID);
});

test('hardware still cannot disable 2FA', async () => {
  mock.method(UserRepository.prototype, 'findManagedById', async () => ({ _id: ID, role: 'user', websites: [A] }));
  mock.method(UserService.prototype, 'updateUser', async () => assert.fail('2FA setting must not change'));
  const r = reply();
  await new UserController().update({ authUser: auth, params: { id: ID }, body: { totpEnabled: false } }, r);
  assert.equal(r.code, 403);
});
