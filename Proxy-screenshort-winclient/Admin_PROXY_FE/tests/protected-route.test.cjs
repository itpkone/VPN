const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, nodes, storage } = require('./helpers.cjs');

// Controlled hooks let us complete HTTP responses after navigation/unmount.
function routeHarness(get) {
  const state = [];
  const effects = [];
  let index = 0;
  let pathname = '/servers';
  const react = {
    ...require('react'),
    useState(initial) {
      const i = index++;
      if (!(i in state)) state[i] = initial;
      return [state[i], next => { state[i] = typeof next === 'function' ? next(state[i]) : next; }];
    },
    useEffect(callback, deps) {
      const i = index++;
      const old = effects[i];
      if (!old || deps.some((dep, j) => dep !== old.deps[j])) {
        old?.cleanup?.();
        effects[i] = { deps, callback };
      }
    },
  };
  const Component = load('components/ProtectedRoute.tsx', {
    react,
    'react-router-dom': { Navigate: 'Navigate', useLocation: () => ({ pathname }) },
    '../api/axios': { get },
  }).default;
  return {
    render(path = pathname) {
      pathname = path;
      index = 0;
      const tree = Component({ allowedRoles: ['dev'], children: 'secure' });
      for (const effect of effects.filter(Boolean)) {
        if (effect.callback) { effect.cleanup = effect.callback(); delete effect.callback; }
      }
      return tree;
    },
    unmount() { for (const effect of effects.filter(Boolean)) effect.cleanup?.(); },
  };
}
const response = role => ({ data: { data: { user: { id: 'u', username: 'current', role, websites: ['new'] }, websites: [{ _id: 'new', name: 'New site' }] } } });
const flush = () => new Promise(resolve => setImmediate(resolve));
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }

test('guard waits for current role, updates all cached session fields and denies revoked DEV', async t => {
  const values = storage(t, { token: 'token', role: 'dev', assignedSite: '["old"]' });
  const request = deferred();
  const route = routeHarness((url) => { assert.equal(url, '/auth/me'); return request.promise; });
  assert.notEqual(route.render().props.children, 'secure');
  request.resolve(response('oa'));
  await flush();
  assert.equal(route.render().props.to, '/');
  assert.equal(values.role, 'oa');
  assert.equal(JSON.parse(values.user).username, 'current');
  assert.deepEqual(JSON.parse(values.assignedSite), ['new']);
  assert.deepEqual(JSON.parse(values.allsite), [{ _id: 'new', name: 'New site' }]);
});

test('missing cached role recovers from current principal and navigation refreshes again', async t => {
  storage(t, { token: 'token' });
  let calls = 0;
  const route = routeHarness(async () => { calls++; return response('dev'); });
  assert.notEqual(route.render().props.children, 'secure');
  await flush();
  assert.equal(route.render().props.children, 'secure');
  assert.notEqual(route.render('/settings').props.children, 'secure');
  await flush();
  assert.equal(route.render().props.children, 'secure');
  assert.equal(calls, 2);
});

test('no token redirects without requesting principal', t => {
  storage(t);
  const route = routeHarness(() => { assert.fail('must not fetch without token'); });
  assert.equal(route.render().props.to, '/login');
});

test('503 preserves session and offers retry without showing protected children', async t => {
  const values = storage(t, { token: 'token', role: 'dev' });
  let fail = true;
  const route = routeHarness(async () => { if (fail) throw { response: { status: 503, data: { message: 'Temporarily unavailable' } } }; return response('dev'); });
  route.render();
  await flush();
  const failed = route.render();
  assert.equal(values.token, 'token');
  assert.notEqual(failed.props.children, 'secure');
  const retry = nodes(failed).find(n => n.type === 'Button');
  assert.ok(retry);
  fail = false;
  retry.props.onClick();
  route.render();
  await flush();
  assert.equal(route.render().props.children, 'secure');
});

test('401 removes expired session and redirects to login', async t => {
  const values = storage(t, { token: 'token', role: 'dev' });
  const route = routeHarness(async () => { throw { response: { status: 401 } }; });
  route.render(); await flush();
  assert.equal(route.render().props.to, '/login');
  assert.equal(values.token, undefined);
});

for (const stale of ['unmount', 'logout', 'new-token', 'navigation']) {
  test(`late principal result cannot overwrite session after ${stale}`, async t => {
    const values = storage(t, { token: 'token', role: 'dev' });
    const request = deferred();
    const route = routeHarness(() => request.promise);
    route.render();
    if (stale === 'unmount') route.unmount();
    if (stale === 'logout') delete values.token;
    if (stale === 'new-token') values.token = 'different';
    if (stale === 'navigation') { route.render('/settings'); route.unmount(); }
    request.resolve(response('oa')); await flush();
    assert.equal(values.role, 'dev');
    assert.equal(values.user, undefined);
  });
}
