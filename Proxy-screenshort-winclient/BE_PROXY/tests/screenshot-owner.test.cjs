const {test,afterEach,mock}=require('node:test');
const assert=require('node:assert/strict');
const {UserRepository}=require('../src/repositories/user.repository');
const {UserScreen}=require('../src/models/userScreen.model');
const upload=require('../src/utils/screenshotStorage');
const {uploadScreens}=require('../src/controllers/userScreen.controller');
afterEach(()=>mock.restoreAll());
test('new captures store the resolved immutable owner without changing the upload response',async()=>{
 const ownerId='000000000000000000000001';
 mock.method(UserRepository.prototype,'findByUsernameWithGroupServer',async()=>({_id:ownerId,status:true,group_id:null,start_time:null,end_time:null}));
 mock.method(upload,'uploadScreenshot',async()=>({file:'https://media.example/screens/a.png',key:'screens/a.png'}));
 let saved;
 mock.method(UserScreen.prototype,'save',async function(){saved=this;return this;});
 let body;
 const reply={send(value){body=value;return this;},status(){return this;}};
 await uploadScreens({params:{username:'Alice'},isMultipart:()=>true,files:async function*(){yield {mimetype:'image/png'};},log:{warn(){},error(){}}},reply);
 assert.equal(String(saved.userId),ownerId);
 assert.deepEqual(Object.keys(body).sort(),['files','message','screen']);
});
