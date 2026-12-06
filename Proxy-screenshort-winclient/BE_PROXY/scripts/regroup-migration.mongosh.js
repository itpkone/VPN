// Regroup migration for mongosh — no external deps.
// Run:  mongosh "<uri>" --file regroup-migration.mongosh.js     → dry run (default)
//       mongosh "<uri>" --eval "var APPLY=true" --file ...      → apply
//
// Safe-guard: set APPLY=true via --eval to actually write. Default is dry-run.

const SHIFT_HOURS = {
  morning: { start: '07:50', end: '20:05' },
  night:   { start: '19:50', end: '08:05' },
  other:   { start: '11:55', end: '23:05' },
};

const PRESERVE_NAMES = [
  'DEV', 'Manager', 'IPG', 'UI', 'ZY-Group',
  '88OKPAY Night Shift', '88OKPAY Morning shift',
];

function detectShift(name) {
  const n = name.toLowerCase();
  if (n.includes('กะเช้า') || n.includes('morning')) return 'morning';
  if (n.includes('กะดึก') || n.includes('night')) return 'night';
  if (n.includes('กะอื่น') || n.includes('กะกลาง') || n.includes('กะเที่ยง')) return 'other';
  return null;
}

// eslint-disable-next-line no-undef
const dryRun = typeof APPLY === 'undefined' || APPLY !== true;
print(`\n=== Regroup migration (${dryRun ? 'DRY RUN — no writes' : 'APPLY — writing'}) ===\n`);

// 1) Servers
const servers = db.server.find({}).toArray();
const serverById = {};
servers.forEach(s => { serverById[String(s._id)] = s; });
print(`Servers: ${servers.length}`);
servers.forEach(s => print(`  ${s.name}  (${s._id})`));

// 2) Classify groups
const groups = db.Group.find({}).toArray();
const preserveSet = new Set(PRESERVE_NAMES.map(n => n.trim().toLowerCase()));
const preserveGroups = groups.filter(g => preserveSet.has(g.name.trim().toLowerCase()));
const legacyGroups  = groups.filter(g => !preserveSet.has(g.name.trim().toLowerCase()));
print(`\nGroups: ${groups.length} total → preserve ${preserveGroups.length}, legacy ${legacyGroups.length}`);

// 3) Plan new 18 groups
const newPlan = [];
for (const srv of servers) {
  for (const shift of ['morning', 'night', 'other']) {
    const label = shift === 'morning' ? 'กะเช้า' : shift === 'night' ? 'กะดึก' : 'กะอื่น';
    newPlan.push({
      name: `${srv.name} ${label}`,
      server: srv._id,
      _serverId: String(srv._id),
      _shift: shift,
      start_time: SHIFT_HOURS[shift].start,
      end_time: SHIFT_HOURS[shift].end,
    });
  }
}
print(`\nNew groups to create: ${newPlan.length}`);

// 4) Build remap plan
print(`\n=== Remap plan (legacy → new) ===`);
const remap = {};
const stats = { remapped: 0, nullMissingServer: 0, nullUnknownShift: 0, preserved: 0 };

for (const old of legacyGroups) {
  const srv = serverById[String(old.server)];
  const shift = detectShift(old.name);
  const userCount = db.User.countDocuments({ group_id: old._id });

  if (!srv) {
    print(`  "${old.name}" → NULL (server missing) · users=${userCount}`);
    remap[String(old._id)] = null;
    stats.nullMissingServer += userCount;
    continue;
  }
  if (!shift) {
    print(`  "${old.name}" → NULL (unknown shift) · server=${srv.name} · users=${userCount}`);
    remap[String(old._id)] = null;
    stats.nullUnknownShift += userCount;
    continue;
  }
  const label = shift === 'morning' ? 'กะเช้า' : shift === 'night' ? 'กะดึก' : 'กะอื่น';
  print(`  "${old.name}" → "${srv.name} ${label}" · users=${userCount}`);
  remap[String(old._id)] = { serverId: String(srv._id), shift };
  stats.remapped += userCount;
}

for (const p of preserveGroups) {
  const c = db.User.countDocuments({ group_id: p._id });
  print(`  "${p.name}" → (preserved) · users=${c}`);
  stats.preserved += c;
}

print(`\n=== User impact ===`);
print(`  Remapped:               ${stats.remapped}`);
print(`  Preserved (7 special):  ${stats.preserved}`);
print(`  → null (no server):     ${stats.nullMissingServer}`);
print(`  → null (no shift kw):   ${stats.nullUnknownShift}`);
print(`  TOTAL:                  ${stats.remapped + stats.preserved + stats.nullMissingServer + stats.nullUnknownShift}`);

if (dryRun) {
  print(`\n[DRY RUN] No changes written. Re-run with --eval "var APPLY=true" to apply.`);
  quit(0);
}

print(`\n=== APPLYING ===`);

// 5a) Create new 18 groups
const newGroupIds = {};
for (const p of newPlan) {
  const existing = db.Group.findOne({ name: p.name, server: p.server });
  if (existing) {
    print(`  [skip-exists] ${p.name}`);
    newGroupIds[`${p._serverId}|${p._shift}`] = existing._id;
    continue;
  }
  const now = new Date();
  const r = db.Group.insertOne({
    name: p.name,
    server: p.server,
    start_time: p.start_time,
    end_time: p.end_time,
    createdAt: now,
    updatedAt: now,
  });
  newGroupIds[`${p._serverId}|${p._shift}`] = r.insertedId;
  print(`  [created] ${p.name}  id=${r.insertedId}`);
}

// 5b) Remap users
let totalUpdated = 0;
for (const old of legacyGroups) {
  const spec = remap[String(old._id)];
  if (spec === null) {
    const r = db.User.updateMany({ group_id: old._id }, { $set: { group_id: null } });
    print(`  [users → null] "${old.name}" · updated=${r.modifiedCount}`);
    totalUpdated += r.modifiedCount;
  } else {
    const tid = newGroupIds[`${spec.serverId}|${spec.shift}`];
    if (!tid) { print(`  [ERROR] no target for "${old.name}"`); continue; }
    const r = db.User.updateMany({ group_id: old._id }, { $set: { group_id: tid } });
    print(`  [users remapped] "${old.name}" · updated=${r.modifiedCount}`);
    totalUpdated += r.modifiedCount;
  }
}
print(`\nUsers updated: ${totalUpdated}`);

// 5c) Delete legacy groups
const legacyIds = legacyGroups.map(g => g._id);
const del = db.Group.deleteMany({ _id: { $in: legacyIds } });
print(`Legacy groups deleted: ${del.deletedCount}`);

// 5d) Verify
const after = db.Group.countDocuments();
const usersTotal = db.User.countDocuments();
const usersNull = db.User.countDocuments({ group_id: null });
print(`\n=== POST-STATE ===`);
print(`Groups: ${after}  (expected ${newPlan.length} + ${preserveGroups.length} = ${newPlan.length + preserveGroups.length})`);
print(`Users:  total=${usersTotal}  assigned=${usersTotal - usersNull}  null=${usersNull}`);
print(`\n✅ DONE`);
