const {test,afterEach,mock}=require('node:test');
const assert=require('node:assert/strict');
const {UserRepository}=require('../src/repositories/user.repository');
const {UserScreen}=require('../src/models/userScreen.model');
const upload=require('../src/utils/screenshotStorage');
const {uploadScreens}=require('../src/controllers/userScreen.controller');
const reply=()=>({code:200,status(code){this.code=code;return this;},send(body){this.body=body;return this;}});
const log={warn(){},error(){}};
afterEach(()=>mock.restoreAll());

test('excluded groups return success before parsing files or writing to OSS/DB',async()=>{
 let group,status;
 mock.method(UserRepository.prototype,'findByUsernameWithGroupServer',async()=>({_id:'000000000000000000000001',status,group_id:group}));
 mock.method(upload,'uploadScreenshot',async()=>assert.fail('must not upload excluded captures'));
 mock.method(UserScreen.prototype,'save',async()=>assert.fail('must not save excluded captures'));
 for(const g of [{name:'Manager'},{name:'ZY'},{name:'ZY-Group'},{name:' cW '},{_id:'69b7a53812fa86354712a286',name:'Renamed'},{_id:'69ae8bb112fa863547111f38',name:'Renamed'},{_id:'6b041742f315ae92cad2a247',name:'Renamed'}])for(const enabled of [true,false]){
  group=g;status=enabled;const r=reply();
  await uploadScreens({params:{username:'member'},isMultipart(){assert.fail('must return before parsing');},files(){assert.fail('must not consume images');},log},r);
  assert.equal(r.code,200);assert.equal(r.body.skipped,true);assert.deepEqual(r.body.files,[]);
 }
});

test('failed group lookup cannot fall through to saving screenshots',async()=>{
 mock.method(UserRepository.prototype,'findByUsernameWithGroupServer',async()=>{throw Error('database unavailable');});
 let parsed=0,uploads=0,saves=0;
 mock.method(upload,'uploadScreenshot',async()=>{uploads++;return {file:'https://media.example/screen.png',key:'screen.png'};});
 mock.method(UserScreen.prototype,'save',async function(){saves++;return this;});
 const r=reply();await uploadScreens({params:{username:'member'},isMultipart(){parsed++;return true;},files:async function*(){yield {mimetype:'image/png'};},log},r);assert.equal(r.code,500);assert.deepEqual([parsed,uploads,saves],[0,0,0]);
});

test('ordinary and OA group screenshots still save with immutable owner',async()=>{
 let group;const id='000000000000000000000001';
 mock.method(UserRepository.prototype,'findByUsernameWithGroupServer',async()=>({_id:id,status:true,start_time:null,end_time:null,group_id:group}));
 let uploads=0,saves=0;
 mock.method(upload,'uploadScreenshot',async()=>{uploads++;return {file:'https://media.example/screen.png',key:'screen.png'};});
 mock.method(UserScreen.prototype,'save',async function(){assert.equal(String(this.userId),id);saves++;return this;});
 for(const name of ['Normal','OA','Manager team']){group={name,start_time:null,end_time:null};const r=reply();await uploadScreens({params:{username:'member'},isMultipart:()=>true,files:async function*(){yield {mimetype:'image/png'};},log},r);assert.equal(r.code,200);assert.equal(r.body.skipped,undefined);assert.equal(r.body.files.length,1);}
 assert.equal(uploads,3);assert.equal(saves,3);
});

test('multipart HTTP upload to an excluded member returns without storing the body',async()=>{
 const Fastify=require('fastify');const app=Fastify();
 mock.method(UserRepository.prototype,'findByUsernameWithGroupServer',async()=>({_id:'000000000000000000000001',status:true,group_id:{name:'ZY-Group'}}));
 mock.method(upload,'uploadScreenshot',async()=>assert.fail('OSS write'));
 mock.method(UserScreen.prototype,'save',async()=>assert.fail('database write'));
 app.register(require('@fastify/multipart'));app.register(require('../src/routes/userScreen.route').default,{prefix:'/user'});
 try{const r=await app.inject({method:'POST',url:'/user/upload/member',headers:{'content-type':'multipart/form-data; boundary=test-boundary'},payload:'--test-boundary\r\nContent-Disposition: form-data; name="file"; filename="capture.png"\r\nContent-Type: image/png\r\n\r\nnot-a-real-image\r\n--test-boundary--\r\n'});assert.equal(r.statusCode,200);assert.equal(r.json().skipped,true);}finally{await app.close();}
});
