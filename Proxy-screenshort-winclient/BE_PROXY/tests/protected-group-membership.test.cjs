const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { GroupController } = require('../src/controllers/group.controller');
const { UserController } = require('../src/controllers/user.controller');
const { GroupRepository } = require('../src/repositories/group.repository');
const { GroupService } = require('../src/services/group.service');
const { UserRepository } = require('../src/repositories/user.repository');
const { UserService } = require('../src/services/user.service');
const G='000000000000000000000001',U='000000000000000000000002',W='000000000000000000000003';
const reply=()=>({code:200,success(data){this.data=data;},error(message,code){this.message=message;this.code=code;}});
const auth=role=>({role,websites:[W],fullAccess:['dev','it-hardware'].includes(role)});
afterEach(()=>mock.restoreAll());

test('protected group membership is enforced for assignment and group replacement',async()=>{
 let group={_id:G,name:'Manager',websites:[W]},target={_id:U,role:'user',websites:[W],group_id:null};
 mock.method(GroupRepository.prototype,'findById',async()=>group);
 mock.method(UserRepository.prototype,'findByIds',async()=>[target]);
 mock.method(GroupService.prototype,'updateGroup',async()=>group);
 let writes=0;
 mock.method(UserService.prototype,'assignUsersToGroup',async()=>{writes++;return {matchedCount:1,modifiedCount:1};});
 mock.method(UserService.prototype,'replaceUsersInGroup',async()=>{writes++;});
 for(const name of ['Manager','OA','ZY','CW','ZY-Group'])for(const role of ['dev','oa','manager','leader','it-hardware']){
  group={...group,name};const allowed=name==='Manager'?['dev','oa','manager','it-hardware'].includes(role):name==='OA'?['dev','oa'].includes(role):['dev','oa','it-hardware'].includes(role);
  for(const method of ['assignUsers','update']){
   const before=writes,r=reply();await new GroupController()[method]({authUser:auth(role),params:{id:G},body:method==='update'?{userIds:[U]}:{groupId:G,userIds:[U]}},r);
   assert.equal(r.code,allowed?200:403,`${name}/${role}/${method}`);assert.equal(writes-before,allowed?1:0);
  }
 }
});

test('user create, bulk import and editing cannot bypass protected groups',async()=>{
 const group={_id:G,name:'OA',websites:[W]},user={_id:U,username:'member',name:'member',role:'user',websites:[W],group_id:null};
 mock.method(GroupRepository.prototype,'findById',async()=>group);
 mock.method(UserRepository.prototype,'findAccountByUsername',async()=>null);
 mock.method(UserRepository.prototype,'findManagedById',async()=>user);
 mock.method(UserService.prototype,'createUser',async()=>assert.fail('unauthorized create'));
 mock.method(UserService.prototype,'updateUser',async()=>assert.fail('unauthorized move'));
 for(const name of ['OA','ZY','CW','ZY-Group'])for(const role of ['manager','leader','it-hardware']){
  if(role==='it-hardware'&&name!=='OA')continue;
  group.name=name;
  const body={username:'new',name:'New',password:'secret',role:'user',websiteIds:[W],group_id:G};
  const create=reply();await new UserController().create({authUser:auth(role),body},create);assert.equal(create.code,403);
  const bulk=reply();await new UserController().bulkCreate({authUser:auth(role),body:{users:[body]}},bulk);assert.equal(bulk.data.created.length,0);assert.equal(bulk.data.errors.length,1);
  const edit=reply();await new UserController().update({authUser:auth(role),params:{id:U},body:{group_id:G}},edit);assert.equal(edit.code,403);
 }
});

test('retaining an existing member does not count as adding one',async()=>{
 const group={_id:G,name:'Manager',websites:[W]},user={_id:U,username:'member',name:'member',role:'user',websites:[W],group_id:G};
 mock.method(GroupRepository.prototype,'findById',async()=>group);
 mock.method(UserRepository.prototype,'findManagedById',async()=>user);
 mock.method(UserService.prototype,'updateUser',async(_id,data)=>({...user,...data}));
 const r=reply();await new UserController().update({authUser:auth('it-hardware'),params:{id:U},body:{name:'Updated',group_id:G}},r);assert.equal(r.code,200,r.message);
});

