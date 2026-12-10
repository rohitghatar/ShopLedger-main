const test=require('node:test');
const assert=require('node:assert/strict');
const passwords=require('../lib/passwords');
const auth=require('../lib/auth');
const secret='Synthetic test passphrase only';
const hashPromise=passwords.hash(secret);

function request(options={}) {
  const headers={'host':'127.0.0.1:3138','content-type':'application/json',...options.headers};
  return {method:options.method || 'GET',path:options.path || '/api/products',ip:'127.0.0.1',
    secure:!!options.secure,headers,body:options.body || {},
    get:name=>headers[name.toLowerCase()],is:type=>headers['content-type']===type};
}
function response() {
  const result={statusCode:200,headers:{}};
  result.status=code=>{result.statusCode=code;return result;};
  result.json=body=>{result.body=body;return result;};
  result.setHeader=(key,value)=>{result.headers[key.toLowerCase()]=value;};
  result.redirect=url=>{result.statusCode=302;result.url=url;};
  return result;
}
async function login(access,username='admin',password=secret) {
  const res=response();
  await access.login(request({method:'POST',body:{username,password}}),res,error=>{throw error;});
  return {res,cookie:res.headers['set-cookie'] && res.headers['set-cookie'].split(';')[0],token:res.body && res.body.csrfToken};
}
function run(middleware,req) {const res=response();let passed=false;middleware(req,res,()=>{passed=true;});return {res,passed};}

test('password hashes use unique salts and verify without storing plaintext',async()=>{
  const first=await hashPromise,second=await passwords.hash(secret);
  assert.notEqual(first,second);
  assert.equal(first.includes(secret),false);
  assert.equal(await passwords.verify(secret,first),true);
  assert.equal(await passwords.verify('wrong',first),false);
  await assert.rejects(()=>passwords.hash('short'));
});

test('sign-in requires configured credentials and anonymous data requests fail closed',async()=>{
  const access=auth.create({getUsers:()=>[]});
  assert.equal((await login(access)).res.statusCode,503);
  assert.equal(run(access.protect,request()).res.statusCode,401);
  assert.equal(run(access.protect,request({path:'/'})).res.url,'/login');
  const configured=auth.create({getUsers:()=>[{username:'admin',role:'admin',passwordHash:awaitedHash}]});
  const denied=await login(configured,'admin','wrong');
  assert.equal(denied.res.statusCode,401);
  assert.equal(denied.res.headers['set-cookie'],undefined);
});
let awaitedHash;
test.before(async()=>{awaitedHash=await hashPromise;});

test('authenticated sessions require CSRF for writes and logout invalidates cookies',async()=>{
  const access=auth.create({getUsers:()=>[{username:'admin',role:'admin',passwordHash:awaitedHash}]});
  const signed=await login(access);
  assert.equal(signed.res.statusCode,200);
  assert.match(signed.res.headers['set-cookie'],/HttpOnly; SameSite=Strict/);
  assert.equal(signed.res.body.user.role,'admin');
  const read=request({headers:{cookie:signed.cookie}});
  assert.equal(run(access.protect,read).passed,true);
  assert.equal(run(access.protect,request({method:'POST',headers:{cookie:signed.cookie}})).res.statusCode,403);
  const forged=request({method:'POST',headers:{cookie:signed.cookie,'x-csrf-token':signed.token,origin:'https://other.example'}});
  assert.equal(run(access.protect,forged).res.statusCode,403);
  const write=request({method:'POST',path:'/api/auth/logout',headers:{cookie:signed.cookie,'x-csrf-token':signed.token}});
  assert.equal(run(access.protect,write).passed,true);
  access.logout(write,response());
  assert.equal(run(access.protect,request({headers:{cookie:signed.cookie}})).res.statusCode,401);
});

test('cashiers can bill but cannot cancel, settle payments or export',async()=>{
  const access=auth.create({getUsers:()=>[{username:'cashier',role:'cashier',passwordHash:awaitedHash}]});
  const signed=await login(access,'cashier');
  for(const [method,path,allowed] of [['POST','/api/orders',true],['POST','/api/pricing/preview',true],
    ['GET','/api/products',true],['POST','/api/orders/1/cancel',false],
    ['POST','/api/customers/1/settle',false],['GET','/api/admin/export',false]]) {
    const req=request({method,path,headers:{cookie:signed.cookie,'x-csrf-token':signed.token}});
    assert.equal(run(access.protect,req).passed,true);
    const permission=run(access.permissions,req);
    assert.equal(permission.passed,allowed,path);
    if(!allowed)assert.equal(permission.res.statusCode,403);
  }
});

test('sessions expire and disabled accounts or changed roles revoke existing sessions',async()=>{
  let clock=1000;
  const users=[{username:'admin',role:'admin',passwordHash:awaitedHash}];
  const access=auth.create({getUsers:()=>users,now:()=>clock,idle:100,lifetime:1000});
  const first=await login(access);
  clock+=101;
  assert.equal(run(access.protect,request({headers:{cookie:first.cookie}})).res.statusCode,401);
  const second=await login(access);
  users[0].role='cashier';
  assert.equal(run(access.protect,request({headers:{cookie:second.cookie}})).res.statusCode,401);
  const third=await login(access);
  users[0].enabled=false;
  assert.equal(run(access.protect,request({headers:{cookie:third.cookie}})).res.statusCode,401);
});

test('sign-in rate limits failed attempts and rejects cross-origin login',async()=>{
  const access=auth.create({getUsers:()=>[{username:'admin',role:'admin',passwordHash:awaitedHash}]});
  for(let i=0;i<5;i++)assert.equal((await login(access,'unknown','wrong')).res.statusCode,401);
  assert.equal((await login(access)).res.statusCode,429);
  const res=response();
  await access.login(request({method:'POST',headers:{origin:'https://other.example'},body:{username:'admin',password:secret}}),res,()=>{});
  assert.equal(res.statusCode,403);
});
