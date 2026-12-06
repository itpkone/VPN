const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const Fastify = require('fastify');
const routes = require('../src/routes/oaScreenshots.route').default;
const { UserModel } = require('../src/models/user.model');
const { WebsiteModel } = require('../src/models/website.model');
const { UserScreen } = require('../src/models/userScreen.model');
const employeeId = '00000000-0000-4000-8000-000000000001';
const brandId = '00000000-0000-4000-8000-000000000002';
const websiteId = '000000000000000000000003';
const saved = { ...process.env };
afterEach(() => {
  mock.restoreAll();
  for (const key of ['OA_SCREENSHOTS_ENABLED','OA_SCREENSHOTS_TOKEN','OA_SYNC_TARGETS','R2_PUBLIC','OA_SYNC_MAPPINGS','OA_SYNC_MAPPINGS_FILE']) {
    if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
  }
});
function chain(value) { const q = { select:()=>q, lean:()=>q, limit:()=>q, sort:()=>q, skip:()=>q, exec:async()=>value }; return q; }
function setup() {
  process.env.OA_SCREENSHOTS_ENABLED = 'true'; process.env.OA_SCREENSHOTS_TOKEN = 's'.repeat(32);
  process.env.OA_SYNC_TARGETS = JSON.stringify({ [brandId]: { websiteId, serverId:'000000000000000000000004' } });
  process.env.R2_PUBLIC = 'https://media.example';
  mock.method(WebsiteModel,'findById',()=>chain({name:'Jun88'}));
  mock.method(UserModel,'updateOne',()=>assert.fail('must not write users'));
  mock.method(UserModel,'create',()=>assert.fail('must not create users'));
}
async function request(extra='', headers={authorization:'Bearer '+'s'.repeat(32)}, overrides={}) {
  const app=Fastify();await app.register(routes);
  const query=new URLSearchParams({brandId,employeeName:'Alice',allowNameMatch:'true',startDate:'2026-11-01',endDate:'2026-11-02',...overrides});
  if(overrides.brandId===null)query.delete('brandId');
  try{return await app.inject({url:`/screenshots/${employeeId}?${query}${extra}`,headers});}
  finally{await app.close();}
}
test('screenshots require separate token and explicit read flag',async()=>{
  setup();mock.method(UserModel,'findOne',()=>assert.fail('no lookup'));
  assert.equal((await request('',{})).statusCode,401);
  delete process.env.OA_SCREENSHOTS_ENABLED;
  assert.equal((await request()).statusCode,503);
});
test('exact-name fallback is scoped to one website and refuses ambiguity',async()=>{
  setup();mock.method(UserModel,'findOne',()=>chain(null));
  mock.method(UserModel,'find',filter=>{assert.equal(filter.role,'user');assert.deepEqual(filter.websites,{$in:[websiteId]});assert.deepEqual(filter.$or,[{username:'Alice'},{name:'Alice'}]);return chain([{username:'a'},{username:'b'}]);});
  mock.method(UserScreen,'find',()=>assert.fail('no images on ambiguous match'));
  assert.equal((await request()).statusCode,409);
});
test('linked employee wins over name and exposes only allowed R2 image metadata',async()=>{
  setup();mock.method(UserModel,'findOne',filter=>{assert.equal(filter.oaEmployeeId,employeeId);return chain({_id:'current-account-id',username:'existing',role:'user',websites:[websiteId],oaEmployeeId:employeeId});});
  mock.method(UserModel,'find',()=>assert.fail('no name fallback for linked employee'));
  mock.method(UserScreen,'find',filter=>{assert.equal(filter.username,'existing');assert.equal(filter.userId,'current-account-id');assert.equal(filter.createdAt.$gte.toISOString(),'2026-10-31T17:00:00.000Z');return chain([{_id:'000000000000000000000009',createdAt:new Date('2026-11-01T10:00:00Z'),keys:['private'],files:[{file:'https://media.example/screens/a.png',thumbnail:'https://evil.example/a.png'},{file:'javascript:alert(1)'}]}]);});
  mock.method(UserScreen,'countDocuments',()=>chain(1));
  const response=await request();assert.equal(response.statusCode,200);
  const body=response.json();assert.equal(body.matched,true);assert.equal(body.items[0].files.length,1);
  assert.equal(body.items[0].files[0].thumbnail,'https://media.example/screens/a.png');
  assert.equal(response.body.includes('private'),false);assert.equal(response.body.includes('username'),false);
});
test('linked account outside website or promoted to admin cannot fall back to another person',async()=>{
  setup();mock.method(UserModel,'findOne',()=>chain({username:'Alice',role:'manager',websites:[websiteId]}));
  mock.method(UserModel,'find',()=>assert.fail('no fallback'));mock.method(UserScreen,'find',()=>assert.fail('no images'));
  assert.equal((await request()).json().matched,false);
});
test('name matching cannot adopt an account linked to another OA employee',async()=>{
  setup();mock.method(UserModel,'findOne',()=>chain(null));
  mock.method(UserModel,'find',()=>chain([{username:'Alice',role:'user',websites:[websiteId],oaEmployeeId:brandId}]));
  mock.method(UserScreen,'find',()=>assert.fail('no images'));
  assert.equal((await request()).statusCode,409);
});
test('invalid date and pagination are rejected before reading accounts',async()=>{
  setup();mock.method(UserModel,'findOne',()=>assert.fail('no lookup'));
  assert.equal((await request('&page=-1')).statusCode,400);
  for(const overrides of [{startDate:'2026-02-30'},{startDate:'2026-11-03',endDate:'2026-11-02'},{startDate:'2026-10-01',endDate:'2026-11-02'}])assert.equal((await request('',undefined,overrides)).statusCode,400);
});

