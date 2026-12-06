// One-time, explicitly requested identity mapping. No application deployment/build.
// Default is read-only. Run --apply --plan-hash <preview hash> only after review.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const stringify = value => JSON.stringify(value);
const hash = value => crypto.createHash('sha256').update(stringify(value)).digest('hex');
const sid = value => String(value ?? '').toLowerCase();
const oid = /^[0-9a-f]{24}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const fail = (employeeId, reason) => { throw new Error(`${employeeId}: ${reason}`); };
const numericAlias = (name, value) => typeof value === 'string' && value.trim().toLowerCase().startsWith(name.toLowerCase()) && /^\d+$/.test(value.trim().slice(name.length));
function telegramAliases(m) {
  if (typeof m.reviewedTelegramName !== 'string' || m.reviewedTelegramName.length > 200
    || !(m.reviewedTelegramUsername === null || (typeof m.reviewedTelegramUsername === 'string' && m.reviewedTelegramUsername.length > 0 && m.reviewedTelegramUsername.length <= 200 && !/[\x00-\x1f]/.test(m.reviewedTelegramUsername)))
    || !(m.reviewedDepartment === null || (typeof m.reviewedDepartment === 'string' && /^[a-z]+$/i.test(m.reviewedDepartment)))) return [];
  const match = /^([a-z]+)-([a-z][a-z0-9]*)-([a-z0-9]+)$/i.exec(m.reviewedTelegramName);
  if (!match) return [];
  const [,prefix,identity,tag] = match, names = [identity,prefix+identity,...(m.reviewedDepartment ? [m.reviewedDepartment+identity] : [])];
  const suffix = /^\d+([a-z]{2,8})$/i.exec(tag)?.[1];
  if (suffix && new RegExp(`^${identity}[_-]?\\d+${suffix}$`,'i').test(m.reviewedTelegramUsername ?? '')) names.push(identity+suffix);
  return names;
}

