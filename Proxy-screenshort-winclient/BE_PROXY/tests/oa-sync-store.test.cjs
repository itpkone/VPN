const {test,afterEach,mock}=require('node:test');
const assert=require('node:assert/strict');
const {mongoSyncStore}=require('../src/services/oaSync.store');
const {syncIndexesReady}=require('../src/services/oaSync.store');
const {UserModel}=require('../src/models/user.model');
const {GroupModel}=require('../src/models/group.model');
const {WebsiteModel}=require('../src/models/website.model');
const q=data=>({exec:async()=>data});
const employee={id:'00000000-0000-4000-8000-000000000001',name:'Alice',groupId:'group',websiteId:'site',start:'20:00',end:'08:00'};
afterEach(()=>mock.restoreAll());

test('import requires the unique employee source index and never builds them on request',async()=>{
 mock.method(UserModel.collection,'listIndexes',()=>({toArray:async()=>[]}));
 mock.method(GroupModel.collection,'listIndexes',()=>({toArray:async()=>[]}));
 assert.equal(await syncIndexesReady(),false);
 mock.method(UserModel.collection,'listIndexes',()=>({toArray:async()=>[{key:{oaEmployeeId:1},unique:true,partialFilterExpression:{oaEmployeeId:{$type:'string'}}}]}));

 assert.equal(await syncIndexesReady(),true);
});
