// Regroup migration: collapse ~29 legacy groups into 18 new ones (6 servers × 3 shifts).
// Preserves 7 special groups (DEV, Manager, IPG, UI, ZY-Group, 88OKPAY *2).
// Users in soon-to-be-deleted groups are remapped by (real server, shift keyword).
// Users whose old group's server is missing or whose shift can't be detected
// fall back to group_id=null for admin to reassign manually.
//
// Run with:  DRY_RUN=1 node regroup-migration.js   (preview only)
//            DRY_RUN=0 node regroup-migration.js   (apply)

const { MongoClient, ObjectId } = require('mongodb');

const MONGO = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017';
const DRY_RUN = process.env.DRY_RUN !== '0';

const SHIFT_HOURS = {
  morning: { start: '07:50', end: '20:05' },
  night:   { start: '19:50', end: '08:05' },
  other:   { start: '11:55', end: '23:05' },
};

// Groups to preserve untouched — match by exact name (case-insensitive trim).
const PRESERVE_NAMES = [
  'DEV',
  'Manager',
  'IPG',
  'UI',
  'ZY-Group',
  '88OKPAY Night Shift',
  '88OKPAY Morning shift',
];

function detectShift(groupName) {
  const n = groupName.toLowerCase();
  // order matters: "กะเช้า" and "กะดึก" before generic "กะอื่น"/"กะกลาง"
  if (n.includes('กะเช้า') || n.includes('morning')) return 'morning';
  if (n.includes('กะดึก') || n.includes('night')) return 'night';
  // กะกลาง / กะอื่น / กะเที่ยง / Jun88 กะอื่นๆ 18/04 → "other"
  if (n.includes('กะอื่น') || n.includes('กะกลาง') || n.includes('กะเที่ยง')) return 'other';
  return null; // can't detect
}

