const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const root = path.resolve(__dirname, '../../Admin_PROXY_FE/src');
function load(file, requireModule) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true },
  }).outputText;
  new Function('exports', 'require', code)(exports, requireModule);
  return exports;
}
const roles = load('utils/roles.ts');
const react = { createElement: (type, props, ...children) => ({ type, props: { ...props, children } }), useState: () => [false, () => {}] };
const Form = load('components/UserFormModel.tsx', name => {
  if (name === 'react') return react;
  if (name === 'react-i18next') return { useTranslation: () => ({ t: key => key }) };
  if (name === '../utils/roles') return roles;
  if (name === '../utils/groupMembership') return { canAddGroupMember: () => true };
  if (name === '@mui/material') return new Proxy({}, { get: (_, key) => key });
  return { default: name };
}).default;
function render(role, accountType, mode, formRole) {
  const tree = Form({ role, accountType, mode, formRole, open: true, availableGroups: [], availableWebsites: [], selectedWebsites: ['site'], formUsername: 'name', formName: 'Name', formPassword: 'password' });
  const nodes = [];
  function walk(node) { if (Array.isArray(node)) node.forEach(walk); else if (node?.props) { nodes.push(node); walk(node.props.children); } }
  walk(tree);
  const select = nodes.find(n => n.props.label === 'form.role');
  return { options: select.props.children.flat(Infinity).filter(Boolean).map(n => n.props.value), value: select.props.value, saveDisabled: nodes.find(n => n.props.variant === 'contained').props.disabled };
}
test('create menus show only roles the acting account may create in that account category', () => {
  const adminOptions = { dev: ['trainer','leader','manager','oa','it-hardware','dev'], manager: ['manager','leader','trainer'], leader: ['leader','trainer'], oa: ['oa'], 'it-hardware': ['it-hardware'], trainer: [], user: [] };
  for (const [actor, expected] of Object.entries(adminOptions)) {
    assert.deepEqual(render(actor, 'admin', 'create', expected[0] || '').options, expected, actor);
    assert.deepEqual(render(actor, 'user', 'create', 'user').options, ['dev','manager','leader','it-hardware'].includes(actor) ? ['user'] : [], actor);
  }
});
test('editing cannot offer conversion between VPN users and administrators', () => {
  for (const actor of ['dev','manager','leader','it-hardware']) {
    assert.deepEqual(render(actor, 'user', 'edit', 'user').options, ['user'], actor);
    assert(!render(actor, 'admin', 'edit', actor === 'it-hardware' ? actor : 'trainer').options.includes('user'), actor);
  }
  assert.deepEqual(render('oa', 'admin', 'edit', 'leader').options, ['leader']);
});
test('an invalid or no-longer-manageable selection cannot be displayed or submitted', () => {
  for (const [actor, mode, target] of [['manager','create','dev'], ['leader','edit','dev'], ['it-hardware','edit','dev'], ['oa','edit','dev'], ['trainer','create','trainer']]) {
    const form = render(actor, 'admin', mode, target);
    assert(!form.options.includes(target), actor);
    assert.equal(form.value, '', actor);
    assert.equal(form.saveDisabled, true, actor);
  }
});
