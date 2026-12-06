const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const ts = require('typescript');
function load(file, mocks = {}) {
  const result = {};
  new Function('exports', 'require', ts.transpileModule(readFileSync(resolve(__dirname, '../src', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText)(result, name => {
    if (name in mocks) return mocks[name];
    if (name === '@mui/material') return new Proxy({}, { get: (_, key) => key });
    if (name === 'react-i18next') return { useTranslation: () => ({ t: key => key }) };
    if (name.startsWith('@mui/icons-material/')) return name.split('/').at(-1);
    if (name.startsWith('../utils/')) return load('utils/' + name.split('/').at(-1) + '.ts');
    if (name.startsWith('../components/') || name.startsWith('../pages/')) return name.split('/').at(-1);
    if (name.startsWith('../service/')) return {};
    return require(name);
  });
  return result;
}
function nodes(element) {
  if (Array.isArray(element)) return element.flatMap(nodes);
  return element && typeof element === 'object' ? [element, ...nodes(element.props?.children)] : [];
}
function hooks(overrides = {}) {
  let index = 0;
  const states = [];
  return { states, react: { ...require('react'), useEffect() {}, useMemo: f => f(), useState(initial) {
    const i = index++;
    states[i] = i in overrides ? overrides[i] : initial;
    return [states[i], value => { states[i] = value; }];
  } } };
}
function storage(t, values = {}) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => values[key] ?? null,
    setItem: (key, value) => { values[key] = value; },
    removeItem: key => { delete values[key]; },
    clear: () => { for (const key of Object.keys(values)) delete values[key]; },
  } });
  t.after(() => original ? Object.defineProperty(globalThis, 'localStorage', original) : delete globalThis.localStorage);
  return values;
}
module.exports = { load, nodes, hooks, storage };
