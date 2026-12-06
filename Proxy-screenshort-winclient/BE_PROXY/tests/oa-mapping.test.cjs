const {test,afterEach,mock}=require('node:test');
const assert=require('node:assert/strict');
const {parseMappings}=require('../src/services/oaSync.service');
const {mongoSyncStore}=require('../src/services/oaSync.store');
const {UserModel}=require('../src/models/user.model');
const {GroupModel}=require('../src/models/group.model');
const Server=require('../src/models/server.model').default;
const q=x=>({exec:async()=>x});
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const oid=n=>String(n).padStart(24,'0');
const employee={id:id(1),name:'Alice',brandId:id(2),shiftId:id(3),active:true};
const shift={id:id(3),name:'Night',start:'20:00',end:'08:00',active:true};
const shiftMetadata=({id,name,start,end})=>({id,name,start,end});
const target={websiteId:oid(11),serverId:oid(12)};
const mapping=()=>({userId:oid(21),username:'alice-vpn',proxyName:'Alice',name:'Alice',brandId:id(2),shiftId:id(3),groupId:oid(22),websiteId:oid(11),serverId:oid(12),oaStart:'20:00',oaEnd:'08:00',groupStart:'19:50',groupEnd:'08:05'});
afterEach(()=>mock.restoreAll());
function fixture(){
 const user={_id:oid(21),role:'user',name:'Alice',username:'alice-vpn',group_id:oid(22),websites:[oid(11)],isConnected:true,status:true,password:'unchanged',totpSessionUntil:999};
 const group={_id:oid(22),name:'Existing night',server:oid(12),websites:[oid(11),oid(99)],start_time:'19:50',end_time:'08:05'};
 const writes=[];
 mock.method(UserModel,'findById',()=>q(user));mock.method(GroupModel,'findById',()=>q(group));mock.method(Server,'findById',()=>q({_id:oid(12)}));
 mock.method(UserModel,'findOne',()=>q(null));
 mock.method(UserModel,'create',()=>assert.fail('user creation'));
 mock.method(GroupModel,'updateOne',()=>assert.fail('group modification'));
 mock.method(GroupModel,'findOneAndUpdate',()=>assert.fail('group upsert'));
 mock.method(UserModel,'updateOne',(filter,update,options)=>{writes.push({filter,update,options});Object.assign(user,update.$set);return q({matchedCount:1});});
 return {user,group,writes,run:(m=mapping())=>mongoSyncStore.mapEmployee(employee,shift,target,m)};
}

test('mapping configuration requires reviewed IDs and rejects reused accounts',()=>{
 const m={[id(1)]:mapping()};assert.deepEqual(parseMappings(JSON.stringify(m)),m);
 for(const raw of [undefined,'{}','[]',JSON.stringify({...m,[id(9)]:mapping()}),JSON.stringify({[id(1)]:{...mapping(),groupId:'bad'}})])assert.throws(()=>parseMappings(raw));
 // Several employees/shifts may use the same existing network group.
 assert.equal(Object.keys(parseMappings(JSON.stringify({...m,[id(9)]:{...mapping(),userId:oid(99),username:'bob'}}))).length,2);
});

test('connected user and shared multi-brand group retain every runtime field; repeat is a no-op',async()=>{
 const f=fixture();const beforeUser={...f.user},beforeGroup={...f.group};
 assert.equal(await f.run(),'updated');
 assert.deepEqual(f.user,{...beforeUser,oaEmployeeId:employee.id,oaShift:shiftMetadata(shift)});assert.deepEqual(f.group,beforeGroup);
 assert.deepEqual(f.writes[0].update,{$set:{oaEmployeeId:employee.id,oaShift:shiftMetadata(shift)}});
 assert.equal(f.writes[0].options.upsert,false);assert.equal(f.writes[0].options.timestamps,false);
 assert.equal(f.writes[0].filter.group_id,oid(22));assert.equal(f.writes[0].filter.role,'user');assert.equal(f.writes[0].filter.username,'alice-vpn');
 assert.equal(await f.run(),'skipped');assert.equal(f.writes.length,1);
});

