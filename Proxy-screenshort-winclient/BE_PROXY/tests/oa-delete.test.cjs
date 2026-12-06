const {test,afterEach,mock}=require('node:test');
const assert=require('node:assert/strict');
const {previewDeletion,executeDeletion,verifyConfirmation,OaDeletionReceipt}=require('../src/services/oaDelete.service');
const {UserModel}=require('../src/models/user.model');
const {WebsiteModel}=require('../src/models/website.model');
const {GroupModel}=require('../src/models/group.model');
const id='00000000-0000-4000-8000-000000000001',brand='00000000-0000-4000-8000-000000000002';
const source={id,name:'Alice',brandId:brand},secret='s'.repeat(40);
const q=v=>({exec:async()=>v,limit:()=>q(v)});
const savedMappings=process.env.OA_SYNC_MAPPINGS,savedFile=process.env.OA_SYNC_MAPPINGS_FILE;
afterEach(()=>{mock.restoreAll();for(const [key,value] of [['OA_SYNC_MAPPINGS',savedMappings],['OA_SYNC_MAPPINGS_FILE',savedFile]]){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
function setup(){
 process.env.OA_SYNC_TARGETS=JSON.stringify({[brand]:{websiteId:'000000000000000000000010'}});
 let user={_id:'000000000000000000000020',username:'alice',name:'Alice VPN',role:'user',oaEmployeeId:id,websites:['000000000000000000000010'],group_id:'000000000000000000000030'};
 let receipt=null,deletes=0;const other={id:'untouched'};
 mock.method(UserModel,'find',f=>{assert.deepEqual(f,{oaEmployeeId:id});return q(user?[user]:[])});
 mock.method(UserModel,'findById',()=>q(user));
 mock.method(WebsiteModel,'findById',()=>q({name:'Jun88'}));
 mock.method(GroupModel,'deleteOne',()=>assert.fail('must not delete Group'));
 mock.method(UserModel,'deleteMany',()=>assert.fail('must not bulk delete'));
 mock.method(UserModel,'deleteOne',filter=>{assert.equal(filter._id,user._id);assert.equal(filter.oaEmployeeId,id);assert.equal(filter.role,'user');assert.equal(filter.username,user.username);deletes++;user=null;return q({deletedCount:1})});
 mock.method(OaDeletionReceipt,'findById',()=>q(receipt));
 mock.method(OaDeletionReceipt,'create',async x=>{receipt=structuredClone(x);return receipt});
 mock.method(OaDeletionReceipt,'updateOne',(_f,u)=>{receipt.completed=u.$set.completed;return q({matchedCount:1})});
 mock.method(OaDeletionReceipt,'deleteOne',()=>{receipt=null;return q({deletedCount:1})});
 return {get user(){return user},set user(v){user=v},get deletes(){return deletes},get receipt(){return receipt},other};
}
test('preview is read-only; confirmed deletion removes exactly mapped account; retry is harmless',async()=>{
 const f=setup();const p=await previewDeletion(source,secret);assert.equal(f.deletes,0);assert.equal(p.account.username,'alice');assert.equal(f.receipt,null);
 const r=await executeDeletion(source,p.confirmationToken,secret);assert.equal(r.accountId,'000000000000000000000020');assert.equal(f.deletes,1);
 assert.equal((await executeDeletion(source,p.confirmationToken,secret)).ok,true);assert.equal(f.deletes,1);assert.deepEqual(f.other,{id:'untouched'});
});
test('unmapped employee is explicitly OA-only; never falls back to username',async()=>{
 const f=setup();f.user=null;const p=await previewDeletion(source,secret);assert.equal(p.account,null);
 assert.equal((await executeDeletion(source,p.confirmationToken,secret)).accountId,null);assert.equal(f.deletes,0);
});
test('admin, wrong website and duplicate employee bindings cannot be deleted',async()=>{
 const f=setup();f.user.role='admin';await assert.rejects(()=>previewDeletion(source,secret),/delete_conflict/);
 f.user.role='user';f.user.websites=['000000000000000000000099'];await assert.rejects(()=>previewDeletion(source,secret),/delete_conflict/);
 mock.method(UserModel,'find',()=>q([f.user,f.user]));await assert.rejects(()=>previewDeletion(source,secret),/delete_conflict/);assert.equal(f.deletes,0);
});
test('edited identity/source and new binding after preview require a fresh confirmation',async()=>{
 const f=setup();const p=await previewDeletion(source,secret);f.user.username='changed';await assert.rejects(()=>executeDeletion(source,p.confirmationToken,secret),/delete_conflict/);
 await assert.rejects(()=>executeDeletion({...source,name:'Other'},p.confirmationToken,secret),/delete_conflict/);assert.equal(f.deletes,0);
});
test('tampered and expired confirmations cannot delete',async()=>{
 const f=setup(),p=await previewDeletion(source,secret);
 assert.throws(()=>verifyConfirmation(p.confirmationToken+'x',secret),/delete_conflict/);
 assert.throws(()=>verifyConfirmation(p.confirmationToken,secret,Date.now()+11*60*1000),/delete_conflict/);assert.equal(f.deletes,0);
});
test('receipt failure stops before deletion; finalization failure is recoverable without another delete',async()=>{
 const f=setup(),p=await previewDeletion(source,secret);
 const create=OaDeletionReceipt.create;mock.method(OaDeletionReceipt,'create',async()=>{throw Error('offline')});
 await assert.rejects(()=>executeDeletion(source,p.confirmationToken,secret));assert.equal(f.deletes,0);
 OaDeletionReceipt.create=create;mock.method(OaDeletionReceipt,'updateOne',()=>({exec:async()=>{throw Error('offline')}}));
 await assert.rejects(()=>executeDeletion(source,p.confirmationToken,secret));assert.equal(f.deletes,1);
 mock.method(OaDeletionReceipt,'updateOne',()=>q({matchedCount:1}));assert.equal((await executeDeletion(source,p.confirmationToken,secret)).ok,true);assert.equal(f.deletes,1);
});
test('a recreated account is never deleted by an old completed confirmation',async()=>{
 const f=setup(),original=structuredClone(f.user),p=await previewDeletion(source,secret);await executeDeletion(source,p.confirmationToken,secret);
 f.user={...original,_id:'000000000000000000000099'};await assert.rejects(()=>executeDeletion(source,p.confirmationToken,secret),/delete_conflict/);assert.equal(f.deletes,1);
});
test('uppercase employee IDs resolve the same persisted mapping',async()=>{
 const f=setup();const upper={...source,id:source.id.toUpperCase(),brandId:source.brandId.toUpperCase()};
 // Include a letter so case changes are observable.
 const actual={...source,id:'abcdefab-0000-4000-8000-000000000001'};f.user.oaEmployeeId=actual.id;
 mock.method(UserModel,'find',filter=>q(filter.oaEmployeeId===actual.id?[f.user]:[]));
 const p=await previewDeletion({...upper,id:actual.id.toUpperCase()},secret);assert.equal(p.account?.username,'alice');
});
test('definite conditional-delete miss allows a new preview; uncertain failures keep receipt',async()=>{
 const f=setup(),p=await previewDeletion(source,secret);
 mock.method(UserModel,'deleteOne',()=>{f.user.name='Edited concurrently';return q({deletedCount:0})});
 await assert.rejects(()=>executeDeletion(source,p.confirmationToken,secret),/delete_conflict/);assert.equal(f.receipt,null);
 const fresh=await previewDeletion(source,secret);assert.equal(fresh.account.name,'Edited concurrently');
 mock.method(UserModel,'deleteOne',()=>({exec:async()=>{throw Error('timeout')}}));
 await assert.rejects(()=>executeDeletion(source,fresh.confirmationToken,secret));assert.ok(f.receipt);
});

test('identity-only deletion preview pins source/account across missing brand and preserves signed CAS',async()=>{
 const f=setup(),actual='000000000000000000000099';f.user.websites=[actual];
 const m={userId:String(f.user._id),username:f.user.username,proxyName:f.user.name,name:'Alice',brandId:null,shiftId:null,groupId:String(f.user.group_id),websiteId:actual,serverId:'000000000000000000000004',oaStart:null,oaEnd:null,groupStart:'',groupEnd:'',identityOnly:true,reviewedAccountWebsiteIds:[actual]};
 process.env.OA_SYNC_MAPPINGS=JSON.stringify({[id]:m});delete process.env.OA_SYNC_MAPPINGS_FILE;
 const src={...source,brandId:null},p=await previewDeletion(src,secret);assert.equal(p.account.id,f.user._id);assert.equal(f.deletes,0);
 await assert.rejects(()=>previewDeletion({...src,name:'Other'},secret),/delete_conflict/);await assert.rejects(()=>previewDeletion(source,secret),/delete_conflict/);
 f.user.websites.push('000000000000000000000010');await assert.rejects(()=>executeDeletion(src,p.confirmationToken,secret),/delete_conflict/);f.user.websites=[actual];
 assert.equal((await executeDeletion(src,p.confirmationToken,secret)).ok,true);assert.equal(f.deletes,1);
});

test('removing identity-only approval revokes access even after an uncertain deletion receipt',async()=>{
 const f=setup(),actual='000000000000000000000099';f.user.websites=[actual];const src={...source,brandId:null};
 process.env.OA_SYNC_MAPPINGS=JSON.stringify({[id]:{userId:String(f.user._id),username:f.user.username,proxyName:f.user.name,name:'Alice',brandId:null,shiftId:null,groupId:String(f.user.group_id),websiteId:actual,serverId:'000000000000000000000004',oaStart:null,oaEnd:null,groupStart:'',groupEnd:'',identityOnly:true,reviewedAccountWebsiteIds:[actual]}});delete process.env.OA_SYNC_MAPPINGS_FILE;
 const p=await previewDeletion(src,secret);let calls=0;mock.method(UserModel,'deleteOne',()=>({exec:async()=>{calls++;throw Error('uncertain')}}));
 await assert.rejects(()=>executeDeletion(src,p.confirmationToken,secret),/uncertain/);assert.ok(f.receipt);delete process.env.OA_SYNC_MAPPINGS;
 await assert.rejects(()=>executeDeletion(src,p.confirmationToken,secret),/delete_conflict/);assert.equal(calls,1);
});