(async () => {
  const client = new MongoClient(MONGO);
  await client.connect();
  const db = client.db('ok_proxy');

  console.log(`\n=== Regroup migration (${DRY_RUN ? 'DRY RUN — no writes' : 'APPLY — writing to DB'}) ===\n`);

  // 1) Load servers
  const servers = await db.collection('server').find({}).toArray();
  const serverById = new Map(servers.map(s => [String(s._id), s]));
  console.log(`Servers: ${servers.length}`);
  servers.forEach(s => console.log(`  ${s.name}  (${s._id})`));

  // 2) Load existing groups + classify preserve vs legacy
  const groups = await db.collection('Group').find({}).toArray();
  const preserveSet = new Set(PRESERVE_NAMES.map(n => n.trim().toLowerCase()));
  const preserveGroups = groups.filter(g => preserveSet.has(g.name.trim().toLowerCase()));
  const legacyGroups = groups.filter(g => !preserveSet.has(g.name.trim().toLowerCase()));
  console.log(`\nGroups: ${groups.length} total → preserve ${preserveGroups.length}, legacy ${legacyGroups.length}`);

  // 3) Plan NEW 18 groups (6 servers × 3 shifts)
  const newPlan = [];
  for (const srv of servers) {
    for (const shift of ['morning', 'night', 'other']) {
      const shiftLabel = shift === 'morning' ? 'กะเช้า' : shift === 'night' ? 'กะดึก' : 'กะอื่น';
      const name = `${srv.name} ${shiftLabel}`;
      newPlan.push({
        name,
        server: srv._id,
        start_time: SHIFT_HOURS[shift].start,
        end_time: SHIFT_HOURS[shift].end,
        _shift: shift,
        _serverId: String(srv._id),
      });
    }
  }
  console.log(`\nNew groups to create: ${newPlan.length}`);

  // 4) Build remap plan: for each legacy group, where do its users go?
  console.log(`\n=== Remap plan (legacy → new) ===`);
  const userRemap = new Map(); // old_group_id(string) → new_group_id(ObjectId) | null
  const stats = { remapped: 0, nulledMissingServer: 0, nulledUnknownShift: 0, preserved: 0 };

  for (const old of legacyGroups) {
    const srv = serverById.get(String(old.server));
    const shift = detectShift(old.name);
    const userCount = await db.collection('User').countDocuments({ group_id: old._id });

    if (!srv) {
      console.log(`  "${old.name}" → NULL (server missing) · users=${userCount}`);
      userRemap.set(String(old._id), null);
      stats.nulledMissingServer += userCount;
      continue;
    }
    if (!shift) {
      console.log(`  "${old.name}" → NULL (unknown shift) · server=${srv.name} · users=${userCount}`);
      userRemap.set(String(old._id), null);
      stats.nulledUnknownShift += userCount;
      continue;
    }
    // target will be resolved after new groups are created (in dry-run we show placeholder)
    const targetName = `${srv.name} ${shift === 'morning' ? 'กะเช้า' : shift === 'night' ? 'กะดึก' : 'กะอื่น'}`;
    console.log(`  "${old.name}" → "${targetName}" · users=${userCount}`);
    userRemap.set(String(old._id), { _targetServerId: String(srv._id), _shift: shift });
    stats.remapped += userCount;
  }

  // Preserved groups — users stay where they are
  for (const p of preserveGroups) {
    const c = await db.collection('User').countDocuments({ group_id: p._id });
    console.log(`  "${p.name}" → (preserved as-is) · users=${c}`);
    stats.preserved += c;
  }

  console.log(`\n=== User impact summary ===`);
  console.log(`  Remapped to new 18 groups: ${stats.remapped}`);
  console.log(`  Preserved (7 special):     ${stats.preserved}`);
  console.log(`  → null (server missing):   ${stats.nulledMissingServer}`);
  console.log(`  → null (unknown shift):    ${stats.nulledUnknownShift}`);
  const total = stats.remapped + stats.preserved + stats.nulledMissingServer + stats.nulledUnknownShift;
  console.log(`  TOTAL affected:            ${total}`);

  if (DRY_RUN) {
    console.log(`\n[DRY RUN] No changes written. Re-run with DRY_RUN=0 to apply.`);
    await client.close();
    return;
  }

  // 5) APPLY
  console.log(`\n=== APPLYING ===`);

  // 5a) Insert new 18 groups (skip if any same (name, server) exists — shouldn't, but safe)
  const newGroupIds = new Map(); // key = `${serverId}|${shift}` → newGroupId
  for (const p of newPlan) {
    const existing = await db.collection('Group').findOne({ name: p.name, server: p.server });
    if (existing) {
      console.log(`  [skip-exists] ${p.name}`);
      newGroupIds.set(`${p._serverId}|${p._shift}`, existing._id);
      continue;
    }
    const now = new Date();
    const doc = {
      name: p.name,
      server: p.server,
      start_time: p.start_time,
      end_time: p.end_time,
      createdAt: now,
      updatedAt: now,
    };
    const r = await db.collection('Group').insertOne(doc);
    newGroupIds.set(`${p._serverId}|${p._shift}`, r.insertedId);
    console.log(`  [created] ${p.name}  id=${r.insertedId}`);
  }

  // 5b) Remap users for each legacy group
  let totalUpdated = 0;
  for (const old of legacyGroups) {
    const spec = userRemap.get(String(old._id));
    if (spec === null) {
      const r = await db.collection('User').updateMany(
        { group_id: old._id },
        { $set: { group_id: null } }
      );
      console.log(`  [users → null] "${old.name}" · updated=${r.modifiedCount}`);
      totalUpdated += r.modifiedCount;
    } else {
      const targetId = newGroupIds.get(`${spec._targetServerId}|${spec._shift}`);
      if (!targetId) {
        console.log(`  [ERROR] no new group for "${old.name}" — skipping`);
        continue;
      }
      const r = await db.collection('User').updateMany(
        { group_id: old._id },
        { $set: { group_id: targetId } }
      );
      console.log(`  [users remapped] "${old.name}" · updated=${r.modifiedCount}`);
      totalUpdated += r.modifiedCount;
    }
  }
  console.log(`\nUsers updated: ${totalUpdated}`);

  // 5c) Delete legacy groups (only those in our legacy list — preserve untouched)
  const legacyIds = legacyGroups.map(g => g._id);
  const delResult = await db.collection('Group').deleteMany({ _id: { $in: legacyIds } });
  console.log(`Legacy groups deleted: ${delResult.deletedCount}`);

  // 5d) Verify
  const after = await db.collection('Group').find({}).toArray();
  console.log(`\n=== POST-STATE ===`);
  console.log(`Total groups: ${after.length}  (expected ${newPlan.length} new + ${preserveGroups.length} preserved = ${newPlan.length + preserveGroups.length})`);
  const usersTotal = await db.collection('User').countDocuments();
  const usersNull = await db.collection('User').countDocuments({ group_id: null });
  const usersAssigned = usersTotal - usersNull;
  console.log(`Users: total=${usersTotal}  assigned=${usersAssigned}  null=${usersNull}`);

  await client.close();
  console.log(`\n✅ DONE`);
})().catch(err => {
  console.error('FATAL:', err);
  process.exit(1);
});