test('missing mapping and deleted users/groups fail without replacement',async()=>{
 const f=fixture();await assert.rejects(()=>mongoSyncStore.mapEmployee(employee,shift,target,undefined),/account_conflict/);
 mock.method(UserModel,'findById',()=>q(null));await assert.rejects(f.run,/account_conflict/);
 mock.method(UserModel,'findById',()=>q(f.user));mock.method(GroupModel,'findById',()=>q(null));await assert.rejects(f.run,/group_conflict/);
 assert.equal(f.writes.length,0);
});

test('wrong source identity, account, role, brand or membership fails before writes',async()=>{
 const f=fixture(),original={...f.user};
 for(const changes of [{role:'admin'},{oaEmployeeId:id(9)},{name:'Other'},{username:'other'},{websites:[oid(99)]},{group_id:oid(99)}]){
  Object.assign(f.user,original);delete f.user.oaEmployeeId;Object.assign(f.user,changes);await assert.rejects(f.run,/account_conflict/);
 }
 Object.assign(f.user,original);delete f.user.oaEmployeeId;
 for(const changes of [{brandId:id(9)},{websiteId:oid(99)}])await assert.rejects(()=>f.run({...mapping(),...changes}),/account_conflict/);
 assert.equal(f.writes.length,0);
});

test('group/server/hours changes require a new manual review, never a runtime update',async()=>{
 const f=fixture(),original={...f.group};
 for(const changes of [{websites:[oid(99)]},{server:oid(99)},{start_time:'08:00'},{end_time:'20:00'}]){
  Object.assign(f.group,original,changes);await assert.rejects(f.run,/group_conflict/);
 }
 Object.assign(f.group,original);mock.method(Server,'findById',()=>q(null));await assert.rejects(f.run,/group_conflict/);assert.equal(f.writes.length,0);
});

test('source already bound elsewhere and concurrent user edits cannot overwrite links',async()=>{
 const f=fixture();mock.method(UserModel,'findOne',()=>q({_id:oid(99)}));await assert.rejects(f.run,/account_conflict/);
 assert.equal(f.writes.length,0);mock.method(UserModel,'findOne',()=>q(null));mock.method(UserModel,'updateOne',()=>q({matchedCount:0}));await assert.rejects(f.run,/account_conflict/);
});

test('employees without an OA shift can bind identity without inventing a shift or changing group hours',async()=>{
 const f=fixture(),before={...f.group};const m={...mapping(),shiftId:null,oaStart:null,oaEnd:null};
 assert.deepEqual(parseMappings(JSON.stringify({[id(1)]:m}))[id(1)],m);
 assert.equal(await mongoSyncStore.mapEmployee({...employee,shiftId:null},undefined,target,m),'updated');
 assert.deepEqual(f.group,before);
 assert.equal(await mongoSyncStore.mapEmployee(employee,shift,target,m),'updated');
 assert.deepEqual(f.user.oaShift,shiftMetadata(shift));assert.deepEqual(f.group,before);
 assert.equal(f.writes[1].filter.oaEmployeeId,employee.id);
});

test('new OA shift and hours update metadata only on the same linked connected account',async()=>{
 const f=fixture();f.user.oaEmployeeId=employee.id;f.user.oaShift=shiftMetadata(shift);
 const beforeUser={...f.user},beforeGroup={...f.group};
 const next={id:id(8),name:'Day',start:'08:00',end:'20:00',active:true};
 const run=()=>mongoSyncStore.mapEmployee({...employee,shiftId:next.id},next,target,mapping());
 assert.equal(await run(),'updated');
 assert.deepEqual(f.user,{...beforeUser,oaShift:shiftMetadata(next)});assert.deepEqual(f.group,beforeGroup);
 assert.equal(await run(),'skipped');assert.equal(f.writes.length,1);
 next.start='08:30';assert.equal(await run(),'updated');assert.equal(f.user.oaShift.start,'08:30');
 assert.deepEqual(f.group,beforeGroup);
});

test('unknown, mismatched or inactive OA shifts cannot overwrite a linked account',async()=>{
 const f=fixture();f.user.oaEmployeeId=employee.id;
 for(const invalid of [undefined,{...shift,id:id(9)},{...shift,active:false}]){
  await assert.rejects(()=>mongoSyncStore.mapEmployee(employee,invalid,target,mapping()),/shift_unavailable/);
 }
 assert.equal(f.writes.length,0);
});

