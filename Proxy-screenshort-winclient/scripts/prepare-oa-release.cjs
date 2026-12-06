// Prepare source only. Never builds, uploads, edits the working tree, or starts services.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const excluded = new Set([
  'BE_PROXY/src/middlewares/auth.ts',
  'BE_PROXY/src/services/auth.service.ts',
  'BE_PROXY/tests/admin-security.test.cjs',
]);
const separation = new Set([
  ...excluded, 'BE_PROXY/src/models/adminAccount.model.ts',
  'BE_PROXY/src/repositories/user.repository.ts', 'BE_PROXY/src/services/user.service.ts',
  'BE_PROXY/tests/separate-admin.test.cjs', 'BE_PROXY/tests/admin-account-migration.test.cjs',
  'scripts/admin-account-migration.cjs', 'docs/admin-user-separation-plan.md',
  'docs/admin-user-separation-rollout.md',
]);
const allowed = new Set([
  'Admin_PROXY_FE/src/components/Sidebar.tsx',
  'Admin_PROXY_FE/src/components/UserFormModel.tsx',
  'Admin_PROXY_FE/src/locales/en.json', 'Admin_PROXY_FE/src/locales/id.json',
  'Admin_PROXY_FE/src/locales/th.json', 'Admin_PROXY_FE/src/locales/zh.json',
  'Admin_PROXY_FE/src/pages/UserManagement.tsx', 'Admin_PROXY_FE/src/routes/AppRoutes.tsx',
  'Admin_PROXY_FE/src/service/user.ts',
  'BE_PROXY/src/contracts/user.contracts.ts', 'BE_PROXY/src/controllers/user.controller.ts',
  'BE_PROXY/src/models/group.model.ts', 'BE_PROXY/src/models/user.model.ts',
  'BE_PROXY/src/routes/index.ts', 'BE_PROXY/src/routes/oaSync.route.ts',
  'BE_PROXY/src/routes/readiness.route.ts', 'BE_PROXY/src/services/oaSync.service.ts',
  'BE_PROXY/src/routes/oaScreenshots.route.ts', 'BE_PROXY/src/controllers/userScreen.controller.ts',
  'BE_PROXY/src/models/userScreen.model.ts', 'BE_PROXY/tests/oa-screenshots.test.cjs',
  'BE_PROXY/tests/screenshot-owner.test.cjs',
  'BE_PROXY/src/services/oaSync.store.ts', 'BE_PROXY/src/db/mongo.ts',
  'BE_PROXY/src/services/oaIdentityMapping.ts',
  'BE_PROXY/src/server.ts', 'BE_PROXY/src/utils/safeRollout.ts',
  'BE_PROXY/tests/account-type.test.cjs', 'BE_PROXY/tests/oa-sync-route.test.cjs',
  'BE_PROXY/tests/oa-sync-store.test.cjs', 'BE_PROXY/tests/oa-sync.test.cjs',
  'BE_PROXY/tests/oa-mapping.test.cjs',
  'BE_PROXY/src/services/oaDelete.service.ts', 'BE_PROXY/src/routes/oaDelete.route.ts',
  'BE_PROXY/tests/oa-delete.test.cjs', 'BE_PROXY/tests/oa-delete-route.test.cjs',
  'BE_PROXY/tests/manual-mapping-apply.test.cjs', 'scripts/apply-oa-mapping.cjs',
  'BE_PROXY/tests/safe-rollout.test.cjs', 'BE_PROXY/tests/release-source.test.cjs',
  'plan.md', 'How-to-deploy', 'docs/oa-safe-rollout.md', 'scripts/prepare-oa-release.cjs',
]);

function selectOverlay(changed, { separateAdmins = false } = {}) {
  return [...new Set(changed)].filter(file => {
    if (separation.has(file) && separateAdmins) return true;
    if (excluded.has(file)) return false;
    if (separation.has(file)) throw new Error(`Path requires --separate-admin: ${file}`);
    if (!allowed.has(file)) throw new Error(`Unreviewed path: ${file}`);
    return true;
  }).sort();
}

