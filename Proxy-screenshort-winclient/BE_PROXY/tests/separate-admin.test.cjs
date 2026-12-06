const {test,afterEach,mock}=require('node:test');
const assert=require('node:assert/strict');
const jwt=require('jsonwebtoken');
const {UserModel}=require('../src/models/user.model');
const {UserRepository}=require('../src/repositories/user.repository');
const {AuthService}=require('../src/services/auth.service');
const {UserService}=require('../src/services/user.service');
const {authMiddleware}=require('../src/middlewares/auth');
const q=value=>({exec:async()=>value,populate(){return this},select(){return this}});
const uid='000000000000000000000001',aid='000000000000000000000002';
afterEach(()=>{mock.restoreAll();delete process.env.SEPARATE_ADMIN_ACCOUNTS});

test('separated admin login never queries the VPN User collection',async()=>{
 process.env.SEPARATE_ADMIN_ACCOUNTS='true';
 mock.method(UserModel,'findOne',()=>assert.fail('Admin login queried VPN User'));
 const {AdminAccountModel}=require('../src/models/adminAccount.model');
 let filter;mock.method(AdminAccountModel,'findOne',f=>{filter=f;return q(null)});
 assert.equal(await new UserRepository().findBackendByUsername('CAMP88'),null);
 assert.equal(filter.username,'CAMP88');assert.equal(filter.accountVersion,2);
});

test('legacy admin token resolves AdminAccount while same-name user token resolves User',async()=>{
 process.env.SEPARATE_ADMIN_ACCOUNTS='true';process.env.JWT_SECRET='split-test';
 const {AdminAccountModel}=require('../src/models/adminAccount.model');
 mock.method(AdminAccountModel,'findOne',f=>{assert.equal(f.accountVersion,2);return q({_id:aid,username:'CAMP88',role:'trainer',websites:[]})});
 mock.method(UserModel,'findOne',f=>{assert.equal(f._id,uid);return q({_id:uid,username:'CAMP88',role:'trainer',websites:[]})});
 for(const role of ['trainer','user']){
  const req={headers:{authorization:'Bearer '+jwt.sign({sub:uid,username:'CAMP88',role},process.env.JWT_SECRET)}};
  await authMiddleware(req,{error:msg=>assert.fail(msg)});
  assert.equal(req.authUser.role,role);assert.equal(req.authUser.id,role==='user'?uid:aid);
 }
});

test('deleting an admin never deletes the same-name VPN account',async()=>{
 process.env.SEPARATE_ADMIN_ACCOUNTS='true';
 const {AdminAccountModel}=require('../src/models/adminAccount.model');
 mock.method(UserModel,'findById',()=>q(null));
 mock.method(AdminAccountModel,'findOne',()=>q(new AdminAccountModel({_id:aid,role:'trainer',username:'CAMP88',name:'CAMP',password:'hash'})));
 mock.method(UserModel,'findByIdAndDelete',()=>assert.fail('VPN delete'));
 let filter;mock.method(AdminAccountModel,'deleteOne',f=>{filter=f;return q({deletedCount:1})});
 await new UserService(new UserRepository()).deleteUser(aid);assert.equal(filter._id,aid);assert.equal(filter.accountVersion,2);
});

test('VPN login uses User and never inherits its old backend role during cutover',async()=>{
 process.env.SEPARATE_ADMIN_ACCOUNTS='true';process.env.JWT_SECRET='split-test';
 mock.method(UserRepository.prototype,'findAnyByUsername',async()=>({_id:uid,username:'CAMP88',role:'trainer',websites:[]}));
 const result=await new AuthService().vpnLogin({username:'CAMP88'},'');
 assert.equal(jwt.verify(result.token,process.env.JWT_SECRET).role,'user');assert.equal(result.user.role,'user');
});

test('creating same-name admin writes only AdminAccount and hashes its own password',async()=>{
 process.env.SEPARATE_ADMIN_ACCOUNTS='true';
 const {AdminAccountModel}=require('../src/models/adminAccount.model');
 const {verifyPassword}=require('../src/utils/password');
 mock.method(UserModel.prototype,'save',()=>assert.fail('VPN account changed'));
 mock.method(AdminAccountModel.prototype,'save',async function(){await this.validate();return this});
 const a=await new UserService(new UserRepository()).createUser({username:'CAMP88',name:'CAMP',role:'trainer',password:'admin-only'});
 assert.equal(a.accountVersion,2);assert.equal(await verifyPassword(a.password,'admin-only'),true);
 assert.equal(a.oaEmployeeId,undefined);
});

test('a removed admin never falls back to a same-name VPN identity',async()=>{
 process.env.SEPARATE_ADMIN_ACCOUNTS='true';process.env.JWT_SECRET='split-test';
 const {AdminAccountModel}=require('../src/models/adminAccount.model');
 mock.method(AdminAccountModel,'findOne',()=>q(null));
 mock.method(UserModel,'findById',()=>assert.fail('Restored removed admin from VPN User'));
 let status;await authMiddleware({headers:{authorization:'Bearer '+jwt.sign({sub:uid,role:'trainer'},process.env.JWT_SECRET)}},{error:(_m,s)=>status=s});
 assert.equal(status,401);
});
