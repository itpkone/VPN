const { test, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { UserModel: User } = require('../src/models/user.model');
const { UserScreen } = require('../src/models/userScreen.model');
const A = '000000000000000000000001';
const B = '000000000000000000000002';
const ID = '000000000000000000000003';
const PRINCIPAL = '000000000000000000000004';
process.env.JWT_SECRET = 'private-screens-test-secret';
const query = data => ({ populate() { return this; }, select() { return this; }, sort() { return this; },
  skip() { return this; }, limit() { return this; }, lean: async () => data, exec: async () => data,
  then(resolve, reject) { return Promise.resolve(data).then(resolve, reject); } });
const record = overrides => ({ _id: ID, username: 'member', createdAt: new Date('2026-11-15T00:00:00Z'),
  files: [{ file: 'https://public.example/screens/member/original.png', thumbnail: 'https://public.example/screens/member/thumb.png' }],
  keys: ['screens/member/original.png', 'screens/member/thumb.png'], ...overrides });
function fixture({ role = 'manager', websites = [A], owner = { role: 'user', websites: [A] }, screen = record(), limiter = false } = {}) {
  const app = require('fastify')();
  app.decorateReply('error', function(message, code) { return this.code(code).send({ message }); });
  if (limiter) app.register(require('@fastify/rate-limit'), { max: 3, timeWindow: '1 minute' });
  app.register(require('../src/routes/userScreen.route').default, { prefix: '/user' });
  mock.method(User, 'findById', () => query({ _id: PRINCIPAL, role, websites, status: true }));
  mock.method(User, 'findOne', filter => query(filter._id ? { _id: PRINCIPAL, role, websites, status: true } : owner));
  mock.method(UserScreen, 'findById', () => query(screen));
  const headers = { authorization: `Bearer ${jwt.sign({ sub: PRINCIPAL, username: 'viewer', role }, process.env.JWT_SECRET)}` };
  return { app, headers };
}
afterEach(() => mock.restoreAll());


for (const role of ['trainer','leader','manager','oa','dev']) {
 test(role+' receives public R2 URLs after metadata authorization', async()=>{
  const {app,headers}=fixture({role});
  mock.method(UserScreen,'find',()=>query([record()]));
  mock.method(UserScreen,'countDocuments',async()=>1);
  try {
   const r=await app.inject({url:'/user/getscreenbyname/member',headers});
   assert.equal(r.statusCode,200);
   assert.deepEqual(r.json().data[0].files,record().files);
   assert.equal(r.json().data[0].keys,undefined);
   assert.equal((await app.inject({url:'/user/screens/'+ID+'/files/0',headers})).statusCode,404);
  } finally {await app.close()}
 });
}
for(const [label,opts,status] of [['foreign site',{owner:{role:'user',websites:[B]}},403],['higher role',{role:'trainer',owner:{role:'oa',websites:[A]}},403],['unassigned',{websites:[]},403],['user',{role:'user'},403]]) {
 test(label+' cannot obtain screenshot metadata',async()=>{
  const {app,headers}=fixture(opts);
  mock.method(UserScreen,'find',()=>assert.fail('unauthorized screenshot query'));
  try {assert.equal((await app.inject({url:'/user/getscreenbyname/member',headers})).statusCode,status)}finally{await app.close()}
 });
}
test('metadata remains authenticated and isolated from global IP quota',async()=>{
 const {app,headers}=fixture({limiter:true});
 app.register(async scope=>{scope.get('/probe',async()=>({ok:true}))});
 mock.method(UserScreen,'find',()=>query([record()]));mock.method(UserScreen,'countDocuments',async()=>1);
 try {
  assert.equal((await app.inject('/user/getscreenbyname/member')).statusCode,401);
  for(let i=0;i<4;i++) assert.equal((await app.inject('/probe')).statusCode,i<3?200:429);
  assert.equal((await app.inject({url:'/user/getscreenbyname/member',headers})).statusCode,200);
 }finally{await app.close()}
});
