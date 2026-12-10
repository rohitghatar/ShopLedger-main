const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {createRequire}=require('node:module');

function fixture(saved) {
  let db=saved || {products:[],orders:[],customers:[1,2].map(id=>({id,name:'Demo '+id,
    openingBalance:0,totalBilled:1000,totalSettled:0})),settlements:[],auditLog:[],nextSettlementId:1};
  let writes=0;
  const filename=path.join(__dirname,'../routes/customers.js');
  const nativeRequire=createRequire(filename);
  const handlers={};
  const router={get:()=>{},post:(route,fn)=>{handlers[route]=fn;}};
  const store={read:()=>structuredClone(db),write:value=>{db=structuredClone(value);writes++;},
    appendAudit:(value,action)=>value.auditLog.push({action})};
  vm.runInNewContext(fs.readFileSync(filename,'utf8'),{module:{exports:{}},require:name=>{
    if(name==='express')return {Router:()=>router};
    if(name==='../lib/store')return store;
    return nativeRequire(name);
  }},{filename});
  return {state:()=>structuredClone(db),writes:()=>writes,post:(body,key,customerId='1')=>{
    const result={status:200};
    const res={status:code=>{result.status=code;return res;},json:value=>{result.body=value;return res;}};
    handlers['/customers/:id/settle']({body,params:{id:customerId},headers:key===undefined?{}:{'idempotency-key':key}},res);
    return result;
  }};
}
function payment(){return {amount:'100',mode:'upi',note:'Synthetic payment'};}

test('retried payment records settlement, balance and audit once',()=>{
  const app=fixture();
  const first=app.post(payment(),'payment-one');
  const retry=app.post(payment(),'payment-one');
  assert.equal(first.status,201);
  assert.equal(retry.status,201);
  assert.equal(retry.body.settlement.id,first.body.settlement.id);
  assert.equal(app.state().settlements.length,1);
  assert.equal(app.state().customers[0].totalSettled,100);
  assert.equal(app.state().customers[0].balance,900);
  assert.equal(app.state().auditLog.length,1);
  assert.equal(app.writes(),1);
});

test('payment request identity survives reload and older entries remain protected',()=>{
  const app=fixture();
  const body={...payment(),requestId:'saved-payment'};
  const first=app.post(body);
  const saved=app.state();
  for(let i=0;i<30;i++)saved.settlements.unshift({id:100+i,customerId:2,amount:1});
  const restarted=fixture(JSON.parse(JSON.stringify(saved)));
  const replay=restarted.post(body);
  assert.equal(replay.status,201);
  assert.equal(replay.body.settlement.id,first.body.settlement.id);
  assert.equal(replay.body.customer.balance,900);
  assert.equal(restarted.writes(),0);
});

test('changed payment details or customer with the same ID return 409 without changes',()=>{
  const app=fixture();
  app.post(payment(),'conflict-payment');
  const before=app.state();
  for(const changed of [{...payment(),amount:'200'},{...payment(),mode:'cash'},{...payment(),note:'Different'}]) {
    assert.equal(app.post(changed,'conflict-payment').status,409);
    assert.deepEqual(app.state(),before);
  }
  assert.equal(app.post(payment(),'conflict-payment','2').status,409);
  assert.deepEqual(app.state(),before);
});

test('distinct payments remain distinct, replay returns current balance, and failed validation consumes no ID',()=>{
  const app=fixture();
  const first=app.post(payment(),'first-payment');
  const second=app.post(payment(),'second-payment');
  assert.notEqual(first.body.settlement.id,second.body.settlement.id);
  assert.equal(app.post(payment(),'first-payment').body.customer.balance,800);
  assert.equal(app.writes(),2);
  const corrected=fixture();
  assert.equal(corrected.post({...payment(),amount:0},'corrected-payment').status,400);
  assert.equal(corrected.post(payment(),'corrected-payment').status,201);
  assert.equal(corrected.writes(),1);
  assert.equal(fixture().post({...payment(),requestId:'body-key'},'header-key').status,400);
  assert.equal(fixture().post({...payment(),requestId:{}}).status,400);
  const legacy=fixture();
  legacy.post(payment());
  legacy.post(payment());
  assert.equal(legacy.state().settlements.length,2);
});
