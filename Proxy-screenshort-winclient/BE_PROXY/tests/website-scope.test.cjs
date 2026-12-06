// Run: node --test -r ts-node/register/transpile-only tests/website-scope.test.cjs
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { mock } = require('node:test');
const jwt = require('jsonwebtoken');
const { Types } = require('mongoose');
const { UserModel } = require('../src/models/user.model');
const { GroupModel } = require('../src/models/group.model');
const { WebsiteModel } = require('../src/models/website.model');
const { UserRepository } = require('../src/repositories/user.repository');
const { GroupRepository } = require('../src/repositories/group.repository');
const { WebsiteRepository } = require('../src/repositories/website.repository');
const { UserController } = require('../src/controllers/user.controller');
const { AuthService } = require('../src/services/auth.service');
const { authMiddleware } = require('../src/middlewares/auth');
const scope = require('../src/utils/scope');
// FE uses ESM; evaluate this dependency-free module in memory without a build.
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const ts = require('typescript');
const frontendRoles = {};
const frontendSource = readFileSync(resolve(__dirname, '../../Admin_PROXY_FE/src/utils/roles.ts'), 'utf8');
new Function('exports', ts.transpileModule(frontendSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText)(frontendRoles);

const A = '000000000000000000000001';
const B = '000000000000000000000002';
const id = '000000000000000000000003';
process.env.JWT_SECRET = 'website-scope-regression-test';
afterEach(() => mock.restoreAll());
const normalize = (value) => JSON.parse(JSON.stringify(value));
const query = (value) => ({
  exec: async () => value,
  select() { return this; },
  populate() { return this; },
});
const auth = (role, websites = [A]) => ({ role, websites, fullAccess: role === 'dev' });

for (const [viewer, targetRole, targetSites, body, allowed] of [
  ['oa', 'user', [A], { role: 'user', name: 'Updated member', websiteIds: [A] }, true],
  ['oa', 'user', [A], { name: 'Updated member' }, true],
  ['oa', 'user', [A], { role: 'oa' }, false],
  ['oa', 'user', [B], { role: 'user', name: 'Foreign member' }, false],
  ['oa', 'user', [A], { role: 'user', websiteIds: [B] }, false],
  ['oa', 'user', [A], { role: 'user', totpEnabled: true }, false],
  ['oa', 'trainer', [A], { role: 'trainer', name: 'Staff member' }, true],
  ['manager', 'user', [A], { role: 'oa' }, false],
  ['manager', 'user', [A], { role: 'manager' }, true],
]) {
  test(`${viewer} update ${targetRole} ${JSON.stringify(body)} on ${targetSites}: ${allowed ? 'allowed' : 'denied'}`, async () => {
    const { UserService } = require('../src/services/user.service');
    const existing = { _id: id, username: 'member', role: targetRole, websites: targetSites };
    mock.method(UserRepository.prototype, 'findById', async () => existing);
    let saved;
    mock.method(UserService.prototype, 'updateUser', async (_id, payload) => {
      saved = payload; return { ...existing, ...payload };
    });
    let status;
    await new UserController().update({ authUser: auth(viewer), params: { id }, body }, {
      success() { status = 200; }, error(_message, code) { status = code; },
    });
    assert.equal(status, allowed ? 200 : 403);
    assert.equal(saved !== undefined, allowed);
    if (allowed) assert.equal(saved.role, body.role ?? targetRole);
  });
}

for (const [targetRole, roleAllowed] of [
  ['user', true], ['trainer', true], ['leader', true], ['manager', true], ['oa', false], ['dev', false],
]) {
  for (const [viewerSites, targetSites, inScope] of [[[A], [A], true], [[A], [B], false], [[], [A], false]]) {
    test(`OA edit/delete ${targetRole}: viewer ${viewerSites}, target ${targetSites}`, async () => {
      const { UserService } = require('../src/services/user.service');
      const existing = { _id: id, username: 'target', role: targetRole, websites: targetSites };
      mock.method(UserRepository.prototype, 'findById', async () => existing);
      const writes = [];
      mock.method(UserService.prototype, 'updateUser', async () => { writes.push('update'); return existing; });
      mock.method(UserService.prototype, 'deleteUser', async () => { writes.push('delete'); });
      mock.method(UserService.prototype, 'killUser', () => {});
      const permitted = roleAllowed && inScope;
      for (const operation of ['update', 'delete']) {
        let status;
        await new UserController()[operation]({
          authUser: auth('oa', viewerSites), params: { id },
          body: { role: targetRole, name: 'Edited account' },
        }, { success() { status = 200; }, error(_message, code) { status = code; } });
        assert.equal(status, permitted ? 200 : 403, operation);
      }
      assert.deepEqual(writes, permitted ? ['update', 'delete'] : []);
      assert.equal(frontendRoles.canMutateTarget('oa', targetRole), roleAllowed);
    });
  }
}

test('Manager cannot create OA or DEV through UI, create API, or bulk import', async () => {
  const { UserService } = require('../src/services/user.service');
  mock.method(UserRepository.prototype, 'findAnyByUsername', async () => null);
  const created = [];
  mock.method(UserService.prototype, 'createUser', async (input) => { created.push(input); return { ...input, _id: id }; });
  for (const [role, allowed] of [['user', true], ['trainer', true], ['leader', true], ['manager', true], ['oa', false], ['dev', false]]) {
    let status;
    await new UserController().create({ authUser: auth('manager'), body: {
      username: 'new-account', role, websiteIds: [A],
    } }, { success() { status = 201; }, error(_message, code) { status = code; } });
    assert.equal(status, allowed ? 201 : 403, role);
    assert.equal(frontendRoles.creatableRoles('manager').includes(role), allowed, role);
  }
  let result;
  await new UserController().bulkCreate({ authUser: auth('manager'), body: {
    users: [{ username: 'new-oa', role: 'oa', websiteIds: [A] }],
  } }, { success(value) { result = value; } });
  assert.equal(result.created.length, 0);
  assert.equal(result.errors.length, 1);
  assert.deepEqual(created.map((value) => value.role), ['user', 'trainer', 'leader', 'manager']);
});

for (const role of ['user', 'trainer', 'leader', 'manager', 'oa', 'dev']) {
  test(`${role}: middleware and UI grant global access only to DEV`, async () => {
    mock.method(UserModel, 'findById', () => query({ status: true, role, websites: [A] }));
    mock.method(UserModel, 'findOne', () => query({ status: true, role, websites: [A] }));
    const token = jwt.sign({ sub: id, username: 'test', role }, process.env.JWT_SECRET);
    const request = { headers: { authorization: `Bearer ${token}` } };
    await authMiddleware(request, { error: (message) => assert.fail(message) });
    assert.equal(request.authUser.fullAccess, role === 'dev');
    assert.equal(frontendRoles.isGlobalRole(role), role === 'dev');
    assert.equal(scope.docWithinScope(request.authUser, [B]), role === 'dev');
  });
}

test('a former DEV token cannot bypass the current OA scope', async () => {
  mock.method(UserModel, 'findById', () => query({ status: true, role: 'oa', websites: [A] }));
  const token = jwt.sign({ sub: id, username: 'test', role: 'dev' }, process.env.JWT_SECRET);
  const request = { headers: { authorization: `Bearer ${token}` } };
  await authMiddleware(request, { error: (message) => assert.fail(message) });
  assert.equal(request.authUser.role, 'oa');
  assert.equal(request.authUser.fullAccess, false);
});

test('missing authentication and unassigned accounts fail closed', () => {
  for (const principal of [undefined, auth('oa', []), auth('manager', [])]) {
    assert.deepEqual(normalize(scope.websiteScopeFilter(principal)), { websites: { $in: [] } });
    assert.equal(scope.docWithinScope(principal, [A]), false);
    assert.equal(scope.idsWithinScope(principal, [A]), false);
  }
});

for (const sites of [[], [A], undefined]) {
  test(`website/user queries preserve scope ${JSON.stringify(sites)}`, async () => {
    const expected = sites === undefined ? undefined : { $in: sites };
    const filters = [];
    mock.method(WebsiteModel, 'find', (filter) => { filters.push(filter); return query([]); });
    await new WebsiteRepository().findAll(sites);
    assert.deepEqual(normalize(filters.pop()), sites === undefined ? {} : { _id: expected });
    mock.method(UserModel, 'find', (filter) => { filters.push(filter); return query([]); });
    await new UserRepository().findByRole('user', undefined, sites);
    assert.deepEqual(normalize(filters.pop()), { role: 'user', ...(expected ? { websites: expected } : {}) });
    await new UserRepository().findUnassignedUsers('user', undefined, sites);
    assert.deepEqual(normalize(filters.pop()), { role: 'user', group_id: null, ...(expected ? { websites: expected } : {}) });
  });
}

test('a requested foreign site cannot override an empty scope', async () => {
  const filters = [];
  mock.method(UserModel, 'find', (filter) => { filters.push(filter); return query([]); });
  const repo = new UserRepository();
  await repo.findByRole('user', B, []);
  await repo.findUnassignedUsers('user', B, []);
  for (const filter of filters) assert.deepEqual(filter.websites, { $in: [] });
});

for (const sites of [[], [A], undefined]) {
  test(`groups and their nested users preserve scope ${JSON.stringify(sites)}`, async () => {
    let pipeline;
    mock.method(GroupModel, 'aggregate', async (value) => { pipeline = normalize(value); return []; });
    await new GroupRepository().findAllWithUsers(sites);
    const groupMatch = pipeline.find((stage) => stage.$match)?.$match;
    const users = pipeline.find((stage) => stage.$lookup?.as === 'users').$lookup.pipeline;
    if (sites === undefined) {
      assert.equal(groupMatch, undefined);
    } else {
      assert.deepEqual(groupMatch, { websites: { $in: sites } });
      assert.deepEqual(users.find((stage) => stage.$match)?.$match.websites, { $in: sites });
    }
  });
}

for (const [role, sites, expectedTotal] of [
  ...['user', 'trainer', 'leader', 'manager', 'oa'].flatMap((role) => [[role, [A], 1], [role, [], 0]]),
  ['dev', [], 2],
]) {
  test(`${role} statistics count only permitted websites`, async () => {
    const rows = [{ role: 'user', websites: [A], isConnected: true }, { role: 'user', websites: [B], isConnected: true }];
    const matches = (row, filter) => row.role === filter.role &&
      (!filter.websites || row.websites.some((site) => filter.websites.$in.map(String).includes(site))) &&
      (filter.isConnected === undefined || row.isConnected === filter.isConnected);
    mock.method(UserModel, 'aggregate', async (pipeline) => {
      const count = rows.filter((row) => matches(row, pipeline[0].$match)).length;
      return count ? [{ _id: 'user', count }] : [];
    });
    mock.method(UserModel, 'countDocuments', async (filter) => rows.filter((row) => matches(row, filter)).length);
    let result;
    await new UserController().stats({ authUser: auth(role, sites) }, {
      success: (value) => { result = value; }, error: (message) => assert.fail(message),
    });
    assert.equal(result.total, expectedTotal);
    assert.equal(result.connectedUserCount, expectedTotal);
    assert.equal(result.byRole.user ?? 0, expectedTotal);
  });
}

test('OA creation keeps its website binding and rejects no website or a foreign one', async () => {
  const { UserService } = require('../src/services/user.service');
  mock.method(UserRepository.prototype, 'findAnyByUsername', async () => null);
  const saved = [];
  mock.method(UserService.prototype, 'createUser', async (input) => {
    saved.push(input); return { ...input, _id: id };
  });
  for (const [sites, expectedStatus] of [[[A], 201], [[], 400], [[B], 403]]) {
    let status;
    await new UserController().create({
      authUser: auth('oa'), body: { username: 'new-oa', password: 'test', role: 'oa', websiteIds: sites },
    }, {
      success: (_value, _message, _meta, code) => { status = code; },
      error: (_message, code) => { status = code; },
    });
    assert.equal(status, expectedStatus);
  }
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0].websiteIds, [A]);
});

