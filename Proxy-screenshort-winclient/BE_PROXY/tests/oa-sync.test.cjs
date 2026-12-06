const {test}=require('node:test');
const assert=require('node:assert/strict');
const {parseRoster, syncRoster, validSyncToken}=require('../src/services/oaSync.service');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const roster=()=>({source:'oa-checkin',employees:[{id:id(1),name:'Alice',brandId:id(2),shiftId:id(3),active:true}],shifts:[{id:id(3),name:'Night',start:'20:00',end:'08:00',active:true}]});
const targets={[id(2)]:{websiteId:'000000000000000000000011',serverId:'000000000000000000000012'}};
const mappings={[id(1)]:{name:'Alice',username:'Alice',proxyName:'Alice',brandId:id(2),shiftId:id(3),userId:'000000000000000000000013',groupId:'000000000000000000000014',websiteId:targets[id(2)].websiteId,serverId:targets[id(2)].serverId,oaStart:'20:00',oaEnd:'08:00',groupStart:'20:00',groupEnd:'08:00'}};
function store(){const users=new Map();return {users,calls:0,async validateTarget(){return true},async mapEmployee(e,shift,target){this.calls++;const exists=users.has(e.id);users.set(e.id,{...e,websiteId:target.websiteId,shift});return exists?'skipped':'updated'}};}

test('token requires configured matching secret',()=>{assert.equal(validSyncToken(undefined,undefined),false);assert.equal(validSyncToken('x'.repeat(32),'Bearer '+'x'.repeat(32)),true);assert.equal(validSyncToken('x'.repeat(32),'Bearer '+'y'.repeat(32)),false)});
test('duplicates and invalid times are rejected before writing',()=>{const r=roster();r.employees.push(r.employees[0]);assert.throws(()=>parseRoster(r));const b=roster();b.shifts[0].end='99:00';assert.throws(()=>parseRoster(b))});
test('manual imports are idempotent and route to the matching brand only',async()=>{const s=store();assert.equal((await syncRoster(parseRoster(roster()),targets,s,mappings)).updated,1);assert.equal((await syncRoster(parseRoster(roster()),targets,s,mappings)).skipped,1);assert.equal(s.users.size,1);assert.equal(s.users.get(id(1)).websiteId,targets[id(2)].websiteId)});
test('unknown brand/inactive/missing shift do not create accounts',async()=>{const s=store();const r=roster();r.employees[0].brandId=id(9);assert.equal((await syncRoster(parseRoster(r),targets,s,mappings)).skipped,1);r.employees[0].brandId=id(2);r.employees[0].active=false;assert.equal((await syncRoster(parseRoster(r),targets,s,mappings)).skipped,1);r.employees[0].active=true;r.employees[0].shiftId=id(99);assert.equal((await syncRoster(parseRoster(r),targets,s,mappings)).failed,1);assert.equal(s.users.size,0)});
test('invalid target is rejected before group writes',async()=>{const s=store();s.validateTarget=async()=>false;const r=await syncRoster(parseRoster(roster()),targets,s,mappings);assert.equal(r.failed,1);assert.equal(s.calls,0)});
test('write failure is reported as partial and continues',async()=>{const s=store();s.mapEmployee=async()=>{throw Error('secret database details')};const r=await syncRoster(parseRoster(roster()),targets,s,mappings);assert.equal(r.failed,1);assert.equal(r.created,0);assert.equal(JSON.stringify(r).includes('secret'),false)});

test('all-day source hours are preserved for mapping; runtime hours are never normalized or written',async()=>{const r=roster();r.shifts[0].end='20:00';const s=store();assert.equal((await syncRoster(parseRoster(r),targets,s,mappings)).updated,1);assert.equal(s.users.get(id(1)).shift.start,'20:00');assert.equal(s.users.get(id(1)).shift.end,'20:00');});

test('numeric alias cannot claim an OA numeric-name employee or duplicate base on the same brand',async()=>{
 const r=roster();r.employees.push({...r.employees[0],id:id(9),name:'Alice28'});const s=store();
 const result=await syncRoster(r,targets,s,{[id(1)]:{identityAlias:'user-confirmed-numeric-suffix'}});
 assert.equal(result.errors[0].employeeId,id(1));assert.equal(result.errors[0].code,'account_conflict');assert.equal(s.users.has(id(1)),false);
});

test('case-insensitive source duplicates invalidate reviewed aliases before the store is called',async()=>{
 const r=roster();r.employees.push({...r.employees[0],id:id(9),name:'alice28'});const s=store();const result=await syncRoster(r,targets,s,{[id(1)]:{identityAlias:'user-confirmed-numeric-suffix'}});assert.equal(result.errors[0].employeeId,id(1));assert.equal(s.users.has(id(1)),false);
});

test('user-confirmed spelling cannot claim another OA source name',async()=>{
 const r=roster();r.employees.push({...r.employees[0],id:id(9),name:'ALYCE'});const s=store();const result=await syncRoster(r,targets,s,{[id(1)]:{name:'Alice',username:'Alyce',proxyName:'Alyce',identityAlias:'user-confirmed-spelling'}});assert.equal(result.errors[0].employeeId,id(1));assert.equal(s.users.has(id(1)),false);
});

test('manual sync skips identity-only mappings without target validation or any account write',async()=>{const r=roster(),s=store();s.validateTarget=()=>assert.fail('identity-only target check');const result=await syncRoster(r,targets,s,{[id(1)]:{identityOnly:true}});assert.equal(result.skipped,1);assert.equal(s.calls,0);});

test('unmapped employees are skipped while a reviewed account conflict is still reported',async()=>{
 const r=roster();r.employees.push({...r.employees[0],id:id(4),name:'Reviewed'});
 const calls=[];const s=store();s.mapEmployee=async e=>{calls.push(e.id);throw Error('account_conflict')};
 const result=await syncRoster(r,targets,s,{[id(4)]:{name:'Reviewed'}});
 assert.deepEqual(result,{created:0,updated:0,skipped:1,failed:1,errors:[{employeeId:id(4),code:'account_conflict'}]});
 assert.deepEqual(calls,[id(4)]);
});
