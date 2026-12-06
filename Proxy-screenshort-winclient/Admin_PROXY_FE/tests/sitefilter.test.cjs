const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, nodes, storage } = require('./helpers.cjs');
const component = load('components/Sitefilter.tsx').default;
for (const assigned of ['["old"]', '[]', null, 'invalid-json']) {
  test(`website options follow current scoped API even with cached assignments ${assigned}`, t => {
    storage(t, { role: 'oa', assignedSite: assigned });
    const element = component({ websites: [{ _id: 'new', name: 'Newly assigned' }], selectedSite: 'all', onChange() {} });
    assert.deepEqual(nodes(element).filter(n => n.type === 'MenuItem').map(n => n.props.value), ['all', 'new']);
  });
}
test('empty scoped API exposes no cached sites', t => {
  storage(t, { role: 'dev', assignedSite: '["old"]' });
  const element = component({ websites: [], selectedSite: 'all', onChange() {} });
  assert.deepEqual(nodes(element).filter(n => n.type === 'MenuItem').map(n => n.props.value), ['all']);
});
