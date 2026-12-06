const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, nodes, hooks, storage } = require('./helpers.cjs');
test('server list route requires DEV', () => {
  const route = load('routes/AppRoutes.tsx', { 'react-router-dom': { BrowserRouter: 'Router', Routes: 'Routes', Route: 'Route', Navigate: 'Navigate' } }).default();
  assert.deepEqual(nodes(route).find(n => n.props?.path === '/servers').props.element.props.allowedRoles, ['dev']);
});
for (const status of [401, 503]) {
  test(`${status} rejects the original request and only 401 clears session`, async t => {
    const values = storage(t, { token: 'token', role: 'dev' });
    const axios = require('axios');
    const client = axios.create();
    const instance = load('api/axios.ts', {
      axios: { create: () => client }, sweetalert2: { fire() {} }, '../configs/url.config': { Endpoint: '' },
    }).default;
    const originalTimer = global.setTimeout;
    global.setTimeout = () => 123;
    t.after(() => { global.setTimeout = originalTimer; });
    const error = { config: {}, response: { status, data: { message: 'server message' } } };
    await assert.rejects(instance.get('/test', { adapter: async () => { throw error; } }), e => e === error);
    assert.equal(values.token, status === 401 ? undefined : 'token');
  });
}
for (const role of ['oa', 'trainer', 'leader', 'manager', 'dev']) {
  test(`group edit permission for ${role}`, t => {
    storage(t, { role });
    const { react } = hooks({ 1: [{ _id: 'g', name: 'Group', users: [] }] });
    const tree = load('pages/GroupManagement.tsx', { react }).default();
    assert.equal(nodes(tree).some(n => n.type === 'Edit'), ['leader', 'manager', 'dev'].includes(role));
  });
  test(`blocklist mutation controls for ${role}`, t => {
    storage(t, { role });
    const { react } = hooks({ 0: ['example.com'] });
    const tree = load('pages/DomainManagement.tsx', { react }).default();
    const visible = nodes(tree);
    assert.equal(visible.some(n => n.type === 'Button' && n.props.children === 'blacklistManagement.addBlacklist'), role === 'dev');
    assert.equal(visible.some(n => n.type === 'Button' && n.props.children === 'Update Blocklist'), role === 'dev');
    assert.equal(visible.some(n => n.type === 'Delete'), role === 'dev');
  });
}
for (const interval of [NaN, Infinity, 0, -1, 1.5, 86401, 1, 86400]) {
  test(`interval save validation for ${interval}`, () => {
    const tree = load('components/SettingFormModel.tsx').default({ formInterval: interval });
    const save = nodes(tree).find(n => n.type === 'Button' && n.props.children === 'common.save');
    assert.equal(Boolean(save.props.disabled), ![1, 86400].includes(interval));
  });
}
test('create and update preserve API validation errors', async () => {
  const error = { response: { data: { message: 'Username already exists' } } };
  const service = load('service/user.ts', { '../api/axios': { post: async () => { throw error; }, patch: async () => { throw error; } } });
  await assert.rejects(service.createUser({}), e => e === error);
  await assert.rejects(service.updateUser('id', {}), e => e === error);
});
for (const missing of ['formUsername', 'formName', 'formPassword']) {
  test(`create form rejects missing ${missing}`, () => {
    const { react } = hooks();
    const tree = load('components/UserFormModel.tsx', { react }).default({ mode: 'create', formUsername: 'valid', formName: 'Valid', formPassword: 'secret', [missing]: '   ', formRole: 'dev', role: 'dev', availableGroups: [], selectedWebsites: [], availableWebsites: [] });
    assert.equal(nodes(tree).find(n => n.type === 'Button' && n.props.children === 'common.create').props.disabled, true);
  });
}
for (const failure of [false, true]) {
  test(`user create sends null group and keeps form on failure=${failure}`, async t => {
    storage(t, { role: 'dev' });
    const { react, states } = hooks({ 4: true, 7: 'newuser', 8: 'New User', 9: 'password' });
    let payload;
    const service = { createUser: async data => { payload = data; if (failure) throw new Error('Duplicate'); }, getUsers: async () => ({ data: {} }) };
    const originalLog = console.error; console.error = () => {};
    t.after(() => { console.error = originalLog; });
    const tree = load('pages/UserManagement.tsx', { react, '../service/user': service }).default();
    await nodes(tree).find(n => n.type === 'UserFormModel' && n.props.mode === 'create').props.onSubmit();
    assert.equal(payload.group_id, null);
    assert.equal(states[4], failure);
  });
}