test('valid uppercase website ObjectId still matches the same account scope',async()=>{
  setup();const site='abcdefabcdefabcdefabcdef';
  process.env.OA_SYNC_TARGETS=JSON.stringify({[brandId]:{websiteId:site.toUpperCase(),serverId:'000000000000000000000004'}});
  mock.method(UserModel,'findOne',()=>chain({_id:'owner',username:'Alice',role:'user',websites:[site]}));
  mock.method(UserScreen,'find',()=>chain([]));mock.method(UserScreen,'countDocuments',()=>chain(0));
  const response=await request();assert.equal(response.statusCode,200);assert.equal(response.json().matched,true);
});

test('31-day range is accepted and includes the last Bangkok millisecond',async()=>{
  setup();mock.method(UserModel,'findOne',()=>chain({_id:'owner',username:'Alice',role:'user',websites:[websiteId]}));
  mock.method(UserScreen,'find',filter=>{assert.equal(filter.createdAt.$lte.toISOString(),'2026-10-31T16:59:59.999Z');return chain([]);});
  mock.method(UserScreen,'countDocuments',()=>chain(0));
  assert.equal((await request('',undefined,{startDate:'2026-10-01',endDate:'2026-10-31'})).statusCode,200);
});

test('duplicate OA names cannot use name fallback but an explicit employee link still works',async()=>{
  setup();mock.method(UserModel,'findOne',()=>chain(null));mock.method(UserModel,'find',()=>assert.fail('no name fallback'));
  assert.equal((await request('',undefined,{allowNameMatch:'false'})).statusCode,409);
  mock.method(UserModel,'findOne',()=>chain({_id:'owner',username:'Alice',role:'user',websites:[websiteId]}));
  mock.method(UserScreen,'find',()=>chain([]));mock.method(UserScreen,'countDocuments',()=>chain(0));
  assert.equal((await request('',undefined,{allowNameMatch:'false'})).json().matched,true);
});

test('a linked user in a different website cannot expose captures or fall back by name',async()=>{
  setup();mock.method(UserModel,'findOne',()=>chain({_id:'owner',username:'Alice',role:'user',websites:['000000000000000000000099']}));
  mock.method(UserModel,'find',()=>assert.fail('no fallback'));mock.method(UserScreen,'find',()=>assert.fail('no images'));
  assert.equal((await request()).json().matched,false);
});

test('approved identity-only screenshot access supports missing/different brand and rejects stale pins',async()=>{
 setup();const uid='000000000000000000000020',gid='000000000000000000000030',actual='000000000000000000000099';
 const user={_id:uid,username:'Alice',name:'Alice',role:'user',group_id:gid,websites:[actual],oaEmployeeId:employeeId};
 const mapping={userId:uid,username:'Alice',proxyName:'Alice',name:'Alice',brandId:null,shiftId:null,groupId:gid,websiteId:actual,serverId:'000000000000000000000004',oaStart:null,oaEnd:null,groupStart:'',groupEnd:'',identityOnly:true,reviewedAccountWebsiteIds:[actual]};
 process.env.OA_SYNC_MAPPINGS=JSON.stringify({[employeeId]:mapping});delete process.env.OA_SYNC_MAPPINGS_FILE;
 mock.method(UserModel,'findOne',()=>chain(user));mock.method(UserModel,'find',()=>assert.fail('no fallback'));mock.method(UserScreen,'find',()=>chain([]));mock.method(UserScreen,'countDocuments',()=>chain(0));
 assert.equal((await request('',undefined,{brandId:null})).json().matched,true);
 for(const changes of [{brandId},{employeeName:'Changed'}])assert.notEqual((await request('',undefined,{brandId:null,...changes})).json().matched,true);
 user.websites.push(websiteId);assert.notEqual((await request('',undefined,{brandId:null})).json().matched,true);user.websites=[actual];user.role='admin';assert.notEqual((await request('',undefined,{brandId:null})).json().matched,true);user.role='user';
 mapping.brandId=brandId;process.env.OA_SYNC_MAPPINGS=JSON.stringify({[employeeId]:mapping});assert.equal((await request()).json().matched,true);
 delete process.env.OA_SYNC_MAPPINGS;assert.equal((await request()).json().matched,false);
});