test('bulk import cannot pull a foreign account or a higher role into the viewer website', async () => {
  const { UserService } = require('../src/services/user.service');
  const updated = [];
  mock.method(UserService.prototype, 'updateUser', async (targetId) => { updated.push(targetId); });
  let existing;
  mock.method(UserRepository.prototype, 'findAnyByUsername', async () => existing);
  for (const [websites, targetRole, permitted] of [[[B], 'user', false], [[A], 'dev', false], [[A], 'user', true]]) {
    existing = { _id: id, websites, role: targetRole };
    let result;
    await new UserController().bulkCreate({ authUser: auth('leader'), body: {
      users: [{ username: 'existing', role: 'user', websiteIds: [A] }],
    } }, { success(value) { result = value; } });
    assert.equal(result.updated.length, permitted ? 1 : 0);
    assert.equal(result.errors.length, permitted ? 0 : 1);
  }
  assert.deepEqual(updated, [id]);
});

test('editing a shared group preserves users hidden by website or rank', async () => {
  const { UserService } = require('../src/services/user.service');
  const filters = [];
  mock.method(UserModel, 'updateMany', (filter) => { filters.push(normalize(filter)); return query({}); });
  const service = new UserService(new UserRepository());
  const filter = { websites: { $in: [new Types.ObjectId(A)] }, role: { $in: ['user', 'trainer'] } };
  await service.replaceUsersInGroup({ _id: id }, [id], filter);
  await service.removeGroupUsers({ _id: id }, filter);
  assert.equal(filters.length, 3);
  for (const value of filters) {
    assert.deepEqual(value.websites, { $in: [A] });
    assert.deepEqual(value.role, { $in: ['user', 'trainer'] });
  }
});

