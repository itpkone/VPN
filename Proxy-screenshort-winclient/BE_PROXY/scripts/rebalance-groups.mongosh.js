// Rebalance users across 4 servers × 3 shifts so each (server, shift) bucket
// is as close to the mean as possible, moving the minimum number of users.
// Run:  mongosh "<uri>" --file rebalance-groups.mongosh.js          → dry run
//       mongosh "<uri>" --eval "var APPLY=true" --file ...          → apply
//
// Only touches the 12 canonical groups: (SG1|SG2|SG3|TH) × (กะเช้า|กะดึก|กะอื่น).
// Preserved groups (DEV, Manager, IPG, UI, ZY-Group, 88OKPAY, MY, TH2 tests)
// are left untouched.

// eslint-disable-next-line no-undef
const dryRun = typeof APPLY === 'undefined' || APPLY !== true;
print(`\n=== Rebalance (${dryRun ? 'DRY RUN — no writes' : 'APPLY — writing'}) ===\n`);

const SERVER_NAMES = ['SG1', 'SG2', 'SG3', 'TH'];
const SHIFT_LABELS = { morning: 'กะเช้า', night: 'กะดึก', other: 'กะอื่น' };

// 1) Resolve canonical groups by (server, shift). Skip if missing.
const buckets = {}; // key = "SGx|shift" → { group, users[] }
const grand = { morning: 0, night: 0, other: 0 };

for (const sname of SERVER_NAMES) {
  const srv = db.server.findOne({ name: sname });
  if (!srv) { print(`[WARN] server ${sname} not found`); continue; }
  for (const shift of ['morning', 'night', 'other']) {
    const gname = `${sname} ${SHIFT_LABELS[shift]}`;
    const g = db.Group.findOne({ name: gname, server: srv._id });
    if (!g) { print(`[WARN] group "${gname}" not found`); continue; }
    const users = db.User.find({ group_id: g._id }, { _id: 1, username: 1 }).toArray();
    buckets[`${sname}|${shift}`] = { group: g, users };
    grand[shift] += users.length;
  }
}

// 2) Print current load
print(`--- CURRENT ---`);
const hdr = ['Server', 'Morning', 'Night', 'Other', 'Total'];
print(hdr.join('\t'));
let grandTotal = 0;
for (const sname of SERVER_NAMES) {
  const m = (buckets[`${sname}|morning`]?.users.length) || 0;
  const n = (buckets[`${sname}|night`]?.users.length) || 0;
  const o = (buckets[`${sname}|other`]?.users.length) || 0;
  print(`${sname}\t${m}\t${n}\t${o}\t${m+n+o}`);
  grandTotal += m+n+o;
}
print(`TOTAL\t${grand.morning}\t${grand.night}\t${grand.other}\t${grandTotal}`);

// 3) Compute targets per shift (largest-remainder: distribute remainder to servers
//    currently ABOVE the mean, so those overloaded ones shed the least).
function targetsFor(total, currentByServer) {
  const base = Math.floor(total / SERVER_NAMES.length);
  let rem = total - base * SERVER_NAMES.length;
  // Sort servers by current count DESC — overloaded ones get +1 first (keeps them higher)
  const ordered = [...SERVER_NAMES].sort((a,b) => (currentByServer[b]||0) - (currentByServer[a]||0));
  const t = {};
  for (const sname of SERVER_NAMES) t[sname] = base;
  for (let i = 0; i < rem; i++) t[ordered[i]] += 1;
  return t;
}

const targets = {};
for (const shift of ['morning', 'night', 'other']) {
  const cur = {};
  for (const sname of SERVER_NAMES) cur[sname] = (buckets[`${sname}|${shift}`]?.users.length) || 0;
  targets[shift] = targetsFor(grand[shift], cur);
}

print(`\n--- TARGETS ---`);
print(hdr.join('\t'));
for (const sname of SERVER_NAMES) {
  print(`${sname}\t${targets.morning[sname]}\t${targets.night[sname]}\t${targets.other[sname]}\t${targets.morning[sname]+targets.night[sname]+targets.other[sname]}`);
}

