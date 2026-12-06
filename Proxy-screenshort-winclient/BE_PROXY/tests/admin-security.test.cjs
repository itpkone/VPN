const {test,afterEach,mock}=require('node:test');
const assert=require('node:assert/strict'),jwt=require('jsonwebtoken');
process.env.JWT_SECRET='admin-security-test';
const {UserModel}=require('../src/models/user.model');
const {UserRepository}=require('../src/repositories/user.repository');
const {UserService}=require('../src/services/user.service');
const {GroupRepository}=require('../src/repositories/group.repository');
const {GroupService}=require('../src/services/group.service');
const {UserController}=require('../src/controllers/user.controller');
const {GroupController}=require('../src/controllers/group.controller');
const {AuthService}=require('../src/services/auth.service');
const {WebsiteRepository}=require('../src/repositories/website.repository');
const {hashPassword}=require('../src/utils/password');
const {authMiddleware}=require('../src/middlewares/auth');
const A='000000000000000000000001',B='000000000000000000000002',P='000000000000000000000003',T='000000000000000000000004',G='000000000000000000000005';
const query=v=>({exec:async()=>v,select(){return this},populate(){return this}});
const auth={id:P,role:'manager',websites:[A],fullAccess:false};
function reply(){return {code:200,data:null,success(data){this.data=data},error(message,code){this.code=code;this.message=message}}}
afterEach(()=>mock.restoreAll());
test('off-duty admin can log in with the correct password',async()=>{
 mock.method(UserRepository.prototype,'findBackendByUsername',async()=>({_id:P,username:'audit',password:await hashPassword('correct'),status:false,role:'manager',websites:[A]}));
 mock.method(WebsiteRepository.prototype,'findAll',async()=>[]);
 const result=await new AuthService().adminLogin({username:'audit',password:'correct'},'');
 assert.equal(jwt.verify(result.token,process.env.JWT_SECRET).sub,P);
 assert.equal(result.user.status,false);
});
test('off-duty admin retains authenticated bearer access',async()=>{
 mock.method(UserModel,'findById',()=>query({role:'manager',status:false,websites:[A]}));
 const r=reply(),req={headers:{authorization:'Bearer '+jwt.sign({sub:P,role:'manager'},process.env.JWT_SECRET)}};
 await authMiddleware(req,r);assert.equal(r.code,200);assert.equal(req.authUser.role,'manager');
});
test('off-duty admin still needs the correct password',async()=>{
 mock.method(UserRepository.prototype,'findBackendByUsername',async()=>({_id:P,password:await hashPassword('correct'),status:false,role:'manager'}));
 await assert.rejects(new AuthService().adminLogin({username:'audit',password:'wrong'},''),/Invalid username or password/);
});
test('missing accounts and invalid tokens remain rejected',async()=>{
 mock.method(UserRepository.prototype,'findBackendByUsername',async()=>null);
 await assert.rejects(new AuthService().adminLogin({username:'missing',password:'correct'},''),/Invalid username or password/);
 mock.method(UserModel,'findById',()=>query(null));
 for(const token of ['invalid',jwt.sign({sub:P,role:'manager'},process.env.JWT_SECRET)]){
  const r=reply(),req={headers:{authorization:'Bearer '+token}};
  await authMiddleware(req,r);assert.equal(r.code,401);assert.equal(req.authUser,undefined);
 }
});
test('admin password writes hash instead of plaintext and API never returns password',async()=>{
 const doc=new UserModel({_id:T,username:'target',name:'Target',password:'old',role:'user',websites:[A],status:true});
 mock.method(UserRepository.prototype,'findById',async()=>doc);
 mock.method(UserModel.prototype,'save',async function(){await this.validate();return this});
 const r=reply();await new UserController().update({authUser:auth,params:{id:T},body:{password:'new-password'}},r);
 assert.equal(r.code,200);assert.notEqual(doc.password,'new-password');assert.equal(r.data.password,undefined);
});
test('scoped admin cannot reset a shared account password or delete shared account',async()=>{
 mock.method(UserRepository.prototype,'findById',async()=>({_id:T,username:'target',role:'manager',websites:[A,B]}));
 mock.method(UserService.prototype,'updateUser',async()=>({_id:T}));mock.method(UserService.prototype,'deleteUser',async()=>{});
 for(const op of ['update','delete']){const r=reply();await new UserController()[op]({authUser:auth,params:{id:T},body:{password:'new-password'}},r);assert.equal(r.code,403)}
});
test('account group changes cannot cross website scope',async()=>{
 mock.method(UserRepository.prototype,'findById',async()=>({_id:T,username:'target',role:'user',websites:[A]}));
 mock.method(GroupRepository.prototype,'findById',async()=>({_id:G,websites:[B]}));
 mock.method(UserService.prototype,'updateUser',async()=>({_id:T}));
 const r=reply();await new UserController().update({authUser:auth,params:{id:T},body:{group_id:G}},r);assert.equal(r.code,403);
});
test('name-only group update leaves membership untouched',async()=>{
 mock.method(GroupRepository.prototype,'findById',async()=>({_id:G,websites:[A]}));mock.method(GroupRepository.prototype,'findByName',async()=>null);
 mock.method(GroupService.prototype,'updateGroup',async()=>({_id:G,websites:[A]}));
 let removed=false;mock.method(UserService.prototype,'removeGroupUsers',async()=>{removed=true});
 const r=reply();await new GroupController().update({authUser:auth,params:{id:G},body:{name:'Renamed'}},r);
 assert.equal(r.code,200);assert.equal(removed,false);
});
test('shared group keeps foreign websites while changing display name',async()=>{
 mock.method(GroupRepository.prototype,'findById',async()=>({_id:G,websites:[A,B]}));mock.method(GroupRepository.prototype,'findByName',async()=>null);
 mock.method(GroupService.prototype,'updateGroup',async()=>({_id:G,websites:[A,B]}));mock.method(UserService.prototype,'removeGroupUsers',async()=>{});
 const r=reply();await new GroupController().update({authUser:auth,params:{id:G},body:{name:'Renamed',websiteIds:[A,B]}},r);assert.equal(r.code,200);
});
test('shared group cannot lose a website owned by another admin',async()=>{
 mock.method(GroupRepository.prototype,'findById',async()=>({_id:G,websites:[A,B]}));
 mock.method(GroupService.prototype,'updateGroup',async()=>({_id:G}));mock.method(UserService.prototype,'removeGroupUsers',async()=>{});
 const r=reply();await new GroupController().update({authUser:auth,params:{id:G},body:{websiteIds:[A]}},r);assert.equal(r.code,403);
});
test('group assignment rejects higher roles',async()=>{
 mock.method(GroupRepository.prototype,'findById',async()=>({_id:G,websites:[A]}));mock.method(UserRepository.prototype,'findByIds',async()=>[{_id:T,role:'oa',websites:[A]}]);
 mock.method(UserModel,'updateMany',()=>query({matchedCount:1,modifiedCount:1}));
 const r=reply();await new GroupController().assignUsers({authUser:auth,body:{userIds:[T],groupId:G}},r);assert.equal(r.code,403);
});
test('unassign group clears group and hours without throwing',async()=>{
 const service=new UserService(new UserRepository());let saved;
 mock.method(UserModel,'updateMany',(filter,update)=>{saved=update;return query({matchedCount:1,modifiedCount:1})});
 await service.assignUsersToGroup([T],null);assert.deepEqual(saved.$set,{group_id:null,start_time:null,end_time:null});
});

test('password hashes verify correct passwords and reject wrong ones',async()=>{
 const {hashPassword,verifyPassword}=require('../src/utils/password');
 const hash=await hashPassword('correct-password');
 assert.equal(await verifyPassword(hash,'correct-password'),true);
 assert.equal(await verifyPassword(hash,'wrong-password'),false);
 assert.equal(await verifyPassword('legacy','legacy'),true);
 assert.equal(await verifyPassword('scrypt$v1$broken','broken'),false);
});
