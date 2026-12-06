// Run: node --test -r ts-node/register/transpile-only tests/infra-admin.test.cjs
const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const fastify = require('fastify');
const axios = require('axios');
const Server = require('../src/models/server.model').default;
const { GroupModel: Group } = require('../src/models/group.model');
const { UserModel: User } = require('../src/models/user.model');
const { WebsiteModel: Website } = require('../src/models/website.model');
const { Setting } = require('../src/models/setting.model');
const { ServerController } = require('../src/controllers/server.controller');
const { WebsiteController } = require('../src/controllers/website.controller');
const { dashboardServers } = require('../src/controllers/dashboard.controller');
const settings = require('../src/controllers/setting.controller');
const schemas = require('../src/schemas/setting.schema');
const ID = '000000000000000000000004';
const TOKEN = 'test-install-token';
const query = (data) => ({ select() { return this; }, sort() { return this; },
  lean: async () => data, exec: async () => data, then(resolve, reject) { return Promise.resolve(data).then(resolve, reject); } });
const node = (extra = {}) => ({ _id: ID, name: 'Node', domain: 'node.example.com', url: 'https://node.example.com',
  port: 8443, mongoPass: 'secret', installToken: TOKEN, installTokenExpiresAt: new Date(Date.now() + 60000), ...extra });
const reply = () => ({ code: 200, data: undefined, success(data) { this.data = data; return this; },
  error(_message, code) { this.code = code; return this; }, status(code) { this.code = code; return this; },
  send(data) { this.data = data; return this; } });
function app() {
  const instance = fastify();
  instance.decorateReply('success', function(data) { return this.send({ data }); });
  instance.decorateReply('error', function(message, code) { return this.code(code).send({ message }); });
  return instance;
}
afterEach(() => mock.restoreAll());

test('register route rejects missing, expired, or incorrect tokens even for installed nodes', async () => {
  const instance = app();
  instance.register(require('../src/routes/serverRoutes').default);
  let record = node({ installedAt: new Date() });
  mock.method(Server, 'findById', () => query(record));
  mock.method(Server, 'findOneAndUpdate', () => assert.fail('must not write'));
  try {
    for (const [token, changes] of [[undefined, {}], ['wrong', {}], [TOKEN, { installTokenExpiresAt: new Date(0) }],
      [TOKEN, { installToken: null }]]) {
      record = node({ installedAt: new Date(), ...changes });
      const result = await instance.inject({ method: 'POST', url: '/register',
        payload: { serverId: ID, url: record.url, ...(token ? { installToken: token } : {}) } });
      assert.equal(result.statusCode, 401);
    }
  } finally { await instance.close(); }
});

test('registration accepts HTTPS configured domain only and never writes unsafe URLs', async () => {
  let record = node();
  mock.method(Server, 'findById', () => query(record));
  mock.method(Server, 'findOneAndUpdate', () => assert.fail('must not write'));
  for (const [url, domain] of [
    ['http://node.example.com', 'node.example.com'], ['https://attacker.example.com', 'node.example.com'],
    ['https://127.0.0.1', '127.0.0.1'], ['https://localhost', 'localhost'], ['https://node.local', 'node.local'],
    ['https://user:pass@node.example.com', 'node.example.com'], ['https://node.example.com:8443', 'node.example.com'],
    ['https://node.example.com/path', 'node.example.com'], ['https://node.example.com?target=other', 'node.example.com'],
  ]) {
    record = node({ domain });
    const response = reply();
    await new ServerController().register({ body: { serverId: ID, url, installToken: TOKEN }, headers: {} }, response);
    assert.equal(response.code, 400, url);
  }
});

test('concurrent registrations atomically consume a token once and expose safe metadata only', async () => {
  const record = node({ installedAt: new Date(0) });
  mock.method(Server, 'findById', () => query({ ...record }));
  let consumed = false;
  mock.method(Server, 'findOneAndUpdate', async (filter, update) => {
    assert.equal(filter._id, ID);
    assert.equal(filter.domain, record.domain);
    assert.equal(filter.installToken, TOKEN);
    assert.ok(filter.installTokenExpiresAt.$gt instanceof Date);
    assert.equal(update.$set.installToken, null);
    assert.equal(update.$set.installTokenExpiresAt, null);
    if (consumed) return null;
    consumed = true;
    return { ...record, ...update.$set };
  });
  const responses = [reply(), reply()];
  await Promise.all(responses.map((response) => new ServerController().register({
    body: { serverId: ID, url: record.url }, headers: { 'x-install-token': TOKEN },
  }, response)));
  assert.deepEqual(responses.map(r => r.code).sort(), [200, 401]);
  const data = responses.find(r => r.code === 200).data;
  assert.deepEqual(Object.keys(data).sort(), ['_id', 'domain', 'installedAt', 'name', 'port', 'status', 'url']);
  assert.equal(data.url, record.url);
});

