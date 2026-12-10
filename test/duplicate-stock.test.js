const test = require('node:test');
const assert = require('node:assert/strict');
const inventory = require('../lib/inventory');
test('duplicate product lines exceeding combined availability are rejected without mutation', () => {
  const products = [{id:1,name:'Rice',stock:5,reserved:0}];
  const before = structuredClone(products);
  assert.equal(inventory.check(products,[{id:1,qty:4},{id:'1',qty:4}]).ok,false);
  assert.deepEqual(products,before);
});
test('duplicate product lines may total exactly sellable stock and restore correctly', () => {
  const products = [{id:1,name:'Rice',stock:7,reserved:2}];
  const items = [{id:1,qty:2},{id:1,qty:3}];
  assert.equal(inventory.check(products,items).ok,true);
  inventory.reserve(products,items);
  assert.equal(products[0].stock,2);
  assert.equal(products[0].reserved,2);
  inventory.release(products,items);
  assert.equal(products[0].stock,7);
});
