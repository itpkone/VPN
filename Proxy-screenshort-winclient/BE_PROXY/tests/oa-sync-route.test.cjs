const {test,beforeEach,afterEach,mock}=require('node:test');
const assert=require('node:assert/strict');
const Fastify=require('fastify');
const routes=require('../src/routes/oaSync.route').default;
const {OaSyncLock}=require('../src/services/oaSync.store');
const {mongoSyncStore}=require('../src/services/oaSync.store');
const syncStoreModule=require('../src/services/oaSync.store');
const saved={token:process.env.OA_SYNC_TOKEN,targets:process.env.OA_SYNC_TARGETS};
const savedEnabled=process.env.OA_SYNC_ENABLED;
const savedMappings=process.env.OA_SYNC_MAPPINGS;
const savedMappingsFile=process.env.OA_SYNC_MAPPINGS_FILE;
beforeEach(()=>{delete process.env.OA_SYNC_MAPPINGS_FILE;});
afterEach(()=>{if(savedMappingsFile===undefined)delete process.env.OA_SYNC_MAPPINGS_FILE;else process.env.OA_SYNC_MAPPINGS_FILE=savedMappingsFile;});
beforeEach(()=>{process.env.OA_SYNC_MAPPINGS=JSON.stringify({'00000000-0000-4000-8000-000000000001':{userId:'000000000000000000000021',username:'Member',proxyName:'Member',name:'Member',brandId:'00000000-0000-4000-8000-000000000001',shiftId:'00000000-0000-4000-8000-000000000001',groupId:'000000000000000000000022',websiteId:'000000000000000000000002',serverId:'000000000000000000000003',oaStart:'20:00',oaEnd:'08:00',groupStart:'19:50',groupEnd:'08:05'}});process.env.OA_SYNC_ENABLED='true';mock.method(syncStoreModule,'syncIndexesReady',async()=>true);});
afterEach(()=>{if(savedEnabled===undefined)delete process.env.OA_SYNC_ENABLED;else process.env.OA_SYNC_ENABLED=savedEnabled;});
afterEach(()=>{mock.restoreAll();for(const [key,v]of [['OA_SYNC_TOKEN',saved.token],['OA_SYNC_TARGETS',saved.targets],['OA_SYNC_MAPPINGS',savedMappings]]){if(v===undefined)delete process.env[key];else process.env[key]=v;}});
async function request(headers,payload={source:'oa-checkin',employees:[],shifts:[]}){const app=Fastify();await app.register(routes);try{return await app.inject({method:'POST',url:'/employees',headers,payload});}finally{await app.close();}}

test('deployment defaults to sync disabled even with valid credentials and targets; no lock or writes',async()=>{
 process.env.OA_SYNC_TOKEN='x'.repeat(32);
 process.env.OA_SYNC_TARGETS=JSON.stringify({'00000000-0000-4000-8000-000000000001':{websiteId:'000000000000000000000002',serverId:'000000000000000000000003'}});
 mock.method(OaSyncLock,'findOneAndUpdate',()=>assert.fail('must not acquire/write lock'));
 delete process.env.OA_SYNC_ENABLED;
 const response=await request({authorization:'Bearer '+'x'.repeat(32)});
 assert.equal(response.statusCode,503);
 assert.equal(response.json().error,'sync_disabled');
});
test('missing or wrong secret cannot trigger sync',async()=>{process.env.OA_SYNC_TOKEN='x'.repeat(32);for(const h of [{},{authorization:'Bearer wrong'}])assert.equal((await request(h)).statusCode,401);});
test('valid token with missing mappings fails closed',async()=>{process.env.OA_SYNC_TOKEN='x'.repeat(32);delete process.env.OA_SYNC_TARGETS;assert.equal((await request({authorization:'Bearer '+'x'.repeat(32)})).statusCode,503);});

