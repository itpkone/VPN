const { test } = require('node:test');
const assert = require('node:assert/strict');
const { selectOverlay, sourceArchivePaths } = require('../../scripts/prepare-oa-release.cjs');

test('release excludes pre-existing login changes and includes only reviewed integration paths', () => {
  const result = selectOverlay(['BE_PROXY/src/middlewares/auth.ts', 'BE_PROXY/src/services/auth.service.ts', 'BE_PROXY/tests/admin-security.test.cjs', 'BE_PROXY/src/routes/oaSync.route.ts']);
  assert.deepEqual(result, ['BE_PROXY/src/routes/oaSync.route.ts']);
});
test('release fails closed for unreviewed client/server changes and credentials', () => {
  for (const file of ['Win_client/a.cs', 'BE_XRAY_CLIENT/src/app.ts', 'BE_PROXY/.env', 'BE_PROXY/src/controllers/auth.controller.ts']) {
    assert.throws(() => selectOverlay([file]), /Unreviewed path/);
  }
});

test('source archive excludes tracked env, stale dist zip and compiled output before export', () => {
  assert.deepEqual(sourceArchivePaths(['BE_PROXY/.env', 'BE_PROXY/src/server.ts', 'BE_PROXY/package.json', 'Admin_PROXY_FE/admin-fe-dist.zip', 'Admin_PROXY_FE/dist/index.html', 'Admin_PROXY_FE/src/App.tsx']), ['BE_PROXY/src', 'BE_PROXY/package.json', 'Admin_PROXY_FE/src']);
  assert.throws(() => sourceArchivePaths(['BE_PROXY/src/.env']), /Credential inside source/);
});

test('separate-admin release explicitly includes reviewed authentication and migration changes',()=>{
 const files=['BE_PROXY/src/middlewares/auth.ts','BE_PROXY/src/services/auth.service.ts','BE_PROXY/src/models/adminAccount.model.ts','scripts/admin-account-migration.cjs'];
 assert.deepEqual(selectOverlay(files,{separateAdmins:true}),[...files].sort());
 assert.throws(()=>selectOverlay(['BE_PROXY/src/models/adminAccount.model.ts']),/requires --separate-admin/);
});
