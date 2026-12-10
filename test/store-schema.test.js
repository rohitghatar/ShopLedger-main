const test = require('node:test');
const assert = require('node:assert/strict');
const {createStore} = require('../lib/store');

function order(id) {
  return {id,date:'2026-12-10',customer:'Synthetic',items:[{id:1,name:'Rice',sku:'R',hsn:'1006',price:10,qty:1}],subtotal:10,discount:0,tax:0.5,total:10.5};
}
function fixture() {
  return {products:[{id:1,name:'Rice',sku:'R',category:'Staples',price:10,stock:5}],orders:[order(9)],
    customers:[{id:1,name:'Synthetic',totalBilled:'10.50',totalSettled:0,creditLimit:'invalid'}],
    settlements:[{id:7,customerId:1,customerName:'Synthetic',date:'2026-12-10',amount:1,mode:'upi',note:'Synthetic'}],
    auditLog:[],nextOrderId:10,nextSettlementId:8};
}
function memory(db) {
  const file='memory.json',files=new Map([[file,JSON.stringify(db)]]),fds=new Map();let next=10;
  const fail=code=>Object.assign(new Error(code),{code});
  const io={readFileSync:name=>{if(!files.has(name))throw fail('ENOENT');return files.get(name);},
    openSync:(name,flag)=>{if(name==='.')return -1;if(flag==='wx'){if(files.has(name))throw fail('EEXIST');files.set(name,'');}const fd=next++;fds.set(fd,name);return fd;},
    writeFileSync:(fd,value)=>files.set(fds.get(fd),String(value)),fsyncSync:()=>{},closeSync:fd=>fds.delete(fd),
    renameSync:(from,to)=>{files.set(to,files.get(from));files.delete(from);},unlinkSync:name=>{if(!files.delete(name))throw fail('ENOENT');}};
  return {file,files,store:createStore({file,fs:io,warn:()=>{}})};
}

test('stored duplicate IDs and stale counters fail closed without modifying evidence',()=>{
  for(const mutate of [db=>db.nextOrderId=9,db=>db.nextSettlementId=7,
    db=>db.orders.push(order(9)),db=>db.settlements.push({...db.settlements[0]}),
    db=>db.products.push({...db.products[0]}),db=>db.customers.push({...db.customers[0]})]) {
    const db=fixture();mutate(db);const f=memory(db),before=f.files.get(f.file);
    assert.throws(()=>f.store.read(),{code:'DB_UNRECOVERABLE'});
    assert.equal(f.files.get(f.file),before);assert.equal(f.files.has(f.file+'.lock'),false);
  }
});

test('malformed nested records recover from a functional backup and preserve damaged primary',()=>{
  for(const mutate of [db=>db.orders=[null],db=>db.orders[0].items=[null],db=>db.orders[0].items[0].qty=0,
    db=>db.products=[null],db=>db.customers=[null],db=>db.settlements=[null],db=>db.auditLog=[null],
    db=>db.orders[0].total=null,db=>db.products[0].price={},db=>db.products[0].hsn={},
    db=>db.customers[0].totalBilled=null,db=>db.orders[0].items[0].hsn={},
    db=>db.settlements[0].note={},db=>db.orders[0].pricingSnapshot={version:1,totals:{}}]) {
    const good=fixture(),bad=fixture();mutate(bad);const f=memory(bad),damaged=f.files.get(f.file),backup=JSON.stringify(good);
    f.files.set(f.file+'.bak',backup);assert.deepEqual(f.store.read(),good);
    assert.equal(f.files.get(f.file),backup);assert.equal(f.files.get(f.file+'.bak'),backup);
    const archive=[...f.files.keys()].find(name=>name.includes('.corrupt-'));assert.equal(f.files.get(archive),damaged);
  }
});

test('stale sequences are rejected on save and never accepted from a backup',()=>{
  const f=memory(fixture()),db=f.store.read(),before=f.files.get(f.file);
  f.files.set(f.file+'.bak',before);db.nextOrderId=9;
  assert.throws(()=>f.store.write(db),{code:'DB_FORMAT'});
  assert.equal(f.files.get(f.file),before);assert.equal(f.files.get(f.file+'.bak'),before);
  const bad=fixture();bad.nextSettlementId=7;
  f.files.set(f.file,'broken');f.files.set(f.file+'.bak',JSON.stringify(bad));
  assert.throws(()=>f.store.read(),{code:'DB_UNRECOVERABLE'});
  assert.equal(f.files.get(f.file),'broken');assert.equal(f.files.has(f.file+'.lock'),false);
});

test('malformed backups are never restored and invalid updates cannot replace a functional backup',()=>{
  const f=memory(fixture()),db=f.store.read(),before=f.files.get(f.file);
  f.files.set(f.file+'.bak',before);db.orders=[null];
  assert.throws(()=>f.store.write(db),{code:'DB_FORMAT'});
  assert.equal(f.files.get(f.file),before);assert.equal(f.files.get(f.file+'.bak'),before);
  assert.equal(f.files.has(f.file+'.lock'),false);
  const invalid=fixture();invalid.settlements[0].amount=null;
  f.files.set(f.file,'broken');f.files.set(f.file+'.bak',JSON.stringify(invalid));
  assert.throws(()=>f.store.read(),{code:'DB_UNRECOVERABLE'});assert.equal(f.files.get(f.file),'broken');
});

test('valid legacy orders without snapshots and string account money retain their bytes until a save',()=>{
  const legacy=fixture();legacy.orders[0].pricingSnapshot=null;legacy.products[0].gstRate=null;
  const f=memory(legacy),before=f.files.get(f.file),db=f.store.read();
  assert.equal(f.files.get(f.file),before);assert.equal(db.customers[0].totalBilled,'10.50');
  assert.equal(db.customers[0].creditLimit,'invalid');
  db.orders.push(order(db.nextOrderId++));f.store.appendAudit(db,'SYNTHETIC','Schema check');f.store.write(db);
  assert.equal(f.store.read().orders.length,2);assert.equal(f.files.get(f.file+'.bak'),before);
});