test('install script still rejects anonymous and expired token access', async () => {
  mock.method(Server, 'findById', () => query(node({ ip: '203.0.113.10', installTokenExpiresAt: new Date(0) })));
  for (const token of [undefined, TOKEN]) {
    const response = reply();
    await new ServerController().installScript({ params: { id: ID }, query: { token }, headers: {} }, response);
    assert.equal(response.code, 401);
  }
});

test('server deletion rejects a group reference and deletes an unused node', async () => {
  mock.method(Server, 'findById', () => query(node()));
  let referenced = true, deletions = 0;
  mock.method(Group, 'exists', async (filter) => { assert.deepEqual(filter, { server: ID }); return referenced ? { _id: ID } : null; });
  mock.method(Server, 'findByIdAndDelete', () => { deletions++; return query({}); });
  for (const expected of [409, 200]) {
    const response = reply();
    await new ServerController().remove({ params: { id: ID } }, response);
    assert.equal(response.code, expected);
    referenced = false;
  }
  assert.equal(deletions, 1);
});

test('website deletion checks both group and user references', async () => {
  mock.method(Website, 'findById', () => query({ _id: ID }));
  let group, user, deletions = 0;
  mock.method(Group, 'exists', async (filter) => { assert.deepEqual(filter, { websites: ID }); return group; });
  mock.method(User, 'exists', async (filter) => { assert.deepEqual(filter, { websites: ID }); return user; });
  mock.method(Website, 'findByIdAndDelete', () => { deletions++; return query({}); });
  for (const [g, u, expected] of [[{}, null, 409], [null, {}, 409], [null, null, 200]]) {
    group = g; user = u;
    const response = reply();
    await new WebsiteController().delete({ params: { id: ID } }, response);
    assert.equal(response.code, expected);
  }
  assert.equal(deletions, 1);
});

test('dashboard preserves valid 503 health and scoped fields but rejects error envelopes', async () => {
  mock.method(Group, 'find', () => query([{ server: ID }]));
  mock.method(Server, 'find', () => query([node()]));
  const valid = { status: 'unhealthy', xray: 'running', active_users: 4, cpu_pct: 22,
    details: { tls_cert_expires_in_days: 2, internal: 'dev-only' } };
  let status = 503, data = valid;
  mock.method(axios, 'get', async () => { throw { isAxiosError: true, response: { status, data } }; });
  for (const role of ['dev', 'oa']) {
    const response = reply();
    await dashboardServers({ authUser: { role, fullAccess: role === 'dev', websites: [ID] } }, response);
    assert.deepEqual(response.data[0].health, role === 'dev' ? valid : {
      xray: 'running', active_users: 4, details: { tls_cert_expires_in_days: 2 },
    });
  }
  for (const [code, body] of [[500, valid], [503, '<html>Unavailable</html>'], [503, { message: 'Unavailable' }],
    [503, { xray: 'running', active_users: -1 }], [503, { xray: 'unknown', active_users: 1 }]]) {
    status = code; data = body;
    const response = reply();
    await dashboardServers({ authUser: { role: 'dev', fullAccess: true } }, response);
    assert.equal(response.data[0].health, null);
  }
});

test('settings HTTP schemas reject invalid intervals before writing; model validates too', async () => {
  const instance = app();
  instance.post('/', { schema: schemas.createSettingSchema }, settings.createSetting);
  instance.patch('/:id', { schema: schemas.updateSettingSchema }, settings.updateSetting);
  mock.method(Setting, 'exists', () => assert.fail('invalid request reached database'));
  mock.method(Setting, 'findById', () => assert.fail('invalid request reached database'));
  try {
    for (const interval of [0, -1, 1.5, 86401, Number.MAX_SAFE_INTEGER + 1]) {
      for (const method of ['POST', 'PATCH']) {
        const result = await instance.inject({ method, url: method === 'POST' ? '/' : `/${ID}`, payload: { interval } });
        assert.equal(result.statusCode, 400, `${method} ${interval}`);
      }
      assert.ok(new Setting({ interval }).validateSync());
    }
    for (const interval of [1, 86400]) assert.equal(new Setting({ interval }).validateSync(), undefined);
  } finally { await instance.close(); }
});

test('settings creation refuses existing rows and concurrent duplicate inserts', async () => {
  let existing = { _id: ID }, writes = 0, inserted = false;
  mock.method(Setting, 'exists', async () => existing);
  mock.method(Setting.prototype, 'save', async function() {
    writes++;
    assert.equal(String(this._id), '000000000000000000000001');
    if (inserted) throw { code: 11000 };
    inserted = true;
    return this;
  });
  const duplicate = reply();
  await settings.createSetting({ body: { interval: 10 } }, duplicate);
  assert.equal(duplicate.code, 409);
  assert.equal(writes, 0);
  existing = null;
  const responses = [reply(), reply()];
  await Promise.all(responses.map(response => settings.createSetting({ body: { interval: 10 } }, response)));
  assert.deepEqual(responses.map(r => r.code).sort(), [200, 409]);
});
