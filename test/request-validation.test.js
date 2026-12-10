const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createRequire} = require('node:module');

// Exercise the real handlers and domain code without Express or database I/O.
function fixture(orderRecords) {
  let db = {products:[{id:1,sku:'TEA',name:'Tea',hsn:'0902',price:2000,stock:10,reserved:0}],
    orders:orderRecords || [],customers:[],settlements:[],auditLog:[],nextOrderId:1};
  let writes = 0;
  function handler(file, route) {
    const filename = path.join(__dirname,'../routes',file);
    const nativeRequire = createRequire(filename);
    const handlers = {};
    const router = {get:(url,fn) => {handlers['GET '+url] = fn;},post:(url,fn) => {handlers[url] = fn;}};
    const store = {read:() => structuredClone(db),write:value => {db = value; writes++;},
      appendAudit:(value,action,details) => value.auditLog.push({action,details})};
    vm.runInNewContext(fs.readFileSync(filename,'utf8'),{module:{exports:{}},require:name => {
      if (name === 'express') return {Router:() => router};
      if (name === '../lib/store') return store;
      return nativeRequire(name);
    }},{filename});
    return handlers[route];
  }
  const checkout = handler('orders.js','/orders');
  const preview = handler('reports.js','/pricing/preview');
  const list = handler('orders.js','GET /orders');
  function call(fn,body,query) {
    const result = {status:200};
    const response = {status:code => {result.status=code;return response;},
      json:value => {result.body=value;return response;}};
    fn({body,query:query || {}},response);
    return result;
  }
  return {checkout:body => call(checkout,body),preview:body => call(preview,body),list:query => call(list,undefined,query),
    state:() => JSON.stringify(db),writes:() => writes};
}

test('order history responds with 400 JSON for invalid date filters and preserves inclusive ranges', () => {
  const app = fixture([{id:1,date:'01/01/2026'},{id:2,date:'31/01/2026'},{id:3,date:'01/02/2026'}]);
  const before = app.state();
  for (const query of [{from:'abc'},{to:'abc'},{from:'2026-02-31'},
    {from:'2026-02-01',to:'2026-01-01'},{from:['2026-01-01']},{to:{day:1}}]) {
    const result = app.list(query);
    assert.equal(result.status,400);
    assert.equal(typeof result.body.error,'string');
    assert.equal(app.state(),before);
    assert.equal(app.writes(),0);
  }
  const valid = app.list({from:'01/01/2026',to:'2026-01-31'});
  assert.equal(valid.status,200);
  assert.deepEqual(valid.body.map(o=>o.id),[2,1]);
});

test('invalid customer name types return 400 JSON before any writes', () => {
  const app = fixture();
  const before = app.state();
  for (const customer of [42,{},[],true,0,false]) {
    const result = app.checkout({items:[{id:1,qty:1}],customer});
    assert.equal(result.status,400);
    assert.equal(typeof result.body.error,'string');
    assert.equal(app.state(),before);
    assert.equal(app.writes(),0);
  }
});

test('new orders reject unsupported status and payment values without changes', () => {
  const app = fixture();
  const before = app.state();
  for (const status of ['cancelled','unknown','',null,123,{},[]]) {
    assert.equal(app.checkout({items:[{id:1,qty:1}],status}).status,400);
    assert.equal(app.state(),before);
  }
  for (const paymentMode of ['crypto','',null,123,{},[]]) {
    assert.equal(app.checkout({items:[{id:1,qty:1}],paymentMode}).status,400);
    assert.equal(app.state(),before);
  }
  assert.equal(app.writes(),0);
  for (const paymentMode of ['cash','upi']) {
    assert.equal(fixture().checkout({items:[{id:1,qty:1}],paymentMode,status:'pending'}).status,201);
  }
});

test('preview and checkout reject malformed carts and unknown products consistently', () => {
  const app = fixture();
  const before = app.state();
  const carts = [null,{},'bad',[null],[1],[{}],[{id:{},qty:1}],
    [{id:1,qty:1},{id:99999,qty:2}]];
  for (const qty of [0,-1,2.8,'abc',null,true,[],{},{valueOf:null,toString:null}]) carts.push([{id:1,qty}]);
  for (const items of carts) {
    const preview = app.preview({items});
    const checkout = app.checkout({items});
    assert.equal(preview.status,400,JSON.stringify(items));
    assert.equal(checkout.status,400,JSON.stringify(items));
    assert.equal(preview.body.error,checkout.body.error);
    assert.equal(app.state(),before);
    assert.equal(app.writes(),0);
  }
});

test('valid preview and checkout keep matching pricing and optional customer defaults', () => {
  for (const customer of [undefined,null,'','  Asha  ']) {
    const app = fixture();
    const body = {items:[{id:'1',qty:'1'}],coupon:'SAVE10',customer};
    const preview = app.preview(body);
    assert.equal(preview.status,200);
    assert.equal(preview.body.totals.total,2183);
    assert.equal(app.writes(),0);
    const checkout = app.checkout(body);
    assert.equal(checkout.status,201);
    assert.equal(checkout.body.total,preview.body.totals.total);
    assert.equal(checkout.body.customer,customer ? 'Asha' : 'Walk-in');
    assert.equal(app.writes(),1);
  }
  assert.equal(fixture().preview({items:[]}).body.totals.total,0);
  assert.equal(fixture().checkout({items:[]}).status,400);
});