test('enabled sync with missing indexes does not acquire the write lock',async()=>{
 process.env.OA_SYNC_TOKEN='x'.repeat(32);
 process.env.OA_SYNC_TARGETS=JSON.stringify({'00000000-0000-4000-8000-000000000001':{websiteId:'000000000000000000000002',serverId:'000000000000000000000003'}});
 mock.method(syncStoreModule,'syncIndexesReady',async()=>false);
 mock.method(OaSyncLock,'findOneAndUpdate',()=>assert.fail('lock write'));
 const response=await request({authorization:'Bearer '+'x'.repeat(32)});
 assert.equal(response.statusCode,503);
 assert.equal(response.json().error,'sync_indexes_not_ready');
});
test('busy durable lock rejects second import',async()=>{process.env.OA_SYNC_TOKEN='x'.repeat(32);process.env.OA_SYNC_TARGETS=JSON.stringify({'00000000-0000-4000-8000-000000000001':{websiteId:'000000000000000000000002',serverId:'000000000000000000000003'}});mock.method(OaSyncLock,'findOneAndUpdate',()=>({exec:async()=>{throw Object.assign(new Error(),{code:11000});}}));assert.equal((await request({authorization:'Bearer '+'x'.repeat(32)})).statusCode,409);});

test('partial write failure returns counts and releases the import lock',async()=>{
 process.env.OA_SYNC_TOKEN='x'.repeat(32);
 const id='00000000-0000-4000-8000-000000000001';
 process.env.OA_SYNC_TARGETS=JSON.stringify({[id]:{websiteId:'000000000000000000000002',serverId:'000000000000000000000003'}});
 mock.method(OaSyncLock,'findOneAndUpdate',()=>({exec:async()=>({busy:true})}));
 let released=false;
 mock.method(OaSyncLock,'updateOne',(_where,update)=>({exec:async()=>{released=update.$set.busy===false;}}));
 mock.method(mongoSyncStore,'validateTarget',async()=>true);
 mock.method(mongoSyncStore,'mapEmployee',async()=>{throw new Error('private database details');});
 const response=await request({authorization:'Bearer '+'x'.repeat(32)},{source:'oa-checkin',employees:[{id,name:'Member',brandId:id,shiftId:id,active:true}],shifts:[{id,name:'Night',start:'20:00',end:'08:00',active:true}]});
 assert.equal(response.statusCode,200);
 assert.equal(response.json().failed,1);
 assert.equal(response.json().errors[0].code,'sync_write_failed');
 assert.equal(released,true);
});

test('missing reviewed employee mappings fails before taking the lock',async()=>{process.env.OA_SYNC_TOKEN='x'.repeat(32);process.env.OA_SYNC_TARGETS=JSON.stringify({'00000000-0000-4000-8000-000000000001':{websiteId:'000000000000000000000002'}});delete process.env.OA_SYNC_MAPPINGS;mock.method(OaSyncLock,'findOneAndUpdate',()=>assert.fail('lock write'));const r=await request({authorization:'Bearer '+'x'.repeat(32)});assert.equal(r.statusCode,503);assert.equal(r.json().error,'sync_not_configured');});

test('reviewed mappings can be loaded from a bounded server-side file',async()=>{
 const fs=require('node:fs/promises');const json=process.env.OA_SYNC_MAPPINGS;
 delete process.env.OA_SYNC_MAPPINGS;process.env.OA_SYNC_MAPPINGS_FILE='/config/oa-mapping.json';
 process.env.OA_SYNC_TOKEN='x'.repeat(32);process.env.OA_SYNC_TARGETS=JSON.stringify({'00000000-0000-4000-8000-000000000001':{websiteId:'000000000000000000000002'}});
 mock.method(fs,'stat',async()=>({size:json.length}));mock.method(fs,'readFile',async path=>{assert.equal(path,'/config/oa-mapping.json');return json;});
 mock.method(OaSyncLock,'findOneAndUpdate',()=>({exec:async()=>({busy:true})}));mock.method(OaSyncLock,'updateOne',()=>({exec:async()=>({matchedCount:1})}));
 assert.equal((await request({authorization:'Bearer '+'x'.repeat(32)})).statusCode,200);
 mock.method(fs,'stat',async()=>({size:6*1024*1024}));mock.method(OaSyncLock,'findOneAndUpdate',()=>assert.fail('lock write'));
 assert.equal((await request({authorization:'Bearer '+'x'.repeat(32)})).statusCode,503);
});
