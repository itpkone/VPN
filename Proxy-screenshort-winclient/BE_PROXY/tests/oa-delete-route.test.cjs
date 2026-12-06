const {test,afterEach,mock}=require('node:test');const assert=require('node:assert/strict');const Fastify=require('fastify');
const route=require('../src/routes/oaDelete.route').default,service=require('../src/services/oaDelete.service');
const {OaSyncLock}=require('../src/services/oaSync.store');
const original={enabled:process.env.OA_DELETE_ENABLED,token:process.env.OA_SYNC_TOKEN};
const employee={id:'00000000-0000-4000-8000-000000000001',name:'Alice',brandId:null};
afterEach(()=>{mock.restoreAll();for(const [k,v] of [['OA_DELETE_ENABLED',original.enabled],['OA_SYNC_TOKEN',original.token]]){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
async function request(action='delete-preview',body={employee},auth=true){process.env.OA_SYNC_TOKEN='x'.repeat(40);const app=Fastify();await app.register(route);try{return await app.inject({method:'POST',url:'/employees/'+employee.id+'/'+action,payload:body,headers:auth?{authorization:'Bearer '+'x'.repeat(40)}:{}})}finally{await app.close()}}
test('receiver rejects missing secret, disabled feature and invalid confirmation before writes',async()=>{
 mock.method(service,'executeDeletion',()=>assert.fail('delete'));mock.method(OaSyncLock,'findOneAndUpdate',()=>assert.fail('lock'));
 process.env.OA_DELETE_ENABLED='true';assert.equal((await request('delete',{},false)).statusCode,401);
 delete process.env.OA_DELETE_ENABLED;assert.equal((await request()).statusCode,503);
 process.env.OA_DELETE_ENABLED='true';assert.equal((await request('delete',{employee})).statusCode,400);
 assert.equal((await request('delete-preview',{employee:{...employee,id:'wrong'}})).statusCode,400);
});
test('preview does not acquire a lock or delete anything',async()=>{
 process.env.OA_DELETE_ENABLED='true';mock.method(OaSyncLock,'findOneAndUpdate',()=>assert.fail('lock'));
 mock.method(service,'previewDeletion',async()=>({account:null,confirmationToken:'signed'}));
 assert.equal((await request()).statusCode,200);
});
test('busy sync mutex prevents deletion',async()=>{
 process.env.OA_DELETE_ENABLED='true';mock.method(OaSyncLock,'findOneAndUpdate',()=>({exec:async()=>{throw Error('busy')}}));mock.method(service,'executeDeletion',()=>assert.fail('delete'));
 assert.equal((await request('delete',{employee,confirmationToken:'signed'})).statusCode,409);
});
test('confirmed request releases mutex after conflict and does not disclose internal errors',async()=>{
 process.env.OA_DELETE_ENABLED='true';let released=0;
 mock.method(OaSyncLock,'findOneAndUpdate',()=>({exec:async()=>({busy:true})}));mock.method(OaSyncLock,'updateOne',()=>({exec:async()=>{released++;return {matchedCount:1}}}));
 mock.method(service,'executeDeletion',async()=>{throw Error('delete_conflict')});assert.equal((await request('delete',{employee,confirmationToken:'signed'})).statusCode,409);
 mock.method(service,'executeDeletion',async()=>{throw Error('private details')});const r=await request('delete',{employee,confirmationToken:'signed'});assert.equal(r.statusCode,503);assert.equal(r.json().error,'delete_failed');assert.equal(released,2);
});