function planLinks(roster, mappings, targets, snapshot) {
  const links = [], seen = new Set(); let alreadyLinked = 0;
  if (!mappings || Array.isArray(mappings) || !Object.keys(mappings).length || Object.keys(mappings).length > 10000) throw new Error('invalid_mappings');
  for (const [employeeId, m] of Object.entries(mappings)) {
    if (!uuid.test(employeeId) || !m || ![m.userId,m.groupId,m.websiteId,m.serverId].every(v => typeof v === 'string' && oid.test(v)) || seen.has(m.userId)) fail(employeeId,'invalid_or_reused_mapping');
    seen.add(m.userId);
    const employees = roster.employees.filter(e => e.id === employeeId);
    if (employees.length !== 1) fail(employeeId,'source_identity_conflict');
    const e = employees[0], shift = roster.shifts.find(s => s.id === e.shiftId);
    const identityOnly = m.identityOnly === true, accountSites = m.reviewedAccountWebsiteIds;
    if (m.identityOnly !== undefined && !identityOnly) fail(employeeId,'invalid_identity_only_review');
    if (identityOnly ? !Array.isArray(accountSites) || !accountSites.length || accountSites.length > 20 || !accountSites.every(v => typeof v === 'string' && oid.test(v)) || new Set(accountSites).size !== accountSites.length || !accountSites.includes(m.websiteId) : accountSites !== undefined) fail(employeeId,'invalid_identity_only_review');
    const numeric = m.identityAlias === 'user-confirmed-numeric-suffix', telegram = m.identityAlias === 'reviewed-telegram-name', spelling = m.identityAlias === 'user-confirmed-spelling', alias = numeric || telegram || spelling;
    const telegramNames = telegram ? telegramAliases(m) : [];
    if (m.identityAlias !== undefined && (!alias || (!spelling && (numeric ? ![m.username,m.proxyName].some(v => numericAlias(m.name,v)) : !telegramNames.some(n => [m.username,m.proxyName].some(v => typeof v === 'string' && v.trim().toLowerCase() === n.toLowerCase())))))) fail(employeeId,'invalid_identity_alias');
    if (telegram && (e.tgName !== m.reviewedTelegramName || e.tgUsername !== m.reviewedTelegramUsername || e.department !== m.reviewedDepartment)) fail(employeeId,'source_evidence_changed');
    const names = telegram || spelling || identityOnly ? [m.name,...telegramNames,m.username,m.proxyName] : [m.name];
    const matches = value => typeof value === 'string' && names.some(n => value.trim().toLowerCase() === n.toLowerCase() || numericAlias(n,value));
    if ((alias || identityOnly) && roster.employees.some(x => x.id !== e.id && (identityOnly || x.brandId === e.brandId) && (matches(x.name)
      || (telegram && x.tgName === e.tgName) || ((telegram || spelling) && matches(x.tgName?.split('-')[1]))))) fail(employeeId,'source_identity_conflict');
    if (!e.active || e.brandId !== m.brandId || e.shiftId !== m.shiftId || e.name.trim() !== m.name
      || (e.shiftId && !shift?.active) || (shift?.start ?? null) !== m.oaStart || (shift?.end ?? null) !== m.oaEnd
      || roster.employees.filter(x => x.brandId === e.brandId && x.name.trim() === m.name).length !== 1) fail(employeeId,'source_changed');
    const brand = roster.brands.find(b => b.id === e.brandId);
    const site = snapshot.websites.find(w => sid(w._id) === m.websiteId);
    if (!site || (!identityOnly && (!['jun88','789bet','88okpay'].includes(site.name.trim().toLowerCase())
      || !brand?.active || targets[e.brandId]?.websiteId !== m.websiteId || site.name.trim().toLowerCase() !== brand.name.trim().toLowerCase()))) fail(employeeId,'website_conflict');
    const user = snapshot.users.find(u => sid(u._id) === m.userId);
    const matchingAccounts = snapshot.users.filter(u => (identityOnly ? u.role === 'user' : u.websites?.some(w => sid(w) === m.websiteId))
      && [u.name,u.username].some(v => alias || identityOnly ? matches(v) : v?.trim() === m.name));
    if (matchingAccounts.length !== 1 || sid(matchingAccounts[0]._id) !== m.userId) fail(employeeId,'ambiguous_live_account');
    if (!user || user.role !== 'user' || user.username !== m.username || user.name !== m.proxyName
      || (!alias && user.name.trim() !== m.name && user.username.trim() !== m.name)
      || !user.websites?.some(w => sid(w) === m.websiteId) || sid(user.group_id) !== m.groupId
      || (identityOnly && stringify(user.websites.map(sid).sort()) !== stringify([...accountSites].sort()))
      || (user.oaEmployeeId != null && user.oaEmployeeId !== employeeId)
      || snapshot.users.some(u => u.oaEmployeeId === employeeId && sid(u._id) !== m.userId)) fail(employeeId,'account_changed');
    const group = snapshot.groups.find(g => sid(g._id) === m.groupId);
    const reviewedSites = m.reviewedGroupWebsiteIds;
    const validReview = Array.isArray(reviewedSites) && reviewedSites.length <= 20
      && reviewedSites.every(site => typeof site === 'string' && oid.test(site.toLowerCase()))
      && new Set(reviewedSites.map(sid)).size === reviewedSites.length && !reviewedSites.some(site => sid(site) === m.websiteId);
    const groupSitesMatch = reviewedSites === undefined ? group?.websites?.some(w => sid(w) === m.websiteId)
      : validReview && Array.isArray(group?.websites) && stringify(group.websites.map(sid).sort()) === stringify(reviewedSites.map(sid).sort());
    if (!group || !groupSitesMatch || sid(group.server) !== m.serverId
      || (group.start_time ?? '') !== m.groupStart || (group.end_time ?? '') !== m.groupEnd
      || (!identityOnly && !snapshot.servers.some(s => sid(s._id) === m.serverId))) fail(employeeId,'group_changed');
    if (user.oaEmployeeId === employeeId) { alreadyLinked++; continue; }
    links.push({ employeeId, filter: { _id:m.userId, username:user.username, name:user.name, role:'user', group_id:m.groupId, websites:user.websites.map(sid), oaEmployeeId:null }, update:{$set:{oaEmployeeId:employeeId}} });
  }
  return { links, alreadyLinked };
}

async function applyLinks(users, plan, apply = false, objectId = x => x) {
  const result = { written:0, alreadyLinked:plan.alreadyLinked, pending:plan.links.length };
  if (!apply) return result;
  for (const link of plan.links) {
    const f = link.filter;
    try {
      const write = await users.updateOne({ ...f, _id:objectId(f._id), group_id:objectId(f.group_id), websites:f.websites?.map(objectId) }, link.update, { upsert:false });
      if (write.matchedCount !== 1 || write.modifiedCount !== 1) throw new Error('concurrent_change');
      result.written++; result.pending--;
    } catch { result.failedEmployeeId = link.employeeId; break; }
  }
  return result;
}

function changedUserIds(beforeHashes, afterUsers, hashUser) {
  const afterHashes=Object.fromEntries(afterUsers.map(u=>[sid(u._id),hashUser(u)]));
  return [...new Set([...Object.keys(beforeHashes),...Object.keys(afterHashes)])].filter(id=>beforeHashes[id]!==afterHashes[id]);
}

