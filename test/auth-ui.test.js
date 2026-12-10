const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {webcrypto}=require('node:crypto');
function fixture() {
  const nodes=new Map(),requests=[],redirects=[];
  function node(id){if(!nodes.has(id))nodes.set(id,{value:'',style:{},textContent:'',innerHTML:''});return nodes.get(id);}
  const document={getElementById:node,querySelector:node,querySelectorAll:()=>[]};
  function XMLHttpRequest(){this.headers={};this.open=(method,url)=>{this.method=method;this.url=url;};this.setRequestHeader=(key,value)=>{this.headers[key]=value;};this.send=body=>{this.body=body;requests.push(this);};}
  const window={crypto:webcrypto,location:{assign:url=>redirects.push(url)}};
  const ctx=vm.createContext({document,window,XMLHttpRequest});
  vm.runInContext(require('../test-support/browser-source'),ctx);
  return {ctx,node,requests,redirects};
}
test('session bootstrap precedes shop reads, renders account text safely and supplies CSRF on checkout',()=>{
  const f=fixture();
  assert.equal(f.requests.length,1);
  assert.equal(f.requests[0].url,'/api/auth/session');
  f.requests[0].status=200;
  f.requests[0].responseText=JSON.stringify({user:{username:'<img src=x>',role:'cashier'},csrfToken:'synthetic-csrf'});
  f.requests[0].onload();
  assert.equal(f.node('signed-in-user').textContent,'<img src=x> · cashier');
  assert.equal(f.node('signed-in-user').innerHTML,'');
  assert.equal(f.node('settlement-entry').hidden,true);
  assert.equal(f.node('btn-record-settlement').disabled,true);
  f.ctx.allProducts=[{id:1,name:'Rice',price:100}];f.ctx.cartQuantities={1:1};
  f.node('payment-mode').value='cash';f.node('order-status').value='completed';
  f.node('place').onclick();
  assert.equal(f.requests.at(-1).headers['X-CSRF-Token'],'synthetic-csrf');
});
test('expired sessions redirect to sign-in before shop data requests',()=>{
  const f=fixture();f.requests[0].status=401;f.requests[0].onload();
  assert.deepEqual(f.redirects,['/login']);assert.equal(f.requests.length,1);
});
test('delegated catalog and administrator controls work without inline JavaScript',()=>{
  const f=fixture();f.ctx.post=()=>{};f.ctx.allProducts=[{id:1,name:'Rice',price:100}];
  const button={getAttribute:key=>key==='data-step'?'1':'1'};
  f.node('#products tbody').onclick({target:{closest:()=>button}});
  assert.equal(f.ctx.cartQuantities[1],1);
  f.node('#products tbody').onchange({target:{matches:()=>true,getAttribute:()=> '1',value:'2'}});
  assert.equal(f.ctx.cartQuantities[1],2);
  const cancelled=[];f.ctx.window.cancelOrder=id=>cancelled.push(id);
  const event={target:{closest:()=>({getAttribute:()=> '7'})}};
  f.ctx.currentRole='cashier';f.node('#orders tbody').onclick(event);assert.equal(cancelled.length,0);
  f.ctx.currentRole='admin';f.node('#orders tbody').onclick(event);assert.deepEqual(cancelled,['7']);
});
