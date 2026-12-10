const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {webcrypto}=require('node:crypto');

test('settlement blocks repeated clicks, reuses ID on timeout and renews ID for a new payment',()=>{
  const nodes=new Map();
  function node(id){if(!nodes.has(id))nodes.set(id,{value:'',style:{},textContent:'',innerHTML:''});return nodes.get(id);}
  const document={getElementById:node,querySelector:node,querySelectorAll:()=>[]};
  const requests=[];
  function XMLHttpRequest(){this.open=()=>{};this.setRequestHeader=()=>{};this.send=body=>{this.body=body;requests.push(this);};}
  const context=vm.createContext({document,window:{crypto:webcrypto},XMLHttpRequest});
  vm.runInContext(require('../test-support/browser-source'),context);
  requests.length=0;
  node('settle-customer').value='1';
  node('settle-amount').value='100';
  node('settle-mode').value='upi';
  node('settle-note').value='Synthetic payment';
  node('btn-record-settlement').onclick();
  node('btn-record-settlement').onclick();
  assert.equal(requests.length,1);
  assert.equal(node('btn-record-settlement').disabled,true);
  const first=JSON.parse(requests[0].body);
  assert.equal(typeof first.requestId,'string');
  requests[0].ontimeout();
  assert.equal(node('btn-record-settlement').disabled,false);
  node('btn-record-settlement').onclick();
  assert.equal(JSON.parse(requests[1].body).requestId,first.requestId);
  context.loadCustomersDropdown=()=>{};
  context.loadDashboardSummary=()=>{};
  requests[1].status=201;
  requests[1].responseText=JSON.stringify({ok:true,settlement:{id:1},customer:{name:'Demo',balance:900}});
  requests[1].onload();
  assert.equal(node('btn-record-settlement').disabled,false);
  node('settle-amount').value='100';
  node('settle-note').value='Synthetic payment';
  node('btn-record-settlement').onclick();
  assert.notEqual(JSON.parse(requests[2].body).requestId,first.requestId);
});
