const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const hosting=require('../lib/hosting');
const paths=require('../lib/paths');
const passwords=require('../lib/passwords');
const secret='Synthetic hosted password only';
function environment(){return {RENDER:'true',RENDER_EXTERNAL_URL:'https://synthetic-demo.onrender.com',
  SHOPLEDGER_TRUST_PROXY:'render',SHOPLEDGER_HOSTED_DEMO:'1',SHOPLEDGER_DATA_DIR:path.resolve('synthetic-memory-demo'),
  SHOPLEDGER_ADMIN_PASSWORD:secret};}
function fixture(){
  const env=environment(),seedFile=path.resolve('synthetic-source','db.json');
  const seed={products:[],orders:[],customers:[],settlements:[],auditLog:[],nextOrderId:1,nextSettlementId:1};
  const files=new Map([[seedFile,JSON.stringify(seed)]]),handles=new Map();let serial=0;
  const failure=code=>Object.assign(new Error(code),{code});
  const io={readFileSync:file=>{if(!files.has(file))throw failure('ENOENT');return files.get(file);},mkdirSync:()=>{},
    openSync:(file,flag)=>{if(flag==='wx'&&files.has(file))throw failure('EEXIST');files.set(file,'');const fd=++serial;handles.set(fd,file);return fd;},
    writeFileSync:(fd,bytes)=>files.set(handles.get(fd),String(bytes)),fsyncSync:()=>{},closeSync:fd=>handles.delete(fd),
    linkSync:(from,to)=>{if(files.has(to))throw failure('EEXIST');files.set(to,files.get(from));},
    unlinkSync:file=>{if(!files.delete(file))throw failure('ENOENT');}};
  return {env,seedFile,seed,files,io,location:paths.resolve(env),prepare:()=>hosting.prepareDemo({env,fs:io,seedFile})};
}
test('hosted configuration resolves the Render HTTPS origin and trusts only the immediate hop',()=>{
  const result=hosting.webOptions(environment());assert.equal(result.publicOrigin,'https://synthetic-demo.onrender.com');
  assert.equal(result.trustProxy,1);assert.equal(result.demo,true);
  assert.equal(hosting.webOptions({}).trustProxy,false);assert.equal(hosting.webOptions({SHOPLEDGER_TRUST_PROXY:'1'}).trustProxy,'loopback');
  const explicit={...environment(),SHOPLEDGER_PUBLIC_ORIGIN:'https://demo.example.test/'};
  assert.equal(hosting.webOptions(explicit).publicOrigin,'https://demo.example.test');
  for(const origin of ['http://demo.example.test','https://user:secret@demo.example.test','https://demo.example.test/path','https://demo.example.test?key=1','bad']) {
    assert.throws(()=>hosting.webOptions({...environment(),SHOPLEDGER_PUBLIC_ORIGIN:origin}));
  }
  assert.throws(()=>hosting.webOptions({...environment(),RENDER:'false'}));
  assert.throws(()=>hosting.webOptions({SHOPLEDGER_TRUST_PROXY:'true'}));
});
test('external data paths apply consistently to database and accounts while local defaults remain unchanged',()=>{
  const env=environment(),resolved=paths.resolve(env);
  assert.equal(resolved.database,path.join(env.SHOPLEDGER_DATA_DIR,'db.json'));
  assert.equal(resolved.users,path.join(env.SHOPLEDGER_DATA_DIR,'users.json'));
  assert.equal(paths.resolve({}).database,path.resolve(__dirname,'../data/db.json'));
  assert.throws(()=>paths.resolve({SHOPLEDGER_DATA_DIR:'relative'}));
});
test('hosted first boot initializes isolated demo data and a salted administrator without storing the password',async()=>{
  const f=fixture(),source=f.files.get(f.seedFile);await f.prepare();
  assert.equal(f.files.get(f.seedFile),source);assert.deepEqual(JSON.parse(f.files.get(f.location.database)),f.seed);
  const users=JSON.parse(f.files.get(f.location.users));assert.equal(users.users[0].username,'demo-admin');
  assert.equal(users.users[0].role,'admin');assert.equal(await passwords.verify(secret,users.users[0].passwordHash),true);
  assert.equal(f.files.get(f.location.users).includes(secret),false);
  assert.equal([...f.files.keys()].some(file=>file.includes('.tmp-')),false);
});
test('repeated startup preserves demo activity and account hashes instead of reseeding or rotating credentials',async()=>{
  const f=fixture();await f.prepare();const users=f.files.get(f.location.users);
  const db=JSON.parse(f.files.get(f.location.database));db.auditLog.push({action:'DEMO_ACTIVITY'});
  const saved=JSON.stringify(db);f.files.set(f.location.database,saved);delete f.env.SHOPLEDGER_ADMIN_PASSWORD;
  await f.prepare();assert.equal(f.files.get(f.location.database),saved);assert.equal(f.files.get(f.location.users),users);
});
test('missing credentials and unsafe paths fail before creating files',async()=>{
  for(const change of [env=>delete env.SHOPLEDGER_ADMIN_PASSWORD,env=>env.SHOPLEDGER_ADMIN_PASSWORD='short',
    env=>env.SHOPLEDGER_HOSTED_DEMO='0',env=>env.SHOPLEDGER_ADMIN_USERNAME='../admin',
    env=>env.SHOPLEDGER_USERS_FILE=path.resolve('outside','users.json')]) {
    const f=fixture();change(f.env);await assert.rejects(f.prepare);assert.equal(f.files.size,1);
  }
  const f=fixture();f.env.SHOPLEDGER_DATA_DIR=path.dirname(f.seedFile);await assert.rejects(f.prepare);assert.equal(f.files.size,1);
});
test('malformed existing data or account files are preserved and stop startup',async()=>{
  for(const target of ['database','users'])for(const contents of ['null','{broken','{}']) {
    const f=fixture();f.files.set(f.location[target],contents);await assert.rejects(f.prepare);
    assert.equal(f.files.get(f.location[target]),contents);assert.equal(f.files.size,2);
  }
});
test('interrupted bootstrap leaves no half-written destination or temporary file',async()=>{
  const f=fixture();f.io.fsyncSync=()=>{throw new Error('Synthetic flush failure');};
  await assert.rejects(f.prepare,/flush failure/);assert.equal(f.files.has(f.location.database),false);
  assert.equal([...f.files.keys()].some(file=>file.includes('.tmp-')),false);
});
