const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../config');
const pricing = require('../lib/pricing');
const orders = require('../lib/orders');
const invoice = require('../lib/invoice');

function fixture(coupon) {
  const items = [{id:1,name:'Tea',sku:'TEA',hsn:'0902',price:2000,qty:1}];
  const totals = pricing.computeTotals(items,coupon);
  const db = {orders:[],nextOrderId:1};
  const order = orders.add(db,{items,coupon,...totals,pricingSnapshot:totals});
  return {order,totals};
}

test('saved invoice retains tax rates and rows after tax configuration changes', () => {
  const {order} = fixture('');
  const expected = invoice.computeInvoiceFigures(order);
  const original = config.tax.hsnSlabs['0902'];
  try {
    config.tax.hsnSlabs['0902'] = 5;
    assert.deepEqual(invoice.computeInvoiceFigures(JSON.parse(JSON.stringify(order))),expected);
    assert.equal(invoice.render(order).includes('Accountant Reconciliation Notice:'),false);
    assert.equal(invoice.render(order).includes('Historical pricing details were not saved'),false);
  } finally { config.tax.hsnSlabs['0902'] = original; }
});

test('saved invoice retains coupon cap, discount and tax after coupon changes', () => {
  const {order} = fixture('SAVE10');
  const expected = invoice.computeInvoiceFigures(order);
  assert.equal(expected.total,2183);
  const original = {...config.coupons.SAVE10};
  try {
    config.coupons.SAVE10.maxDiscount = 10;
    assert.deepEqual(invoice.computeInvoiceFigures(order),expected);
    config.coupons.SAVE10.active = false;
    assert.deepEqual(invoice.computeInvoiceFigures(order),expected);
  } finally { Object.assign(config.coupons.SAVE10,original); }
});

test('saved pricing snapshot is detached from checkout calculations', () => {
  const {order,totals} = fixture('SAVE10');
  const expected = invoice.computeInvoiceFigures(order);
  assert.equal(order.pricingSnapshot.version,1);
  totals.lines[0].tax = 999;
  totals.total = 999;
  assert.deepEqual(invoice.computeInvoiceFigures(order),expected);
});

test('legacy orders without a snapshot retain the existing calculation fallback without mutation', () => {
  const {order} = fixture('SAVE10');
  delete order.pricingSnapshot;
  const before = structuredClone(order);
  assert.equal(invoice.computeInvoiceFigures(order).total,2183);
  assert.ok(invoice.render(order).includes('Historical pricing details were not saved'));
  assert.deepEqual(order,before);
});
