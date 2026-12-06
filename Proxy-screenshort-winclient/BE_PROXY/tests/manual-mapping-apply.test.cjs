const {test}=require('node:test');
const assert=require('node:assert/strict');
const {planLinks,applyLinks,changedUserIds}=require('../../scripts/apply-oa-mapping.cjs');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const oid=n=>String(n).padStart(24,'0');
function fixture(){
 const employee={id:id(1),name:'Alice',brandId:id(2),shiftId:null,active:true};
 const user={_id:oid(1),username:'Alice',name:'Alice',role:'user',group_id:oid(2),websites:[oid(3)],password:'keep',totpSecret:'keep',isConnected:true,status:true};
 const group={_id:oid(2),websites:[oid(3)],server:oid(4),start_time:'19:50',end_time:'08:05'};
 const mapping={userId:user._id,username:user.username,proxyName:user.name,name:'Alice',brandId:id(2),shiftId:null,groupId:group._id,websiteId:oid(3),serverId:oid(4),oaStart:null,oaEnd:null,groupStart:'19:50',groupEnd:'08:05'};
 return {roster:{employees:[employee],shifts:[],brands:[{id:id(2),name:'Jun88',active:true}]},mappings:{[id(1)]:mapping},targets:{[id(2)]:{websiteId:oid(3)}},snapshot:{users:[user],groups:[group],websites:[{_id:oid(3),name:'Jun88'}],servers:[{_id:oid(4)}]}};
}
const plan=f=>planLinks(f.roster,f.mappings,f.targets,f.snapshot);
test('plans metadata-only links without changing users or groups',()=>{const f=fixture(),before=structuredClone(f);const p=plan(f);assert.equal(p.links.length,1);assert.deepEqual(f,before);assert.deepEqual(p.links[0].update,{$set:{oaEmployeeId:id(1)}});assert.equal(p.links[0].filter.role,'user');assert.equal(p.links[0].filter.oaEmployeeId,null);});
test('rejects stale names, roles, brands, groups, hours and source assignments',()=>{
 for(const mutate of [f=>f.snapshot.users[0].name='Other',f=>f.snapshot.users[0].role='admin',f=>f.snapshot.users[0].websites=[],f=>f.snapshot.users[0].group_id=oid(9),f=>f.snapshot.groups[0].start_time='08:00',f=>f.roster.employees[0].brandId=null,f=>f.roster.employees[0].shiftId=id(9),f=>f.roster.employees[0].active=false]){const f=fixture();mutate(f);assert.throws(()=>plan(f));}
});
test('refuses reused destinations and duplicate source identities before any write',()=>{const f=fixture();f.mappings[id(9)]={...f.mappings[id(1)]};f.roster.employees.push({...f.roster.employees[0],id:id(9)});assert.throws(()=>plan(f));});
test('already linked accounts are a no-op; another owner cannot be replaced',()=>{const f=fixture();f.snapshot.users[0].oaEmployeeId=id(1);assert.equal(plan(f).links.length,0);assert.equal(plan(f).alreadyLinked,1);f.snapshot.users[0].oaEmployeeId=id(8);assert.throws(()=>plan(f));});
test('apply defaults to dry run; explicit apply only writes the identity field',async()=>{
 const f=fixture(),p=plan(f);const writes=[];const collection={updateOne:async(filter,update,options)=>{writes.push({filter,update,options});return {matchedCount:1,modifiedCount:1}}};
 assert.equal((await applyLinks(collection,p)).written,0);assert.equal(writes.length,0);
 const result=await applyLinks(collection,p,true,x=>x);assert.equal(result.written,1);assert.deepEqual(writes[0].update,{$set:{oaEmployeeId:id(1)}});assert.equal(writes[0].options.upsert,false);
});
test('concurrent edits stop remaining writes and report a partial result',async()=>{
 const p={links:[{employeeId:id(1),filter:{_id:oid(1)},update:{$set:{oaEmployeeId:id(1)}}},{employeeId:id(2),filter:{_id:oid(2)},update:{$set:{oaEmployeeId:id(2)}}}],alreadyLinked:0};let calls=0;
 const result=await applyLinks({updateOne:async()=>{calls++;return {matchedCount:0,modifiedCount:0}}},p,true,x=>x);assert.equal(calls,1);assert.equal(result.written,0);assert.equal(result.failedEmployeeId,id(1));
});