test('clearing OA shift clears only source metadata and repeat stays a no-op',async()=>{
 const f=fixture();f.user.oaEmployeeId=employee.id;f.user.oaShift=shiftMetadata(shift);
 const beforeUser={...f.user},beforeGroup={...f.group};
 const run=()=>mongoSyncStore.mapEmployee({...employee,shiftId:null},undefined,target,mapping());
 assert.equal(await run(),'updated');assert.deepEqual(f.user,{...beforeUser,oaShift:null});
 assert.deepEqual(f.group,beforeGroup);assert.equal(await run(),'skipped');
});

test('a changed display name blocks a stale mapping even when username still matches OA name',async()=>{
 const f=fixture();f.user.username='Alice';f.user.name='Different owner';
 await assert.rejects(()=>f.run({...mapping(),username:'Alice'}),/account_conflict/);
 assert.equal(f.writes.length,0);
});

test('explicit numeric alias retains pinned account, same-site uniqueness and metadata-only writes',async()=>{
 const f=fixture();f.user.name='Alice28';f.user.username='Alice28';
 const m={...mapping(),username:'Alice28',proxyName:'Alice28',identityAlias:'user-confirmed-numeric-suffix'};
 let candidates=[f.user];
 mock.method(UserModel,'find',query=>{assert.equal(query.websites,target.websiteId);assert.equal(query.$or[0].name.test('Alice28'),true);assert.equal(query.$or[0].name.test('Alice'),true);assert.equal(query.$or[0].name.test('AliceX'),false);return q(candidates);});
 assert.equal(await f.run(m),'updated');assert.deepEqual(f.writes[0].update,{$set:{oaEmployeeId:employee.id,oaShift:shiftMetadata(shift)}});
 candidates=[f.user,{_id:oid(99),name:'Alice9'}];await assert.rejects(()=>f.run(m),/account_conflict/);
 candidates=[f.user];await assert.rejects(()=>f.run({...m,identityAlias:undefined}),/account_conflict/);
 assert.throws(()=>parseMappings(JSON.stringify({[employee.id]:{...m,identityAlias:'guess'}})));
 assert.throws(()=>parseMappings(JSON.stringify({[employee.id]:{...m,username:'AliceX',proxyName:'AliceX'}})));
 assert.equal(f.writes.length,1);
});

test('Telegram mapping validates documented identity forms and refuses unrelated manual aliases',()=>{
 const rows=[['CHERBELL','CHERBELLE','FTOL-CHERBELLE-MK8','FT'],['LEMON','ODLEMON','ODOL-LEMON-MB66','OD'],['UKRAINE','ODOLUKRAINE','ODOL-UKRAINE-XM66','OD']];
 for(const [name,username,tgName,department] of rows){const m={...mapping(),name,username,proxyName:username,identityAlias:'reviewed-telegram-name',reviewedTelegramName:tgName,reviewedTelegramUsername:null,reviewedDepartment:department};assert.equal(parseMappings(JSON.stringify({[employee.id]:m}))[employee.id].username,username);assert.throws(()=>parseMappings(JSON.stringify({[employee.id]:{...m,username:'UNRELATED',proxyName:'UNRELATED'}})));}
 const m={...mapping(),name:'LAFA',username:'LAFAPG',proxyName:'LAFAPG',identityAlias:'reviewed-telegram-name',reviewedTelegramName:'AMOL-LAFA-769PG',reviewedTelegramUsername:'LAFA_711PG',reviewedDepartment:'AM'};assert.equal(parseMappings(JSON.stringify({[employee.id]:m}))[employee.id].username,'LAFAPG');
 for(const changes of [{reviewedTelegramUsername:'LAFA_711XX'},{reviewedTelegramName:'AMOL-LAFA-XPG'},{reviewedTelegramUsername:'OTHER_711PG'}])assert.throws(()=>parseMappings(JSON.stringify({[employee.id]:{...m,...changes}})));
});

