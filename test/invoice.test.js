const test = require('node:test');
const assert = require('node:assert/strict');
const invoice = require('../lib/invoice');
const pricing = require('../lib/pricing');

const mixed = [
  { id: 1, name: 'Rice', hsn: '1006', price: 100, qty: 5 },
  { id: 2, name: 'Ghee', hsn: '0405', price: 100, qty: 5 },
  { id: 3, name: 'Tea', hsn: '0902', price: 100, qty: 5 }
];

test('mixed HSN slabs use 5%, 12%, and 18%', () => {
  assert.equal(invoice.computeInvoiceFigures({ items: mixed }).tax, 175);
});
test('SAVE10 is capped at 150 before tax', () => {
  const items = [{ name: 'Tea', hsn: '0902', price: 2000, qty: 1 }];
  const actual = invoice.computeInvoiceFigures({ items, coupon: 'SAVE10' });
  assert.equal(actual.discount, 150);
  assert.equal(actual.total, 2183);
});
test('expired and below-minimum coupons do not discount', () => {
  assert.equal(invoice.computeInvoiceFigures({ items: mixed, coupon: 'DIWALI20' }).discount, 0);
  assert.equal(invoice.computeInvoiceFigures({ items: mixed.slice(0, 1), coupon: 'WHOLESALE15' }).discount, 0);
});

test('invoice agrees with checkout for coupon, rate, and rounding variations', () => {
  for (const coupon of ['', 'SAVE10', 'FLAT50', 'WELCOME', 'WHOLESALE15', 'DIWALI20', ' save10 ', 'unknown']) {
    for (const items of [mixed, [], [{ name: 'Exempt', price: 600, qty: 1, gstRate: 0 }],
      [{ name: 'Decimal', price: 19.99, qty: 3, gstRate: 0.05 }]]) {
      const expected = pricing.computeTotals(items, coupon);
      const actual = invoice.computeInvoiceFigures({ items, coupon });
      for (const key of ['subtotal', 'discount', 'tax', 'cgst', 'sgst', 'total']) {
        assert.equal(actual[key], expected[key], key + ': ' + coupon);
      }
      assert.equal(actual.rows.length, items.length);
      actual.rows.forEach((row, i) => {
        assert.equal(row.lineTax, expected.lines[i].tax);
        assert.equal(row.gstPercent, expected.lines[i].gstPercent);
      });
    }
  }
});
test('already correct: 18 percent item without a coupon', () => {
  const items = [{ name: 'Tea', price: 100, qty: 1, gstRate: 18 }];
  const actual = invoice.computeInvoiceFigures({ items });
  assert.equal(actual.tax, 18);
  assert.equal(actual.total, 118);
  assert.equal(actual.cgst + actual.sgst, 18);
  assert.equal(actual.total, pricing.computeTotals(items, '').total);
});