test('a new same-name same-site Proxy account invalidates the old reviewed match',()=>{const f=fixture();f.snapshot.users.push({...f.snapshot.users[0],_id:oid(9)});assert.throws(()=>plan(f));});
test('runtime audit detects missing accounts as well as changes',()=>{assert.deepEqual(changedUserIds({'a':'same','b':'old'},[{_id:'a',value:'same'}],u=>u.value),['b']);});

test('only reviewed numeric aliases bind and source/account ambiguity blocks them',()=>{
 const alias=()=>{const f=fixture();Object.assign(f.snapshot.users[0],{name:'Alice28',username:'Alice28'});Object.assign(f.mappings[id(1)],{proxyName:'Alice28',username:'Alice28',identityAlias:'user-confirmed-numeric-suffix'});return f;};
 assert.equal(plan(alias()).links.length,1);
 for(const mutate of [f=>delete f.mappings[id(1)].identityAlias,f=>f.mappings[id(1)].identityAlias='guess',f=>f.snapshot.users.push({...f.snapshot.users[0],_id:oid(9),username:'Alice9',name:'Alice9'}),f=>f.roster.employees.push({...f.roster.employees[0],id:id(8),name:'Alice28'}),f=>f.snapshot.users[0].username='Alice29']){const f=alias();mutate(f);assert.throws(()=>plan(f));}
});

test('case-insensitive numeric aliases still reject case-insensitive source and site ambiguity',()=>{
 const f=fixture();Object.assign(f.snapshot.users[0],{name:'alice555',username:'alice555'});Object.assign(f.mappings[id(1)],{proxyName:'alice555',username:'alice555',identityAlias:'user-confirmed-numeric-suffix'});
 assert.equal(plan(f).links.length,1);
 f.snapshot.users.push({...f.snapshot.users[0],_id:oid(9),name:'aLiCe',username:'aLiCe'});assert.throws(()=>plan(f));f.snapshot.users.pop();
 f.roster.employees.push({...f.roster.employees[0],id:id(9),name:'ALICE555'});assert.throws(()=>plan(f));
});

test('reviewed Telegram aliases pin current evidence and reject ambiguity, roles and sites',()=>{
 const make=()=>{const f=fixture();Object.assign(f.roster.employees[0],{tgName:'ODOL-Alice-MB66',tgUsername:'alice28',department:'OD'});Object.assign(f.snapshot.users[0],{name:'ODAlice',username:'ODAlice'});Object.assign(f.mappings[id(1)],{proxyName:'ODAlice',username:'ODAlice',identityAlias:'reviewed-telegram-name',reviewedTelegramName:'ODOL-Alice-MB66',reviewedTelegramUsername:'alice28',reviewedDepartment:'OD'});return f;};
 assert.equal(plan(make()).links.length,1);
 for(const mutate of [f=>f.roster.employees[0].tgName='ODOL-Other-MB66',f=>f.roster.employees[0].tgUsername='different',f=>f.roster.employees[0].department='XX',f=>f.snapshot.users[0].role='trainer',f=>f.snapshot.users[0].websites=[oid(9)],f=>f.snapshot.users.push({...f.snapshot.users[0],_id:oid(9),name:'alice',username:'alice'}),f=>f.roster.employees.push({...f.roster.employees[0],id:id(9),name:'Other'})]){const f=make();mutate(f);assert.throws(()=>plan(f));}
 const arbitrary=make();Object.assign(arbitrary.snapshot.users[0],{name:'Unrelated',username:'Unrelated'});Object.assign(arbitrary.mappings[id(1)],{proxyName:'Unrelated',username:'Unrelated'});assert.throws(()=>plan(arbitrary));
});