async function main() {
  const args = process.argv.slice(2), value = flag => args[args.indexOf(flag)+1];
  if (!args.includes('--dir')) throw new Error('mapping_directory_required');
  const dir = path.resolve(value('--dir')), apply = args.includes('--apply');
  const read = name => { const file=path.join(dir,name); if (fs.statSync(file).size>5*1024*1024) throw new Error('input_too_large'); return JSON.parse(fs.readFileSync(file,'utf8')); };
  const roster=read('oa-current.json'), mappings=read('manual-mappings.json'), targets=read('website-targets.json');
  if (!roster.readAt || Math.abs(Date.now()-Date.parse(roster.readAt))>15*60*1000 || !Number.isFinite(Date.parse(roster.readAt))) throw new Error('source_snapshot_expired');
  const mongoose=require(require.resolve('mongoose',{paths:[process.cwd()]}));
  require(require.resolve('dotenv',{paths:[process.cwd()]})).config({quiet:true});
  const client=await mongoose.createConnection(process.env.MONGO_URL,{autoIndex:false,autoCreate:false,serverSelectionTimeoutMS:10000}).asPromise();
  const db=client.db, users=db.collection('User'), locks=db.collection('OaSyncLock'); let locked=false;
  const snapshot=async()=>({users:await users.find({},{maxTimeMS:10000}).sort({_id:1}).toArray(),groups:await db.collection('Group').find({},{maxTimeMS:10000}).sort({_id:1}).toArray(),websites:await db.collection('Website').find({},{maxTimeMS:10000}).toArray(),servers:await db.collection('server').find({},{projection:{_id:1},maxTimeMS:10000}).toArray()});
  const bsonHash=v=>crypto.createHash('sha256').update(mongoose.mongo.BSON.serialize(v)).digest('hex');
  const userRuntimeHash=u=>{const v={...u};delete v.oaEmployeeId;return bsonHash(v);};
  try {
    const before=await snapshot(), plan=planLinks(roster,mappings,targets,before);
    const planHash=hash({roster,mappings,targets,plan});
    const preview={mode:apply?'apply':'preview',planHash,approved:Object.keys(mappings).length,wouldLink:plan.links.length,alreadyLinked:plan.alreadyLinked};
    if (!apply) { console.log(JSON.stringify(preview)); return; }
    if (!args.includes('--plan-hash') || value('--plan-hash')!==planHash) throw new Error('reviewed_plan_changed');
    const journal=path.join(dir,`apply-${Date.now()}.json`);
    const audit={...preview,startedAt:new Date().toISOString(),links:plan.links.map(x=>{const original=before.users.find(u=>sid(u._id)===x.filter._id);return {userId:x.filter._id,employeeId:x.employeeId,hadOaEmployeeId:Object.hasOwn(original,'oaEmployeeId'),previousOaEmployeeId:original.oaEmployeeId??null};}),userRuntimeHashes:Object.fromEntries(before.users.map(u=>[sid(u._id),userRuntimeHash(u)])),groupHash:bsonHash({groups:before.groups})};
    fs.writeFileSync(journal,stringify(audit),{flag:'wx',mode:0o600});
    const lock=await locks.updateOne({_id:'oa-checkin',busy:{$ne:true}},{$set:{busy:true,startedAt:new Date()}},{upsert:true});
    if (!lock.matchedCount && !lock.upsertedCount) throw new Error('mapping_busy');
    locked=true;
    // Revalidate the whole set before the first account write.
    const latest=await snapshot();
    if (hash(planLinks(roster,mappings,targets,latest))!==hash(plan)) throw new Error('live_plan_changed');
    await users.createIndex({oaEmployeeId:1},{name:'oaEmployeeId_1',unique:true,partialFilterExpression:{oaEmployeeId:{$type:'string'}},maxTimeMS:30000});
    const result=await applyLinks(users,plan,true,v=>new mongoose.Types.ObjectId(v));
    const after=await snapshot();
    result.confirmedLinked=after.users.filter(u=>mappings[u.oaEmployeeId]?.userId===sid(u._id)).length;
    result.userRuntimeChanges=changedUserIds(audit.userRuntimeHashes,after.users,userRuntimeHash);
    result.groupsUnchanged=bsonHash({groups:after.groups})===audit.groupHash;
    audit.result=result;audit.finishedAt=new Date().toISOString();fs.writeFileSync(journal+'.next',stringify(audit),{flag:'wx',mode:0o600});fs.renameSync(journal+'.next',journal);
    console.log(JSON.stringify({...preview,...result,journal}));
    if (result.failedEmployeeId || result.userRuntimeChanges.length || !result.groupsUnchanged || result.confirmedLinked!==Object.keys(mappings).length) process.exitCode=1;
  } finally {
    if (locked) await locks.updateOne({_id:'oa-checkin'},{$set:{busy:false}});
    await client.close();
  }
}
module.exports={planLinks,applyLinks,changedUserIds};
if (require.main===module) main().catch(error=>{console.error(error.message?.includes('mongodb')?'mapping_operation_failed':error.message);process.exitCode=1;});
