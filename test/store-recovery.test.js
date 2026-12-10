const test = require('node:test');
const assert = require('node:assert/strict');
const {createStore} = require('../lib/store');

function order(id) {
  return {id,date:'2026-12-10',items:[],subtotal:0,discount:0,tax:0,total:0};
}

// A memory filesystem: no test opens the shop database or creates real files.
function fixture() {
  const file = 'memory.json';
  const initial = JSON.stringify({products:[],orders:[],customers:[],settlements:[],auditLog:[],nextOrderId:1,nextSettlementId:1});
  const files = new Map([[file,initial]]);
  const descriptors = new Map();
  let next = 10;
  const hooks = {};
  function failure(code) { return Object.assign(new Error(code),{code}); }
  const io = {
    readFileSync:name => {if(!files.has(name))throw failure('ENOENT');return files.get(name);},
    openSync:(name,flag) => {
      if(name==='.')return {directory:true};
      if(flag==='wx' && files.has(name))throw failure('EEXIST');
      if(flag==='wx')files.set(name,'');
      if(!files.has(name))throw failure('ENOENT');
      const fd=next++;descriptors.set(fd,name);return fd;
    },
    writeFileSync:(fd,bytes) => {
      const name=descriptors.get(fd);
      if(hooks.write)hooks.write(name,String(bytes));
      files.set(name,String(bytes));
    },
    fsyncSync:fd => {if(hooks.flush)hooks.flush(descriptors.get(fd));},
    closeSync:fd => {descriptors.delete(fd);},
    renameSync:(from,to) => {
      if(hooks.rename)hooks.rename(from,to);
      if(!files.has(from))throw failure('ENOENT');
      files.set(to,files.get(from));files.delete(from);
    },
    unlinkSync:name => {if(!files.delete(name))throw failure('ENOENT');}
  };
  const warnings=[];
  function instance(alive) {return createStore({fs:io,file,isProcessAlive:()=>!!alive,warn:message=>warnings.push(message)});}
  return {file,initial,files,hooks,instance,warnings,failure};
}

test('store atomically saves data, retains a valid previous backup, and releases its lock',()=>{
  const f=fixture(),store=f.instance();
  const db=store.read();db.orders.push(order(db.nextOrderId++));
  store.write(db);
  assert.equal(store.read().orders.length,1);
  assert.equal(f.files.get(f.file+'.bak'),f.initial);
  assert.equal(f.files.has(f.file+'.lock'),false);
  assert.equal([...f.files.keys()].some(name=>name.includes('.tmp-')),false);
});

test('interrupted temporary writes and failed replacement preserve the original database',()=>{
  for(const stage of ['write','flush','rename']) {
    const f=fixture(),store=f.instance();
    const db=store.read();db.orders.push(order(db.nextOrderId++));
    if(stage==='write')f.hooks.write=(name,bytes)=>{
      if(name.startsWith(f.file+'.tmp-')){f.files.set(name,bytes.slice(0,10));throw f.failure('EIO');}
    };
    if(stage==='flush')f.hooks.flush=name=>{if(name && name.startsWith(f.file+'.tmp-'))throw f.failure('EIO');};
    if(stage==='rename')f.hooks.rename=(from,to)=>{if(to===f.file)throw f.failure('EIO');};
    assert.throws(()=>store.write(db),{code:'EIO'});
    assert.equal(f.files.get(f.file),f.initial);
    assert.equal(f.files.has(f.file+'.lock'),false);
    assert.equal([...f.files.keys()].some(name=>name.includes('.tmp-')),false);
  }
});

test('a failed lock initialization removes only the newly created lock',()=>{
  const f=fixture(),store=f.instance();
  const db=store.read();
  f.hooks.write=(name,bytes)=>{if(name===f.file+'.lock'){f.files.set(name,bytes.slice(0,5));throw f.failure('EIO');}};
  assert.throws(()=>store.write(db),{code:'EIO'});
  assert.equal(f.files.has(f.file+'.lock'),false);
  assert.equal(f.files.get(f.file),f.initial);
});

test('two store instances cannot silently overwrite a stale snapshot',()=>{
  const f=fixture(),a=f.instance(),b=f.instance();
  const first=a.read(),second=b.read();
  first.orders.push(order(first.nextOrderId++));a.write(first);
  second.orders.push(order(second.nextOrderId++));
  assert.throws(()=>b.write(second),{code:'DB_CONFLICT',status:409});
  assert.equal(a.read().orders.length,1);
  assert.equal(a.read().nextOrderId,2);
  assert.throws(()=>b.write(structuredClone(first)),{code:'DB_CONFLICT'});
});

test('an active lock blocks a second writer and is never removed by a request',()=>{
  const f=fixture(),store=f.instance();
  const db=store.read();
  const lock=JSON.stringify({pid:123,token:'another-writer'});
  f.files.set(f.file+'.lock',lock);
  assert.throws(()=>store.write(db),{code:'DB_BUSY',status:409});
  assert.equal(f.files.get(f.file+'.lock'),lock);
  assert.equal(f.files.get(f.file),f.initial);
  assert.throws(()=>f.instance(true).clearStaleLock(),{code:'DB_LOCK_ACTIVE'});
  assert.equal(f.instance(false).clearStaleLock(),true);
});

test('invalid primary recovers from last-good backup and preserves the damaged bytes',()=>{
  const f=fixture(),store=f.instance();
  f.files.set(f.file+'.bak',f.initial);
  f.files.set(f.file,'{"interrupted":');
  assert.equal(store.read().orders.length,0);
  assert.equal(f.files.get(f.file),f.initial);
  const archive=[...f.files.keys()].find(name=>name.startsWith(f.file+'.corrupt-'));
  assert.equal(f.files.get(archive),'{"interrupted":');
  assert.equal(f.warnings.length,1);
});

test('missing primary recovers, while invalid backup fails closed without overwriting evidence',()=>{
  const f=fixture();f.files.set(f.file+'.bak',f.initial);f.files.delete(f.file);
  assert.equal(f.instance().read().orders.length,0);
  f.files.set(f.file,'broken');f.files.set(f.file+'.bak','{"orders":{}}');
  assert.throws(()=>f.instance().read(),{code:'DB_UNRECOVERABLE'});
  assert.equal(f.files.get(f.file),'broken');
  assert.equal(f.files.has(f.file+'.lock'),false);
});

test('syntactically valid but incomplete database files are not accepted as empty shop data',()=>{
  const f=fixture();f.files.set(f.file,'{}');f.files.set(f.file+'.bak',f.initial);
  assert.equal(f.instance().read().orders.length,0);
  assert.equal(f.files.get(f.file),f.initial);
  f.files.set(f.file,'{}');f.files.set(f.file+'.bak','{}');
  assert.throws(()=>f.instance().read(),{code:'DB_UNRECOVERABLE'});
  assert.equal(f.files.get(f.file),'{}');
});
