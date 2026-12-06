const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const Fastify = require('fastify'), jwt = require('jsonwebtoken');
const { canViewScreenRole } = require('../src/utils/rank');
const { AdminAccountModel } = require('../src/models/adminAccount.model');
const { UserModel } = require('../src/models/user.model');
const controller = require('../src/controllers/userScreen.controller');
const routes = require('../src/routes/userScreen.route').default;
const frontend = {};
new Function('exports', ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../../Admin_PROXY_FE/src/utils/roles.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText)(frontend);
const allowed = ['dev', 'manager', 'leader', 'oa', 'trainer'];
const denied = ['it-hardware', 'admin', 'user', '', 'unknown'];
afterEach(() => mock.restoreAll());

test('approved roles including trainer can view screenshots in backend and frontend', () => {
  for (const role of [...allowed, ...denied]) {
    assert.equal(canViewScreenRole(role), allowed.includes(role), `backend: ${role}`);
    assert.equal(frontend.canViewScreen(role), allowed.includes(role), `frontend: ${role}`);
  }
});

test('both screenshot endpoints allow trainer tokens and reject unapproved roles', async () => {
  process.env.JWT_SECRET = 'screenshot-access-test-only';
  process.env.SEPARATE_ADMIN_ACCOUNTS = 'true';
  let principal;
  mock.method(AdminAccountModel, 'findOne', () => ({ exec: async () => principal }));
  mock.method(UserModel, 'findOne', () => ({ exec: async () => principal }));
  const reached = async (request) => { assert.equal(request.authUser.canViewScreen, true); return { reached: true }; };
  mock.method(controller, 'getScreens', reached);
  mock.method(controller, 'getScreenByUsername', reached);
  const app = Fastify();
  app.decorateReply('error', function(message, status) { return this.code(status).send({ message }); });
  await app.register(routes);
  try {
    for (const role of [...allowed, 'it-hardware', 'admin', 'user']) {
      principal = { _id: '000000000000000000000001', username: 'test', role, websites: [] };
      const token = jwt.sign({ sub: String(principal._id), username: 'test', role }, process.env.JWT_SECRET);
      for (const url of ['/getscreens', '/getscreenbyname/test']) {
        const result = await app.inject({ url, headers: { authorization: `Bearer ${token}` } });
        if (allowed.includes(role)) assert.equal(result.statusCode, 200, `${role}: ${url}`);
        else assert.ok([401, 403].includes(result.statusCode), `${role}: ${url} returned ${result.statusCode}`);
      }
    }
  } finally { await app.close(); }
});

test('trainer stays read-only and screenshot scope remains its website and rank', async () => {
  const { isReadOnlyRole, canMutate } = require('../src/utils/rank');
  const { accountScopeFilter } = require('../src/utils/scope');
  const { UserRepository } = require('../src/repositories/user.repository');
  const website = '000000000000000000000011';
  const otherWebsite = '000000000000000000000012';
  const auth = { role: 'trainer', websites: [website], fullAccess: false, canViewScreen: canViewScreenRole('trainer') };
  assert.equal(isReadOnlyRole('trainer'), true);
  assert.equal(canMutate('trainer'), false);
  assert.deepEqual(JSON.parse(JSON.stringify(accountScopeFilter(auth))), { websites: { $in: [website] }, role: { $in: ['user', 'trainer'] } });
  let target;
  mock.method(UserRepository.prototype, 'findByUsername', async () => target);
  for (target of [{ role: 'user', websites: [otherWebsite] }, { role: 'manager', websites: [website] }]) {
    let status, body;
    const reply = { status(value) { status = value; return this; }, send(value) { body = value; return this; } };
    await controller.getScreenByUsername({ authUser: auth, params: { username: 'target' }, query: {} }, reply);
    assert.equal(status, 403);
    assert.equal(body.message, 'Outside your scope');
  }
});
