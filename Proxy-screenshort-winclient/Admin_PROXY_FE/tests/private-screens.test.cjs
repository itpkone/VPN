const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, nodes, storage } = require('./helpers.cjs');

test('metadata forwards cancellation to prevent stale user results', async () => {
  let config;
  const service = load('service/staff.ts', { '../api/axios': { get: async (_, value) => { config = value; return { data: {} }; } } });
  const signal = new AbortController().signal;
  await service.getScreenByName('user', {}, signal);
  assert.equal(config.signal, signal);
});

function mountViewer(t, service) {
  const values = storage(t, { token: 'session' });
  const listeners = new Map();
  const originalWindow = global.window;
  global.window = { addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name) };
  const states = [];
  const effects = [];
  let stateIndex = 0;
  let effectIndex = 0;
  let pending = [];
  const react = {
    useMemo: fn => fn(),
    useState(initial) {
      const index = stateIndex++;
      if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial;
      return [states[index], next => { states[index] = typeof next === 'function' ? next(states[index]) : next; }];
    },
    useEffect(fn, deps) {
      const index = effectIndex++;
      const previous = effects[index];
      if (!previous || deps.some((value, i) => value !== previous.deps[i])) {
        pending.push(() => { previous?.cleanup?.(); effects[index] = { deps, cleanup: fn() }; });
      }
    },
  };
  const Viewer = load('components/UserScreenDialog.tsx', {
    react, '../service/staff': service, 'react-image-gallery': 'ImageGallery', 'react-image-gallery/styles/image-gallery.css': {},
  }).default;
  const props = { open: true, username: 'alice', onClose() {} };
  const unmount = () => { effects.forEach(effect => effect.cleanup?.()); effects.length = 0; };
  t.after(() => { unmount(); global.window = originalWindow; });
  return {
    props, values, listeners, unmount,
    render() { stateIndex = 0; effectIndex = 0; pending = []; return Viewer(props); },
    commit() { const work = pending; pending = []; work.forEach(fn => fn()); },
  };
}
function metadata(username, page = 1) {
  const id = username === 'alice' ? '0123456789abcdef01234567' : 'abcdef0123456789abcdef01';
  const file = `https://public.example/screens/${username}/${page}.jpg`;
  return { data: [{ _id: id, username, createdAt: '2026-11-15T01:00:00Z', files: [{ file, thumbnail: file }] }], pagination: { page, limit: 50, total: 100, totalPages: 2 } };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

for (const transition of ['close', 'username', 'page', 'logout', 'unmount']) {
  test(`${transition} clears displayed screenshots loaded directly from public R2`, async t => {
    const viewer = mountViewer(t, {
      getScreenByName: async (username, params) => metadata(username, params.page),
      getScreenImage: () => assert.fail('Public images must not use authenticated API'),
    });
    viewer.render(); viewer.commit(); await tick();
    let tree = viewer.render();
    const url = nodes(tree).find(node => node.props?.component === 'img').props.src;
    assert.equal(url, 'https://public.example/screens/alice/1.jpg');
    const gallery = nodes(tree).find(node => node.type === 'ImageGallery');
    assert.equal(gallery.props.items[0].original, url);
    assert.equal(nodes(gallery.props.items[0].renderItem())[0].props.src, url);
    nodes(tree).find(node => node.type === 'ToggleButtonGroup').props.onChange(null, 'list');
    tree = viewer.render();
    assert.equal(nodes(tree).find(node => node.props?.component === 'img').props.src, url);
    if (transition === 'close') viewer.props.open = false;
    if (transition === 'username') viewer.props.username = 'bob';
    if (transition === 'page') nodes(tree).find(node => node.type === 'Pagination').props.onChange(null, 2);
    if (transition === 'logout') { delete viewer.values.token; viewer.listeners.get('storage')(); }
    if (transition === 'unmount') viewer.unmount();
    else {
      tree = viewer.render();
      assert.equal(nodes(tree).some(node => node.props?.component === 'img'), false);
      viewer.commit();
    }
    assert.equal(url.startsWith('https://public.example/'), true);
  });
}

test('late metadata for a previous username cannot replace the new user screenshots', async t => {
  let resolveAlice;
  let aliceSignal;
  const viewer = mountViewer(t, {
    getScreenByName: (username, params, signal) => username === 'alice'
      ? new Promise(resolve => { resolveAlice = resolve; aliceSignal = signal; })
      : Promise.resolve(metadata(username, params.page)),
    getScreenImage: () => assert.fail('Public images must not use authenticated API'),
  });
  viewer.render(); viewer.commit();
  viewer.props.username = 'bob';
  viewer.render(); viewer.commit(); await tick();
  assert.equal(aliceSignal.aborted, true);
  resolveAlice(metadata('alice'));
  await tick();
  const tree = viewer.render();
  const url = nodes(tree).find(node => node.props?.component === 'img').props.src;
  assert.equal(url, 'https://public.example/screens/bob/1.jpg');
});