test('scoped group members cannot bypass rank visibility', async () => {
  let pipeline;
  mock.method(GroupModel, 'aggregate', async (value) => { pipeline = normalize(value); return []; });
  const { GroupController } = require('../src/controllers/group.controller');
  await new GroupController().list({ authUser: auth('trainer') }, {
    success() {}, error: (message) => assert.fail(message),
  });
  const userMatch = pipeline.find((stage) => stage.$lookup?.as === 'users').$lookup.pipeline[0].$match;
  assert.deepEqual(userMatch, { role: { $in: ['user', 'trainer'] }, websites: { $in: [A] } });
  const serverLookup = pipeline.find((stage) => stage.$lookup?.as === 'server').$lookup;
  assert.deepEqual(serverLookup.pipeline, [{ $project: { name: 1 } }]);
});

test('OA cannot read foreign screenshots by guessing a username', async () => {
  const { getScreenByUsername } = require('../src/controllers/userScreen.controller');
  mock.method(UserRepository.prototype, 'findByUsername', async () => ({ role: 'user', websites: [B] }));
  let status;
  await getScreenByUsername({
    authUser: { ...auth('oa'), canViewScreen: true }, params: { username: 'foreign-user' },
  }, { status(code) { status = code; return this; }, send() {} });
  assert.equal(status, 403);
});