// 4) Build move plan per shift independently: pull from donors, push to receivers.
//    For each shift:  sort donors (excess >0), receivers (deficit <0).
//                     move users from donors to receivers in order; pick users from
//                     the donor tail (by _id) — deterministic, minimal perturbation.
const moves = []; // {userId, username, fromGroup, toGroup, fromKey, toKey}
for (const shift of ['morning', 'night', 'other']) {
  const diffs = SERVER_NAMES.map(sname => ({
    sname,
    cur: (buckets[`${sname}|${shift}`]?.users.length) || 0,
    tgt: targets[shift][sname],
  })).map(x => ({ ...x, delta: x.cur - x.tgt }));

  const donors    = diffs.filter(x => x.delta > 0).sort((a,b) => b.delta - a.delta);
  const receivers = diffs.filter(x => x.delta < 0).sort((a,b) => a.delta - b.delta); // most-needy first

  // Build a queue of users to move from each donor (take from the END of the list).
  const donorQueues = donors.map(d => ({
    sname: d.sname,
    remaining: d.delta,
    users: [...(buckets[`${d.sname}|${shift}`].users)], // copy
  }));

  const receiverNeeds = receivers.map(r => ({ sname: r.sname, need: -r.delta }));

  let di = 0, ri = 0;
  while (di < donorQueues.length && ri < receiverNeeds.length) {
    const d = donorQueues[di];
    const r = receiverNeeds[ri];
    if (d.remaining === 0) { di++; continue; }
    if (r.need === 0) { ri++; continue; }

    const take = Math.min(d.remaining, r.need);
    for (let k = 0; k < take; k++) {
      const u = d.users.pop(); // move from tail
      const fromKey = `${d.sname}|${shift}`;
      const toKey   = `${r.sname}|${shift}`;
      moves.push({
        userId:   u._id,
        username: u.username,
        fromGroup: buckets[fromKey].group._id,
        toGroup:   buckets[toKey].group._id,
        fromKey, toKey,
      });
    }
    d.remaining -= take;
    r.need      -= take;
  }
}

print(`\n--- MOVE PLAN ---`);
print(`Total moves: ${moves.length}`);
// Breakdown per shift / per edge
const edgeCount = {};
for (const m of moves) {
  const k = `${m.fromKey} → ${m.toKey}`;
  edgeCount[k] = (edgeCount[k] || 0) + 1;
}
for (const k of Object.keys(edgeCount).sort()) {
  print(`  ${k}: ${edgeCount[k]}`);
}

// 5) Predicted final load
const finalCount = {};
for (const sname of SERVER_NAMES) {
  for (const shift of ['morning', 'night', 'other']) {
    finalCount[`${sname}|${shift}`] = (buckets[`${sname}|${shift}`]?.users.length) || 0;
  }
}
for (const m of moves) {
  finalCount[m.fromKey] -= 1;
  finalCount[m.toKey]   += 1;
}
print(`\n--- PREDICTED FINAL ---`);
print(hdr.join('\t'));
for (const sname of SERVER_NAMES) {
  const m = finalCount[`${sname}|morning`];
  const n = finalCount[`${sname}|night`];
  const o = finalCount[`${sname}|other`];
  print(`${sname}\t${m}\t${n}\t${o}\t${m+n+o}`);
}

if (dryRun) {
  print(`\n[DRY RUN] No changes. Re-run with --eval "var APPLY=true" to apply.`);
  quit(0);
}

// 6) APPLY — bulkWrite per target group for efficiency
print(`\n--- APPLYING ---`);
const byTarget = {};
for (const m of moves) {
  const key = String(m.toGroup);
  if (!byTarget[key]) byTarget[key] = { toGroup: m.toGroup, userIds: [] };
  byTarget[key].userIds.push(m.userId);
}
let totalUpdated = 0;
for (const key of Object.keys(byTarget)) {
  const { toGroup, userIds } = byTarget[key];
  const r = db.User.updateMany({ _id: { $in: userIds } }, { $set: { group_id: toGroup } });
  print(`  → ${toGroup}: updated ${r.modifiedCount} users`);
  totalUpdated += r.modifiedCount;
}
print(`\nTotal users moved: ${totalUpdated}`);
print(`\n✅ DONE`);