function sourceArchivePaths(tracked) {
  const roots = [
    'BE_PROXY/src', 'BE_PROXY/tests', 'BE_PROXY/scripts', 'BE_PROXY/package.json',
    'BE_PROXY/package-lock.json', 'BE_PROXY/tsconfig.json',
    'Admin_PROXY_FE/src', 'Admin_PROXY_FE/public', 'Admin_PROXY_FE/package.json',
    'Admin_PROXY_FE/package-lock.json', 'Admin_PROXY_FE/index.html',
    'Admin_PROXY_FE/tsconfig.json', 'Admin_PROXY_FE/tsconfig.app.json', 'Admin_PROXY_FE/tsconfig.node.json',
    'Admin_PROXY_FE/vite.config.ts', 'Admin_PROXY_FE/eslint.config.js',
  ];
  const selected = roots.filter(root => tracked.some(file => file === root || file.startsWith(root + '/')));
  const credential = /(?:^|\/)(?:\.env(?:\..*)?|CREDENTIALS.*|deploy_data.*|.*\.(?:pem|ppk|key))$/i;
  if (tracked.some(file => selected.some(root => file === root || file.startsWith(root + '/')) && credential.test(file))) {
    throw new Error('Credential inside source directory; refusing export');
  }
  return selected;
}

function prepare() {
  const root = path.resolve(__dirname, '..');
  const git = args => execFileSync('git', args, { cwd: root, maxBuffer: 16 * 1024 * 1024 });
  const base = git(['rev-parse', 'HEAD']).toString().trim();
  const changed = [...git(['diff', '--name-only', '-z', 'HEAD']).toString().split('\0'),
    ...git(['ls-files', '--others', '--exclude-standard', '-z']).toString().split('\0')].filter(Boolean);
  const separateAdmins = process.argv.includes('--separate-admin');
  const overlay = selectOverlay(changed, { separateAdmins });
  const tracked = git(['ls-tree', '-r', '--name-only', base, '--', 'BE_PROXY', 'Admin_PROXY_FE']).toString().trim().split('\n');
  const archivePaths = sourceArchivePaths(tracked);
  for (const file of overlay) {
    if (!fs.lstatSync(path.join(root, file)).isFile()) throw new Error(`Not a regular source file: ${file}`);
  }
  const output = path.join(root, 'artifacts', `oa-source-${Date.now()}`);
  fs.mkdirSync(output, { recursive: true });
  const archive = path.join(output, 'baseline.tar');
  git(['archive', '--format=tar', `--output=${archive}`, base, '--', ...archivePaths]);
  execFileSync('tar', ['-xf', archive, '-C', output]);
  fs.unlinkSync(archive);
  const hash = data => crypto.createHash('sha256').update(data).digest('hex');
  const files = {};
  for (const file of overlay) {
    const destination = path.join(output, file);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    const bytes = fs.readFileSync(path.join(root, file));
    fs.writeFileSync(destination, bytes);
    files[file] = hash(bytes);
  }
  const preserved = {};
  for (const file of excluded) {
    if (separateAdmins) continue;
    // git archive may apply working-tree EOL conversion on Windows. Export the
    // protected blobs directly so the manifest proves exact committed bytes.
    const baselineBytes = git(['show', `${base}:${file}`]);
    fs.writeFileSync(path.join(output, file), baselineBytes);
    const expected = hash(baselineBytes);
    if (hash(fs.readFileSync(path.join(output, file))) !== expected) throw new Error(`Baseline mismatch: ${file}`);
    preserved[file] = expected;
  }
  fs.writeFileSync(path.join(output, 'release-manifest.json'), JSON.stringify({ base, overlay: files, preserved, buildRun: false, deployed: false }, null, 2) + '\n');
  console.log(JSON.stringify({ source: output, base, files: overlay.length, preservedLoginFiles: Object.keys(preserved).length, separateAdmins, buildRun: false }));
}

module.exports = { selectOverlay, sourceArchivePaths };
if (require.main === module) prepare();
