const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('order history displays filter errors as text, clears stale rows, and recovers on a valid response', () => {
  const nodes = new Map();
  function node(id) {
    if (!nodes.has(id)) nodes.set(id,{value:'',style:{},textContent:'',innerHTML:''});
    return nodes.get(id);
  }
  const document = {getElementById:node,querySelector:node,querySelectorAll:() => []};
  function XMLHttpRequest() { this.open = function () {}; this.send = function () {}; }
  const context = vm.createContext({document,window:{},XMLHttpRequest});
  vm.runInContext(require('../test-support/browser-source'),context);
  node('#orders tbody').innerHTML = '<tr>Old result</tr>';
  const message = 'From date must be on or before To date <example>';
  context.get = (url,cb) => cb({error:message},400);
  context.loadOrders();
  assert.equal(node('orders-filter-msg').textContent,message);
  assert.equal(node('orders-filter-msg').innerHTML,'');
  assert.equal(node('#orders tbody').innerHTML,'');
  context.get = (url,cb) => cb([],200);
  context.loadOrders();
  assert.equal(node('orders-filter-msg').textContent,'');
  assert.match(node('#orders tbody').innerHTML,/No orders match/);
});
