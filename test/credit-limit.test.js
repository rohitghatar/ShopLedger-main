const test=require('node:test');
const assert=require('node:assert/strict');
const ledger=require('../lib/ledger');
function fixture(limit) {
  const customer={id:1,name:'Demo',openingBalance:0,totalBilled:0,totalSettled:0};
  if(limit!==undefined)customer.creditLimit=limit;
  return {customers:[customer]};
}
test('missing and null limits display and enforce the same 5000 default',()=>{
  for(const limit of [undefined,null]) {
    const db=fixture(limit);
    assert.equal(ledger.listCustomers(db)[0].creditLimit,5000);
    assert.equal(ledger.chargeOrderToKhata(db,1,5000).ok,true);
    const before=structuredClone(db);
    assert.equal(ledger.chargeOrderToKhata(db,1,0.01).ok,false);
    assert.deepEqual(db,before);
  }
});
test('number and string zero mean no positive credit balance while prepaid funds remain usable',()=>{
  for(const limit of [0,'0']) {
    const db=fixture(limit),before=structuredClone(db);
    assert.equal(ledger.listCustomers(db)[0].creditLimit,0);
    assert.equal(ledger.chargeOrderToKhata(db,1,1).ok,false);
    assert.deepEqual(db,before);
    db.customers[0].totalSettled=100;
    assert.equal(ledger.chargeOrderToKhata(db,1,100).ok,true);
    assert.equal(db.customers[0].balance,0);
    assert.equal(ledger.chargeOrderToKhata(db,1,0.01).ok,false);
  }
});
test('invalid limit settings are marked invalid and reject credit without mutation',()=>{
  for(const limit of ['', ' ', -1,'-1','abc',true,false,[],{},
    {valueOf:null,toString:null},Infinity,NaN,Number.MAX_SAFE_INTEGER]) {
    const db=fixture(limit),before=structuredClone(db);
    assert.equal(ledger.listCustomers(db)[0].creditLimit,null);
    const result=ledger.chargeOrderToKhata(db,1,100);
    assert.equal(result.ok,false);
    assert.match(result.error,/credit limit.*invalid/i);
    assert.deepEqual(db,before);
  }
});
test('positive numeric strings and decimal limits share monetary normalization',()=>{
  for(const [raw,limit] of [['1000',1000],['1234.50',1234.5],[12.345,12.35]]) {
    const db=fixture(raw);
    assert.equal(ledger.listCustomers(db)[0].creditLimit,limit);
    assert.equal(ledger.chargeOrderToKhata(db,1,limit).ok,true);
    const before=structuredClone(db);
    assert.equal(ledger.chargeOrderToKhata(db,1,0.01).ok,false);
    assert.deepEqual(db,before);
  }
});
test('non-finite or negative credit charges cannot bypass limit checks',()=>{
  for(const amount of [NaN,Infinity,-1,'invalid',[],{},true]) {
    const db=fixture(1000),before=structuredClone(db);
    assert.equal(ledger.chargeOrderToKhata(db,1,amount).ok,false);
    assert.deepEqual(db,before);
  }
});

test('numeric ledger strings use the same monetary balance for display and credit authorization',()=>{
  const db=fixture(1000);
  Object.assign(db.customers[0],{openingBalance:'100',totalBilled:'900',totalSettled:'20'});
  assert.equal(ledger.listCustomers(db)[0].balance,980);
  assert.equal(ledger.chargeOrderToKhata(db,1,20).ok,true);
  assert.equal(db.customers[0].balance,1000);
  assert.equal(db.customers[0].totalBilled,920);
  db.settlements=[];db.nextSettlementId=1;
  assert.equal(ledger.recordSettlement(db,1,10).customer.balance,990);
  ledger.reverseOrderDebit(db,1,20);
  assert.equal(db.customers[0].balance,970);
});
