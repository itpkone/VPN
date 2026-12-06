// Run: node --test -r ts-node/register/transpile-only tests/dashboard.test.cjs
const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const axios = require('axios');
const { UserModel } = require('../src/models/user.model');
const { GroupModel } = require('../src/models/group.model');
const ServerModel = require('../src/models/server.model').default;
const A = '000000000000000000000001';
const B = '000000000000000000000002';
const G = '000000000000000000000003';
const S = '000000000000000000000004';
const T = '000000000000000000000005';
const normalize = (value) => JSON.parse(JSON.stringify(value));
const chain = (data) => ({ select() { return this; }, sort() { return this; }, lean: async () => data, exec: async () => data });
process.env.JWT_SECRET = 'dashboard-test-only';
afterEach(() => mock.restoreAll());

for (const role of ['user', 'trainer', 'leader', 'manager', 'oa', 'dev']) {
  for (const sites of [[A], []]) {
    test(`${role} dashboard with ${sites.length} websites`, async () => {
      const app = require('fastify')();
      app.decorateReply('success', function(data) { return this.send({ data }); });
      app.decorateReply('error', function(message, code) { return this.code(code).send({ message }); });
      app.register(require('../src/routes/serverRoutes').default);
      const principal = { status: true, role, websites: sites };
      mock.method(UserModel, 'findById', () => chain(principal));
      mock.method(UserModel, 'findOne', () => chain(principal));
      mock.method(GroupModel, 'find', (filter) => {
        assert.deepEqual(normalize(filter), { websites: { $in: sites } });
        return chain(sites.length ? [{ _id: G, server: S }] : []);
      });
      mock.method(ServerModel, 'find', (filter) => {
        assert.deepEqual(normalize(filter), role === 'dev' ? {} : { _id: { $in: sites.length ? [S] : [] } });
        const servers = [{ _id: S, name: 'Own/shared node', url: 'https://own.example' }];
        if (role === 'dev') servers.push({ _id: T, name: 'Foreign node', url: 'https://foreign.example' });
        return chain(role === 'dev' || sites.length ? servers : []);
      });
      // Legacy connection flags are not maintained by the VPN client.
      mock.method(UserModel, 'countDocuments', async () => 0);
      let upstreamCalls = 0;
      mock.method(axios, 'get', async () => {
        upstreamCalls++;
        return { data: { xray: 'running', active_users: 999, active_connections: 9999, cpu_pct: 50,
          net_rx_bps: 123456, details: { tls_cert_expires_in_days: 30, internal: 'private' } } };
      });
      try {
        const token = jwt.sign({ sub: B, username: 'test', role }, process.env.JWT_SECRET);
        const result = await app.inject({ method: 'GET', url: '/dashboard', headers: { authorization: `Bearer ${token}` } });
        assert.equal(result.statusCode, role === 'user' ? 403 : 200);
        if (role === 'user') { assert.equal(upstreamCalls, 0); return; }
        const data = result.json().data;
        assert.equal(data.length, role === 'dev' ? 2 : sites.length ? 1 : 0);
        if (data.length) {
          assert.deepEqual(Object.keys(data[0]).sort(), ['_id', 'health', 'name']);
          if (role === 'dev') assert.equal(data[0].health.active_users, 999);
          else assert.deepEqual(data[0].health, { xray: 'running', active_users: 999, details: { tls_cert_expires_in_days: 30 } });
        }
        assert.equal(upstreamCalls, data.length);
      } finally { await app.close(); }
    });
  }
}
