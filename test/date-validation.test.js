const test = require('node:test');
const assert = require('node:assert/strict');
const dates = require('../lib/dates');
const orders = require('../lib/orders');

test('date normalization rejects impossible dates and respects Gregorian leap years', () => {
  for (const value of ['2026-02-31','29/02/2026','2026-13-01','2026-01-00',
    '31/04/2026','1900-02-29','0000-01-01','abc',[],{},123]) {
    assert.equal(dates.normalizeDateKey(value),'',String(value));
  }
  assert.equal(dates.normalizeDateKey('29/02/2024'),'2024-02-29');
  assert.equal(dates.normalizeDateKey('2000-02-29'),'2000-02-29');
  assert.equal(dates.normalizeDateKey('2026-1-1'),'2026-01-01');
});

test('order listing rejects invalid or reversed date filters without changing data', () => {
  const db = {orders:[{id:1,date:'01/01/2026'},{id:2,date:'31/01/2026'},{id:3,date:'01/02/2026'}]};
  const before = structuredClone(db);
  for (const filters of [{from:'abc'},{to:'abc'},{from:'2026-02-31'},
    {from:'2026-02-01',to:'2026-01-01'},{from:['2026-01-01']},{to:{date:'2026-01-31'}}]) {
    assert.throws(() => orders.list(db,filters),{code:'INVALID_DATE_FILTER'});
    assert.deepEqual(db,before);
  }
  assert.deepEqual(orders.list(db,{from:'01/01/2026',to:'2026-01-31'}).map(o=>o.id),[2,1]);
  assert.deepEqual(orders.list(db,{from:'2026-01-31',to:'31/01/2026'}).map(o=>o.id),[2]);
  assert.equal(orders.list(db,{}).length,3);
  assert.equal(orders.list(db,{from:'',to:''}).length,3);
});

test('active date filters exclude records with invalid saved dates without rewriting them', () => {
  const db = {orders:[{id:1,date:'01/01/2026'},{id:2,date:'bad'},{id:3,date:'31/02/2026'}]};
  const before = structuredClone(db);
  assert.deepEqual(orders.list(db,{to:'2026-12-31'}).map(o=>o.id),[1]);
  assert.deepEqual(db,before);
});
