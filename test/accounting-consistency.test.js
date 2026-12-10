var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var vm = require('node:vm');
var createRequire = require('node:module').createRequire;
var pricing = require('../lib/pricing');
var reports = require('../lib/reports');
var cart = require('../lib/cart');
var inventory = require('../lib/inventory');
var config = require('../config');

function paise(value) { return Math.round(value * 100); }
function productResponse(products, query) {
  var filename = path.join(__dirname, '../routes/products.js');
  var nativeRequire = createRequire(filename);
  var handlers = {};
  var router = {get: function (url, handler) { handlers[url] = handler; }};
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    module: {exports: {}}, require: function (name) {
      if (name === 'express') return {Router: function () { return router; }};
      if (name === '../lib/store') return {read: function () { return {products: products}; }};
      return nativeRequire(name);
    }
  }, {filename: filename});
  var result = {statusCode: 200};
  handlers['/products']({query: query || {}}, {
    status: function (status) { result.statusCode = status; return this; },
    json: function (body) { result.body = body; }
  });
  return result;
}

test('discount allocation reconciles every line with the bill in paise', function () {
  [
    {prices: [10.10, 10.10, 10.10], code: 'WELCOME'},
    {prices: [333.33, 666.67, 1000], code: 'SAVE10'},
    {prices: [0.01, 0.01, 0.01, 1000], code: 'WELCOME'},
    {prices: [100, 200, 300], code: ''}
  ].forEach(function (sample) {
    var items = sample.prices.map(function (price, index) {
      return {id: index + 1, name: 'Synthetic item', price: price, qty: 1, hsn: '1006'};
    });
    var totals = pricing.computeTotals(items, sample.code);
    ['gross', 'discount', 'taxable', 'tax', 'net'].forEach(function (key, index) {
      var totalKey = ['subtotal', 'discount', 'taxable', 'tax', 'total'][index];
      assert.equal(totals.lines.reduce(function (sum, line) { return sum + paise(line[key]); }, 0), paise(totals[totalKey]));
    });
    assert.deepEqual(pricing.computeTotals(items, sample.code), totals);
    totals.lines.forEach(function (line) {
      assert.ok(line.discount >= 0 && line.discount <= line.gross);
      assert.equal(paise(line.gross) - paise(line.discount), paise(line.taxable));
    });
  });
});

function order() {
  var items = [{id: 1, name: 'Synthetic rice', price: 100, qty: 1, hsn: '1006'}];
  var totals = pricing.computeTotals(items, '');
  return Object.assign({id: 1, items: items, pricingSnapshot: {version: 1, totals: structuredClone(totals)}}, totals);
}

test('reconciliation detects subtotal and discount differences even with matching tax and total', function () {
  var record = order();
  record.subtotal = 200; record.discount = 100;
  var result = reports.getGstReconciliation({orders: [record]});
  assert.equal(result.mismatchCount, 1);
  assert.equal(result.rows[0].matched, false);
  assert.equal(result.rows[0].subtotalDelta, -100);
  assert.equal(result.rows[0].discountDelta, -100);
  assert.equal(result.rows[0].invoiceSubtotal, 100);
});

test('reconciliation detects inconsistent saved line aggregates without changing historical snapshots', function () {
  var record = order();
  record.pricingSnapshot.totals.lines[0].discount = 1;
  var before = structuredClone(record);
  var result = reports.getGstReconciliation({orders: [record]});
  assert.equal(result.mismatchCount, 1);
  assert.equal(result.rows[0].lineVariances.discount, 1);
  assert.equal(result.rows[0].lineConsistencyMatched, false);
  assert.deepEqual(record, before);
  assert.equal(reports.getGstReconciliation({orders: [order()]}).mismatchCount, 0);
});

test('cart carries server GST overrides and ignores client price and rate overrides', function () {
  var product = {id: 1, name: 'Synthetic rice', price: 100, stock: 10, hsn: '1006', gstRate: 0};
  var result = cart.resolve([product], [{id: 1, qty: 1, price: 1, gstRate: 0.18}]);
  assert.equal(result.ok, true);
  assert.equal(result.items[0].gstRate, 0);
  assert.equal(result.items[0].price, 100);
  var totals = pricing.computeTotals(result.items, '');
  assert.equal(totals.tax, 0);
  assert.equal(totals.total, 100);
  assert.equal(totals.lines[0].gstPercent, productResponse([product]).body[0].gstPercent);
});

test('inventory and product responses share configured and product reorder levels', function () {
  var previous = config.inventory.defaultReorderLevel;
  try {
    config.inventory.defaultReorderLevel = 20;
    var product = {id: 1, name: 'Synthetic rice', price: 100, stock: 15, hsn: '1006'};
    assert.equal(inventory.summarize([product]).lowStockCount, 1);
    assert.equal(productResponse([product]).body[0].reorderLevel, 20);
    product.reorderLevel = 8;
    assert.equal(inventory.summarize([product]).lowStockCount, 0);
    assert.equal(productResponse([product]).body[0].reorderLevel, 8);
  } finally { config.inventory.defaultReorderLevel = previous; }
});

test('product query arrays and objects are rejected before filtering', function () {
  [{search: ['Rice']}, {search: {value: 'Rice'}}, {category: ['Staples']}, {category: {value: 'Staples'}}].forEach(function (query) {
    var response = productResponse([], query);
    assert.equal(response.statusCode, 400);
    assert.equal(typeof response.body.error, 'string');
  });
});