test('reviewed group website mismatch permits identity only while pinning the complete website set',()=>{
 const f=fixture(),m=f.mappings[id(1)];f.snapshot.groups[0].websites=[oid(8),oid(9)];assert.throws(()=>plan(f));
 m.reviewedGroupWebsiteIds=[oid(9),oid(8)];assert.deepEqual(plan(f).links[0].update,{$set:{oaEmployeeId:id(1)}});
 for(const sites of [[oid(8)],[oid(8),oid(9),oid(7)]]){f.snapshot.groups[0].websites=sites;assert.throws(()=>plan(f));}
 f.snapshot.groups[0].websites=[oid(8),oid(9)];for(const reviewed of [[oid(8),oid(8)],[oid(3)],['bad'],null]){m.reviewedGroupWebsiteIds=reviewed;assert.throws(()=>plan(f));}
});

test('explicit user-confirmed spelling accepts pinned identity but rejects unapproved or competing names',()=>{
 const make=()=>{const f=fixture();Object.assign(f.snapshot.users[0],{name:'Alyce',username:'Alyce'});Object.assign(f.mappings[id(1)],{proxyName:'Alyce',username:'Alyce',identityAlias:'user-confirmed-spelling'});return f;};
 assert.equal(plan(make()).links.length,1);
 for(const mutate of [f=>delete f.mappings[id(1)].identityAlias,f=>f.snapshot.users.push({...f.snapshot.users[0],_id:oid(8),username:'ALICE',name:'ALICE'}),f=>f.roster.employees.push({...f.roster.employees[0],id:id(8),name:'ALYCE'}),f=>f.snapshot.users[0].username='SomeoneElse']){const f=make();mutate(f);assert.throws(()=>plan(f));}
 const oversized=fixture(),sites=Array.from({length:21},(_,i)=>oid(i+100));oversized.snapshot.groups[0].websites=sites;oversized.mappings[id(1)].reviewedGroupWebsiteIds=sites;assert.throws(()=>plan(oversized));
});

test('identity-only approval binds missing/different source brands without website or runtime writes',()=>{
 const make=()=>{const f=fixture();f.roster.employees[0].brandId=null;Object.assign(f.mappings[id(1)],{brandId:null,identityOnly:true,reviewedAccountWebsiteIds:[oid(3)]});return f;};
 const f=make();assert.deepEqual(plan(f).links[0].update,{$set:{oaEmployeeId:id(1)}});
 for(const mutate of [f=>delete f.mappings[id(1)].identityOnly,f=>f.snapshot.users[0].websites.push(oid(9)),f=>f.roster.employees.push({...f.roster.employees[0],id:id(8),brandId:id(9),name:'alice1'}),f=>f.snapshot.users.push({...f.snapshot.users[0],_id:oid(8),websites:[oid(9)],name:'Alice',username:'Alice'}),f=>f.snapshot.users[0].role='admin']){const bad=make();mutate(bad);assert.throws(()=>plan(bad));}
 const mismatch=make();mismatch.roster.employees[0].brandId=id(9);mismatch.mappings[id(1)].brandId=id(9);assert.equal(plan(mismatch).links.length,1);
 const otherSite=make();otherSite.snapshot.websites[0].name='OKAEC';assert.equal(plan(otherSite).links.length,1);delete otherSite.mappings[id(1)].identityOnly;assert.throws(()=>plan(otherSite));
 const admin=make();admin.snapshot.users.push({...admin.snapshot.users[0],_id:oid(9),role:'admin'});assert.equal(plan(admin).links.length,1);
});

test('identity-only keeps a reviewed stale server reference without requiring or editing its server document',()=>{
 const f=fixture();f.snapshot.servers=[];assert.throws(()=>plan(f));Object.assign(f.mappings[id(1)],{identityOnly:true,reviewedAccountWebsiteIds:[oid(3)]});const before=structuredClone(f.snapshot.groups);assert.deepEqual(plan(f).links[0].update,{$set:{oaEmployeeId:id(1)}});assert.deepEqual(f.snapshot.groups,before);
 f.snapshot.groups[0].server=oid(99);assert.throws(()=>plan(f));
});