test('Telegram receiver revalidates pinned user, same-site ambiguity and metadata-only writes',async()=>{
 const f=fixture();f.user.name='ODAlice';f.user.username='ODAlice';
 const m={...mapping(),username:'ODAlice',proxyName:'ODAlice',identityAlias:'reviewed-telegram-name',reviewedTelegramName:'ODOL-Alice-MB66',reviewedTelegramUsername:null,reviewedDepartment:'OD'};
 let candidates=[f.user];mock.method(UserModel,'find',query=>{assert.equal(query.websites,target.websiteId);assert.equal(query.$or[0].name.test('odalice'),true);assert.equal(query.$or[0].name.test('ALICE'),true);return q(candidates);});
 assert.equal(await f.run(m),'updated');assert.deepEqual(f.writes[0].update,{$set:{oaEmployeeId:employee.id,oaShift:shiftMetadata(shift)}});
 candidates=[f.user,{_id:oid(99)}];await assert.rejects(()=>f.run(m),/account_conflict/);candidates=[f.user];
 f.user.role='trainer';await assert.rejects(()=>f.run(m),/account_conflict/);f.user.role='user';f.user.websites=[oid(99)];await assert.rejects(()=>f.run(m),/account_conflict/);assert.equal(f.writes.length,1);
});

test('reviewed group website exception validates unique IDs and cannot include the account target',()=>{
 const m={...mapping(),reviewedGroupWebsiteIds:[oid(98),oid(99)]};assert.deepEqual(parseMappings(JSON.stringify({[employee.id]:m}))[employee.id],m);
 for(const sites of [null,['bad'],[oid(99),oid(99)],[target.websiteId],Array.from({length:21},(_,i)=>oid(i+100))])assert.throws(()=>parseMappings(JSON.stringify({[employee.id]:{...m,reviewedGroupWebsiteIds:sites}})));
});

test('reviewed group website mismatch preserves routing and rejects any later website change',async()=>{
 const f=fixture();f.group.websites=[oid(98),oid(99)];const before={...f.group};await assert.rejects(f.run,/group_conflict/);
 const m={...mapping(),reviewedGroupWebsiteIds:[oid(99),oid(98)]};assert.equal(await f.run(m),'updated');assert.deepEqual(f.group,before);assert.deepEqual(f.writes[0].update,{$set:{oaEmployeeId:employee.id,oaShift:shiftMetadata(shift)}});
 f.group.websites=[oid(98)];await assert.rejects(()=>f.run(m),/group_conflict/);f.group.websites=[oid(98),oid(99),target.websiteId];await assert.rejects(()=>f.run(m),/group_conflict/);assert.equal(f.writes.length,1);
});

test('user-confirmed spelling accepts only explicit pinned configuration and checks competing accounts',async()=>{
 const f=fixture();f.user.name='Alyce';f.user.username='Alyce';const m={...mapping(),username:'Alyce',proxyName:'Alyce',identityAlias:'user-confirmed-spelling'};
 assert.deepEqual(parseMappings(JSON.stringify({[employee.id]:m}))[employee.id],m);
 let candidates=[f.user];mock.method(UserModel,'find',query=>{assert.equal(query.$or[0].name.test('Alice'),true);assert.equal(query.$or[0].name.test('ALYCE'),true);return q(candidates);});
 assert.equal(await f.run(m),'updated');await assert.rejects(()=>f.run({...m,identityAlias:undefined}),/account_conflict/);
 candidates=[f.user,{_id:oid(99)}];await assert.rejects(()=>f.run(m),/account_conflict/);assert.equal(f.writes.length,1);
 assert.throws(()=>parseMappings(JSON.stringify({[employee.id]:{...m,identityAlias:'unconfirmed-spelling'}})));
});

test('identity-only config requires explicit true and complete pinned account websites',()=>{
 const m={...mapping(),brandId:null,identityOnly:true,reviewedAccountWebsiteIds:[target.websiteId]};assert.deepEqual(parseMappings(JSON.stringify({[employee.id]:m}))[employee.id],m);
 for(const changes of [{identityOnly:false},{identityOnly:undefined},{reviewedAccountWebsiteIds:undefined},{reviewedAccountWebsiteIds:[]},{reviewedAccountWebsiteIds:[oid(99)]},{reviewedAccountWebsiteIds:[target.websiteId,target.websiteId]}])assert.throws(()=>parseMappings(JSON.stringify({[employee.id]:{...m,...changes}})));
});