test('OA with no websites cannot list screenshots', async () => {
  const { getScreens } = require('../src/controllers/userScreen.controller');
  const { UserScreen } = require('../src/models/userScreen.model');
  let userFilter, screenFilter;
  mock.method(UserModel, 'find', (value) => {
    userFilter = normalize(value); return { select: async () => [] };
  });
  mock.method(UserScreen, 'find', (value) => {
    screenFilter = value; return { select: async () => [] };
  });
  let result;
  await getScreens({ authUser: { ...auth('oa', []), canViewScreen: true } }, { send(value) { result = value; } });
  assert.deepEqual(userFilter.websites, { $in: [] });
  assert.deepEqual(screenFilter, { username: { $in: [] } });
  assert.deepEqual(result, []);
});

test('server lists and Xray operations reject every non-DEV role at the API', async () => {
  const app = require('fastify')();
  app.decorateReply('success', function (data) { return this.send({ data }); });
  app.decorateReply('error', function (message, code) { return this.code(code).send({ message }); });
  app.register(require('../src/routes/serverRoutes').default);
  const ServerModel = require('../src/models/server.model').default;
  mock.method(ServerModel, 'find', () => ({ select() { return this; }, sort: async () => [] }));
  let currentRole = 'oa';
  mock.method(UserModel, 'findById', () => query({ status: true, role: currentRole, websites: [A] }));
  mock.method(UserModel, 'findOne', () => query({ status: true, role: currentRole, websites: [A] }));
  try {
    for (const role of ['user', 'trainer', 'leader', 'manager', 'oa', 'dev']) {
      currentRole = role;
      const token = jwt.sign({ sub: id, username: 'test', role }, process.env.JWT_SECRET);
      const headers = { authorization: `Bearer ${token}` };
      const list = await app.inject({ method: 'GET', url: '/', headers });
      assert.equal(list.statusCode, role === 'dev' ? 200 : 403, `${role} server list`);
      if (role !== 'dev') {
        const result = await app.inject({ method: 'POST', url: '/xray', headers,
          payload: { serverUrl: 'https://node.example', method: 'GET', path: '/health' } });
        assert.equal(result.statusCode, 403, `${role} Xray data`);
      }
    }
    const headers = { authorization: `Bearer ${jwt.sign({ sub: id, username: 'test', role: 'dev' }, process.env.JWT_SECRET)}` };
    mock.method(ServerModel, 'findOne', () => query({ url: 'https://node.example' }));
    const axios = require('axios');
    const { env } = require('../src/env');
    const originalKey = env.XRAY_API_KEY;
    env.XRAY_API_KEY = 'test-only-key';
    try {
      let upstream;
      mock.method(axios, 'request', async (config) => { upstream = config; return { data: { active_users: 2 } }; });
      const response = await app.inject({ method: 'POST', url: '/xray', headers,
        payload: { serverUrl: 'https://node.example', method: 'GET', path: '/health' } });
      assert.equal(response.statusCode, 200);
      assert.deepEqual(response.json(), { active_users: 2 });
      assert.equal(upstream.url, 'https://node.example/health');
      assert.equal(upstream.headers['x-api-key'], 'test-only-key');
      const invalid = await app.inject({ method: 'POST', url: '/xray', headers,
        payload: { serverUrl: 'https://node.example', method: 'GET', path: '//other.example/health' } });
      assert.equal(invalid.statusCode, 400);
    } finally { env.XRAY_API_KEY = originalKey; }
  } finally { await app.close(); }
});

for (const [role, sites] of [['oa', [A]], ['oa', []], ['dev', []]]) {
  test(`${role} login only returns assigned websites ${JSON.stringify(sites)}`, async () => {
    const account = { status: true, _id: new Types.ObjectId(id), username: 'test', password: 'test', role, websites: sites };
    mock.method(UserRepository.prototype, 'findBackendByUsername', async () => account);
    mock.method(UserModel, 'updateOne', () => query({ modifiedCount: 1 }));
    let filter;
    mock.method(WebsiteModel, 'find', (value) => { filter = normalize(value); return query([]); });
    await new AuthService().adminLogin({ username: 'test', password: 'test' }, '127.0.0.1');
    assert.deepEqual(filter, role === 'dev' ? {} : { _id: { $in: sites } });
  });
}
