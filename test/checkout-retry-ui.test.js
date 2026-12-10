const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {webcrypto}=require('node:crypto');

test('checkout blocks repeated clicks and reuses the request ID after a lost response',()=>{
  const nodes=new Map();
  function node(id){if(!nodes.has(id))nodes.set(id,{value:'',style:{},innerHTML:'',textContent:''});return nodes.get(id);}
  const document={getElementById:node,querySelector:node,querySelectorAll:()=>[]};
  const requests=[];
  function XMLHttpRequest(){this.open=()=>{};this.setRequestHeader=()=>{};this.send=body=>{this.body=body;requests.push(this);};}
  const context=vm.createContext({document,window:{crypto:webcrypto},XMLHttpRequest});
  vm.runInContext(require('../test-support/browser-source'),context);
  requests.length=0;
  context.allProducts=[{id:1,name:'Rice',price:100}];
  context.cartQuantities={1:1};
  node('payment-mode').value='cash';
  node('order-status').value='completed';
  node('place').onclick();
  node('place').onclick();
  assert.equal(requests.length,1);
  assert.equal(node('place').disabled,true);
  assert.equal(node('clear-cart').disabled,true);
  const first=JSON.parse(requests[0].body);
  assert.equal(typeof first.requestId,'string');
  requests[0].onerror();
  assert.equal(node('place').disabled,false);
  node('place').onclick();
  assert.equal(requests.length,2);
  assert.equal(JSON.parse(requests[1].body).requestId,first.requestId);
  context.loadProducts=()=>{};
  context.updateCartPreview=()=>{};
  context.loadDashboardSummary=()=>{};
  context.loadCustomersDropdown=()=>{};
  requests[1].status=201;
  requests[1].responseText=JSON.stringify({id:1,total:105});
  requests[1].onload();
  assert.equal(node('place').disabled,false);
  context.cartQuantities={1:1};
  node('place').onclick();
  assert.notEqual(JSON.parse(requests[2].body).requestId,first.requestId);
});
