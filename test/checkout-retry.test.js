const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createRequire} = require('node:module');

function fixture(saved) {
  let db = saved || {products:[{id:1,sku:'RICE',name:'Rice',hsn:'1006',price:100,stock:10,reserved:0}],
    customers:[{id:1,name:'Demo',totalBilled:0,totalSettled:0,creditLimit:1000}],
    orders:[],settlements:[],auditLog:[],nextOrderId:1};
  let writes = 0;
  const filename = path.join(__dirname,'../routes/orders.js');
  const realRequire = createRequire(filename);
  const handlers = {};
  const router = {get:()=>{},post:(url,fn)=>{handlers[url]=fn;}};
  const store = {read:()=>structuredClone(db),write:value=>{db=structuredClone(value);writes++;},
    appendAudit:(value,action)=>value.auditLog.push({action})};
  vm.runInNewContext(fs.readFileSync(filename,'utf8'),{module:{exports:{}},require:name=>{
    if(name==='express')return {Router:()=>router};
    if(name==='../lib/store')return store;
    return realRequire(name);
  }},{filename});
  return {state:()=>structuredClone(db),writes:()=>writes,post:(body,key)=>{
    const result={status:200};
    const res={status:code=>{result.status=code;return res;},json:value=>{result.body=value;return res;}};
    handlers['/orders']({body,headers:key===undefined?{}:{'idempotency-key':key}},res);
    return result;
  }};
}
function payload() { return {items:[{id:1,qty:1}],paymentMode:'khata',customerId:1}; }

test('retried checkout returns the original order and charges stock, Khata and audit once',()=>{
  const app=fixture();
  const first=app.post(payload(),'retry-test');
  const second=app.post(payload(),'retry-test');
  assert.equal(first.status,201);
  assert.equal(second.status,201);
  assert.equal(second.body.id,first.body.id);
  assert.equal(app.state().orders.length,1);
  assert.equal(app.state().products[0].stock,9);
  assert.equal(app.state().customers[0].totalBilled,105);
  assert.equal(app.state().auditLog.length,1);
  assert.equal(app.writes(),1);
  const reordered={customerId:1,paymentMode:'khata',items:[{qty:1,id:1}]};
  assert.equal(app.post(reordered,'retry-test').body.id,first.body.id);
  assert.equal(app.writes(),1);
});

test('saved request identity survives reload, cancellation and catalog changes',()=>{
  const app=fixture();
  const body=payload();
  body.requestId='saved-retry';
  const first=app.post(body);
  const saved=app.state();
  require('../lib/orders').cancel(saved,first.body.id,'Synthetic cancellation');
  saved.products=[];
  const restarted=fixture(JSON.parse(JSON.stringify(saved)));
  const replay=restarted.post(body);
  assert.equal(replay.status,201);
  assert.equal(replay.body.id,first.body.id);
  assert.equal(replay.body.status,'cancelled');
  assert.equal(restarted.state().customers[0].totalBilled,0);
  assert.equal(restarted.writes(),0);
});

test('reusing a request ID for changed details returns 409 without changes',()=>{
  const app=fixture();
  app.post(payload(),'conflict-test');
  const before=app.state();
  const changed=payload();
  changed.items[0].qty=2;
  const result=app.post(changed,'conflict-test');
  assert.equal(result.status,409);
  assert.deepEqual(app.state(),before);
});

test('request IDs validate and distinct purchases remain distinct',()=>{
  for(const key of ['',[],{},'bad key','x'.repeat(129)]) {
    const app=fixture();
    assert.equal(app.post({...payload(),requestId:key}).status,400);
    assert.equal(app.writes(),0);
  }
  assert.equal(fixture().post({...payload(),requestId:'body-key'},'header-key').status,400);
  const app=fixture();
  assert.equal(app.post(payload(),'purchase-one').status,201);
  assert.equal(app.post(payload(),'purchase-two').status,201);
  assert.equal(app.state().orders.length,2);
  const legacy=fixture();
  legacy.post(payload());
  legacy.post(payload());
  assert.equal(legacy.state().orders.length,2);
  const corrected=fixture();
  assert.equal(corrected.post({items:[]},'corrected-request').status,400);
  assert.equal(corrected.post(payload(),'corrected-request').status,201);
  assert.equal(corrected.state().orders.length,1);
});
