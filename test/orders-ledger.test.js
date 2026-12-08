const test = require('node:test');
const assert = require('node:assert/strict');
const orders = require('../lib/orders');
const dates = require('../lib/dates');
const ledger = require('../lib/ledger');
function fixture() {
  return { orders: [
    { id: 1, date: '31/12/2025', customer: 'Asha', status: 'completed' },
    { id: 2, date: '01/01/2026', customer: 'Bala', status: 'pending' },
    { id: 3, date: '15/02/2026', customer: 'Asha', status: 'cancelled', coupon: 'SAVE10' }
  ], customers: [{ id: 1, name: 'Asha', openingBalance: 100, totalBilled: 900, totalSettled: 20, creditLimit: 2000 }], settlements: [], nextSettlementId: 1 };
}
test('newest first sorts chronologically across years', () => {
  assert.deepEqual(orders.list(fixture()).map(o => o.id), [3, 2, 1]);
});
test('ISO and display date keys compare chronologically', () => {
  assert.equal(dates.normalizeDateKey('2026-01-01'), '2026-01-01');
  assert.deepEqual(orders.list(fixture(), { from: '2026-01-01', to: '2026-01-31' }).map(o => o.id), [2]);
});
test('settlement input strings accumulate numerically', () => {
  const db = fixture();
  ledger.recordSettlement(db, 1, '50', 'cash');
  assert.equal(db.customers[0].totalSettled, 70);
  assert.equal(db.customers[0].balance, 930);
});
test('status/search filters and listing preserve stored order array', () => {
  const db = fixture();
  const before = structuredClone(db);
  assert.deepEqual(orders.list(db, { status: 'cancelled', search: 'save10' }).map(o => o.id), [3]);
  assert.deepEqual(orders.list(db, { search: 'bala' }).map(o => o.id), [2]);
  assert.deepEqual(db, before);
});
test('numeric settlements and Khata debit/reversal already work', () => {
  const db = fixture();
  assert.equal(ledger.recordSettlement(db, 1, 50).ok, true);
  assert.equal(db.customers[0].totalSettled, 70);
  assert.equal(ledger.chargeOrderToKhata(db, 1, 100).ok, true);
  assert.equal(db.customers[0].balance, 1030);
  ledger.reverseOrderDebit(db, 1, 100);
  assert.equal(db.customers[0].balance, 930);
});

test('invalid settlements leave all state unchanged', () => {
  for (const amount of ['', ' ', 'abc', 'Infinity', Infinity, NaN, 0, -1, null, [], true]) {
    const db = fixture();
    const before = structuredClone(db);
    assert.equal(ledger.recordSettlement(db, 1, amount).ok, false, String(amount));
    assert.deepEqual(db, before);
  }
});
test('missing totals default to zero and repeated decimals stay monetary', () => {
  const db = fixture();
  delete db.customers[0].totalSettled;
  ledger.recordSettlement(db, 1, '0.10');
  ledger.recordSettlement(db, 1, '0.20');
  assert.equal(db.customers[0].totalSettled, 0.3);
  assert.equal(db.customers[0].balance, 999.7);
});
test('mixed date formats filter inclusively and fiscal years remain correct', () => {
  const db = { orders: [{id: 1, date: '31/03/2026'}, {id: 2, date: '2026-04-01'}, {id: 3, date: '02/04/2026'}] };
  assert.deepEqual(orders.list(db, {from: '31/03/2026', to: '2026-04-01'}).map(o => o.id), [2, 1]);
  assert.equal(dates.getFiscalYear('2026-03-31'), 'FY25-26');
  assert.equal(dates.getFiscalYear('01/04/2026'), 'FY26-27');
});
