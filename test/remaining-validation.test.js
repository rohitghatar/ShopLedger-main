const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createRequire} = require('node:module');
const ledger = require('../lib/ledger');

function fixture() {
  let db = {products:[{id:1,name:'Rice',sku:'RICE',price:100,hsn:'1006',stock:100,reserved:0}],
    customers:[{id:1,name:'Synthetic',openingBalance:0,totalBilled:1000,totalSettled:0}],
    orders:[],settlements:[],auditLog:[],nextOrderId:1,nextSettlementId:1};
  let writes = 0;
  function route(file, key) {
    const filename = path.join(__dirname,'../routes',file);
    const nativeRequire = createRequire(filename), handlers = {};
    const router = {get:(url,fn)=>{handlers['GET '+url]=fn;},post:(url,fn)=>{handlers[url]=fn;}};
    vm.runInNewContext(fs.readFileSync(filename,'utf8'), {module:{exports:{}},require:name=>{
      if (name === 'express') return {Router:()=>router};
      if (name === '../lib/store') return {read:()=>structuredClone(db),write:value=>{db=value;writes++;},appendAudit:()=>{}};
      return nativeRequire(name);
    }});
    return (body)=>{
      const result={status:200};
      const res={status:code=>{result.status=code;return res;},json:value=>{result.body=value;return res;}};
      handlers[key]({body,params:{id:'1'},headers:{},query:{}},res);
      return result;
    };
  }
  return {order:route('orders.js','/orders'),preview:route('reports.js','/pricing/preview'),
    settle:route('customers.js','/customers/:id/settle'),state:()=>structuredClone(db),writes:()=>writes};
}
const poison = {toString:null,valueOf:null};
test('preview and checkout reject nontext coupons without changes',()=>{
  const app=fixture(), before=app.state();
  for(const coupon of [poison,{},[],1,true,false]) {
    for(const call of [app.preview,app.order]) assert.equal(call({items:[{id:1,qty:1}],coupon}).status,400);
  }
  assert.deepEqual(app.state(),before);assert.equal(app.writes(),0);
});
test('every payment channel requires a valid typed customer reference when supplied',()=>{
  for(const paymentMode of ['cash','upi','khata']) {
    const app=fixture(),before=app.state();
    for(const customerId of [poison,{},[1],'not-a-number',999,0,-1,1.5,true,'']) {
      assert.equal(app.order({items:[{id:1,qty:1}],paymentMode,customerId}).status,400);
    }
    assert.deepEqual(app.state(),before);assert.equal(app.writes(),0);
    assert.equal(app.order({items:[{id:1,qty:1}],paymentMode,customerId:'1'}).status,201);
  }
});
test('settlement metadata is validated before any save, and supported channels remain available',()=>{
  for(const field of [{mode:123},{mode:{}},{mode:'crypto'},{mode:false},{note:poison},{note:[]},{note:1},{note:'x'.repeat(1001)}]) {
    const app=fixture(),before=app.state();
    assert.equal(app.settle({amount:100,...field}).status,400);
    assert.deepEqual(app.state(),before);assert.equal(app.writes(),0);
  }
  for(const mode of ['cash','upi','neft']) assert.equal(fixture().settle({amount:100,mode,note:'Receipt'}).status,201);
});
test('settlement rejects overflow and unsafe cumulative money without mutating accounts or IDs',()=>{
  for(const amount of [1e308,'1e308',Number.MAX_SAFE_INTEGER,0.001]) {
    const db=fixture().state(),before=structuredClone(db);
    assert.equal(ledger.recordSettlement(db,1,amount,'upi','').ok,false);
    assert.deepEqual(db,before);
  }
  for(const values of [
    {totalSettled:90071992547409.9},
    {openingBalance:-90071992547409.9,totalBilled:0},
    {totalSettled:'bad'},
    {openingBalance:1e308}
  ]) {
    const db=fixture().state();Object.assign(db.customers[0],values);const before=structuredClone(db);
    assert.equal(ledger.recordSettlement(db,1,100,'upi','').ok,false);assert.deepEqual(db,before);
  }
  const db=fixture().state();
  assert.equal(ledger.recordSettlement(db,1,'1.235','neft','Receipt').ok,true);
  assert.equal(db.settlements[0].amount,1.24);assert.equal(db.customers[0].balance,998.76);
});