test('renames and casing cannot bypass group restrictions; frontend matches backend',()=>{
 const be=require('../src/utils/groupMembership');
 const fe={},ts=require('typescript'),fs=require('node:fs'),path=require('node:path');
 new Function('exports',ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../../Admin_PROXY_FE/src/utils/groupMembership.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(fe);
 for(const group of [{name:' manager '},{name:'oA'},{name:' zY '},{name:'cW'},{_id:'6b041742f315ae92cad2a247',name:'Renamed'},{name:'ZY-Group'},{_id:'69ae8bb112fa863547111f38',name:'Renamed'},{_id:'69b7a53812fa86354712a286',name:'Renamed'},{_id:'6ac6e45007d5233bbab86b16',name:'Renamed'}]){
  for(const role of ['dev','oa','manager','leader','it-hardware'])assert.equal(fe.canAddGroupMember(role,group),be.canAddGroupMember(role,group));
  assert.equal(be.canAddGroupMember('it-hardware',group),be.protectedGroupKind(group)!=='oa');
  assert.equal(be.canAddGroupMember('dev',group),true);
 }
});

test('a rename to a restricted name cannot accompany unauthorized additions',async()=>{
 mock.method(GroupRepository.prototype,'findById',async()=>({_id:G,name:'Normal',websites:[W]}));
 mock.method(UserRepository.prototype,'findByIds',async()=>[{_id:U,group_id:null,role:'user',websites:[W]}]);
 mock.method(GroupService.prototype,'updateGroup',async()=>assert.fail('must reject before any write'));
 const r=reply();await new GroupController().update({authUser:auth('leader'),params:{id:G},body:{name:'Manager',userIds:[U]}},r);assert.equal(r.code,403);
});

test('OA routes allow protected-group membership but reject metadata and ordinary groups',async()=>{
 const Fastify=require('fastify'),jwt=require('jsonwebtoken');
 const {AdminAccountModel}=require('../src/models/adminAccount.model');
 process.env.JWT_SECRET='protected-membership-test';process.env.SEPARATE_ADMIN_ACCOUNTS='true';
 let group={_id:G,name:'OA',websites:[W]};
 mock.method(AdminAccountModel,'findOne',()=>({exec:async()=>({_id:U,username:'oa',role:'oa',websites:[W]})}));
 mock.method(GroupRepository.prototype,'findById',async()=>group);
 mock.method(UserRepository.prototype,'findByIds',async()=>[{_id:U,role:'user',websites:[W],group_id:null}]);
 mock.method(GroupService.prototype,'updateGroup',async()=>group);
 mock.method(UserService.prototype,'replaceUsersInGroup',async()=>{});
 mock.method(UserService.prototype,'assignUsersToGroup',async()=>({matchedCount:1,modifiedCount:1}));
 const app=Fastify();app.decorateReply('error',function(message,code){return this.code(code).send({message});});app.decorateReply('success',function(data){return this.send({data});});
 app.register(require('../src/routes/group.route').default,{prefix:'/groups'});
 const headers={authorization:'Bearer '+jwt.sign({sub:U,role:'oa'},process.env.JWT_SECRET)};
 try{
  for(const name of ['Manager','OA','ZY','CW','ZY-Group']){group={...group,name};
   assert.equal((await app.inject({method:'PUT',url:'/groups/'+G,headers,payload:{userIds:[U]}})).statusCode,200);
   assert.equal((await app.inject({method:'POST',url:'/groups/assign-users',headers,payload:{groupId:G,userIds:[U]}})).statusCode,200);
  }
  assert.equal((await app.inject({method:'PUT',url:'/groups/'+G,headers,payload:{name:'Changed'}})).statusCode,403);
  group={...group,name:'Normal'};
  assert.equal((await app.inject({method:'PUT',url:'/groups/'+G,headers,payload:{userIds:[U]}})).statusCode,403);
 }finally{await app.close();}
});


test('hardware can remove members from Manager, ZY and CW within its role scope',async()=>{
 let group={_id:G,name:'Manager',websites:[W]};
 mock.method(GroupRepository.prototype,'findById',async()=>group);
 mock.method(UserRepository.prototype,'findByIds',async()=>[]);
 mock.method(GroupService.prototype,'updateGroup',async()=>group);
 let removed=0;
 mock.method(UserService.prototype,'removeGroupUsers',async(_group,scope)=>{assert.deepEqual(scope,{role:{$in:['user','it-hardware']}});removed++;});
 for(const name of ['Manager','ZY-Group','CW']){group={...group,name};const r=reply();await new GroupController().update({authUser:auth('it-hardware'),params:{id:G},body:{userIds:[]}},r);assert.equal(r.code,200);}
 assert.equal(removed,3);
});
