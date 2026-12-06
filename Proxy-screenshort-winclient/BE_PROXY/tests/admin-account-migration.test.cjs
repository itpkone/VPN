const {test}=require('node:test');const assert=require('node:assert/strict');
const {planMigration}=require('../../scripts/admin-account-migration.cjs');
const {ObjectId}=require('mongoose').Types;
const user=()=>({_id:new ObjectId('000000000000000000000001'),username:'CAMP88',name:'CAMP88',password:'existing-hash',role:'trainer',websites:[new ObjectId('000000000000000000000002')],group_id:new ObjectId('000000000000000000000003'),totpSecret:'never-copy-this',vpn_config:'runtime',status:true,isConnected:true});
test('admin copy excludes VPN secrets and conversion preserves original VPN identity',()=>{
 const u=user();const p=planMigration([u],[],ObjectId);assert.equal(p.create.length,1);assert.equal(p.convert.length,1);
 const a=p.create[0];assert.notEqual(String(a._id),String(u._id));assert.equal(String(a.legacyUserId),String(u._id));assert.equal(a.username,u.username);assert.equal(a.password,u.password);assert.equal(a.role,'trainer');assert.equal(a.totpSecret,undefined);assert.equal(a.vpn_config,undefined);
 assert.equal(p.convert[0].userId,String(u._id));assert.equal(u.role,'trainer');
});
test('reuse same-name historical admin using current permissions without adding a duplicate',()=>{
 const u=user(),old={_id:new ObjectId(),username:'CAMP88',role:'dev'};const p=planMigration([u],[old],ObjectId);assert.equal(p.create.length,0);assert.equal(p.reuse.length,1);assert.equal(p.reuse[0].role,'trainer');assert.equal(String(p.reuse[0]._id),String(old._id));assert.equal(old.accountVersion,undefined);
});
test('migration rerun is idempotent after copy and after role conversion',()=>{
 const u=user(),p=planMigration([u],[],ObjectId),admins=p.create;
 assert.equal(planMigration([u],admins,ObjectId).create.length,0);
 const done=planMigration([{...u,role:'user'}],admins,ObjectId);assert.equal(done.create.length,0);assert.equal(done.convert.length,0);
});
test('a changed canonical identity or password fails closed before conversion',()=>{
 const u=user(),p=planMigration([u],[],ObjectId);p.create[0].password='different';assert.throws(()=>planMigration([u],p.create,ObjectId),/canonical_admin_changed/);
});
test('a canonical username linked to a different user cannot be reassigned',()=>{
 const u=user(),other={_id:new ObjectId(),accountVersion:2,username:u.username,legacyUserId:new ObjectId()};assert.throws(()=>planMigration([u],[other],ObjectId),/canonical_username_conflict/);
});
test('prefer matching role to preserve the historical username-role unique index',()=>{
 const u=user(),old=[{_id:new ObjectId(),username:u.username,role:'admin'},{_id:new ObjectId(),username:u.username,role:'trainer'}];
 const p=planMigration([u],old,ObjectId);assert.equal(p.create.length,0);assert.equal(String(p.reuse[0]._id),String(old[1]._id));
 const again=planMigration([u],[old[0],p.reuse[0]],ObjectId);assert.equal(again.create.length,0);assert.equal(again.reuse.length,0);
});
