const test = require('node:test');
const assert = require('node:assert/strict');
const inventory = require('../lib/inventory');
const orders = require('../lib/orders');
function fixture() {
  return { products: [{ id: 1, name: 'Rice', stock: 5, reserved: 2 }], orders: [],
    customers: [{ id: 1, name: 'Asha', totalBilled: 100, totalSettled: 0 }], nextOrderId: 1 };
}
test('sellable stock excludes wholesale holds and clamps at zero', () => {
  assert.equal(inventory.getSellableStock(fixture().products[0]), 3);
  assert.equal(inventory.getSellableStock({stock: 1, reserved: 2}), 0);
  assert.equal(inventory.getSellableStock(null), 0);
});
test('exact sellable stock can be purchased', () => {
  assert.equal(inventory.check(fixture().products, [{id: 1, qty: 3}]).ok, true);
});
test('insufficient/unknown stock is rejected and smaller orders pass', () => {
  assert.equal(inventory.check(fixture().products, [{id: 1, qty: 4}]).ok, false);
  assert.equal(inventory.check(fixture().products, [{id: 2, qty: 1}]).ok, false);
  assert.equal(inventory.check(fixture().products, [{id: 1, qty: 2}]).ok, true);
});
test('cancellation restores physical stock once and reverses Khata', () => {
  const db = fixture();
  const items = [{id: 1, qty: 2}];
  inventory.reserve(db.products, items);
  const order = orders.add(db, {items, total: 100, customerId: 1, paymentMode: 'khata'});
  assert.equal(db.products[0].stock, 3);
  assert.equal(orders.cancel(db, order.id).ok, true);
  assert.equal(db.products[0].stock, 5);
  assert.equal(db.products[0].reserved, 2);
  assert.equal(db.customers[0].totalBilled, 0);
  const after = structuredClone(db);
  assert.equal(orders.cancel(db, order.id).ok, false);
  assert.deepEqual(db, after);
});

test('last unit can be committed and restored without touching reservations', () => {
  const db = fixture();
  const items = [{id: 1, qty: 3}];
  assert.equal(inventory.check(db.products, items).ok, true);
  inventory.reserve(db.products, items);
  assert.equal(inventory.getSellableStock(db.products[0]), 0);
  assert.equal(inventory.check(db.products, [{id: 1, qty: 1}]).ok, false);
  const order = orders.add(db, {items, total: 50});
  assert.equal(orders.cancel(db, order.id).ok, true);
  assert.equal(db.products[0].stock, 5);
  assert.equal(db.products[0].reserved, 2);
  assert.equal(inventory.getSellableStock(db.products[0]), 3);
});
test('missing cancellation does not mutate the database', () => {
  const db = fixture();
  const before = structuredClone(db);
  assert.equal(orders.cancel(db, 99).ok, false);
  assert.deepEqual(db, before);
});
