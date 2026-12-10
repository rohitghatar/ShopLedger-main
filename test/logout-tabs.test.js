const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
function hub() {
  const tabs=[],channels=[];
  return function create(options={}) {
    const nodes=new Map(),requests=[],redirects=[],listeners={};
    function node(id){if(!nodes.has(id))nodes.set(id,{value:'',style:{},textContent:'',innerHTML:'',addEventListener:()=>{}});return nodes.get(id);}
    function on(name,fn){(listeners[name] || (listeners[name]=[])).push(fn);}
    function fire(name,event={}){(listeners[name] || []).forEach(fn=>fn(event));}
    const document={getElementById:node,querySelector:node,querySelectorAll:()=>[],addEventListener:on,
      visibilityState:'visible',documentElement:{style:{visibility:'visible'}}};
    const storage={setItem:(key,value)=>{
      if(options.blockStorage)throw new Error('Storage unavailable');
      tabs.forEach(other=>{if(other.listeners!==listeners)other.fire('storage',{key,newValue:value});});
    },removeItem:()=>{}};
    function Channel(){channels.push(this);this.postMessage=data=>channels.forEach(other=>{if(other!==this && other.onmessage)other.onmessage({data});});}
    const window={location:{assign:url=>redirects.push(url),replace:url=>redirects.push(url),reload:()=>redirects.push('reload')},
      addEventListener:on,localStorage:storage};
    if(options.channel)window.BroadcastChannel=Channel;
    function XMLHttpRequest(){this.open=(method,url)=>{this.url=url;};this.setRequestHeader=()=>{};this.send=()=>requests.push(this);}
    const ctx=vm.createContext({window,document,XMLHttpRequest});
    if(options.invoice) {
      node('.sheet').textContent='PRIVATE INVOICE';
      vm.runInContext(fs.readFileSync(path.join(__dirname,'../public/js/session.js'),'utf8')+'\n'+
        fs.readFileSync(path.join(__dirname,'../public/js/invoice.js'),'utf8'),ctx);
    } else vm.runInContext(require('../test-support/browser-source'),ctx);
    function respond(xhr,status,body){xhr.status=status;xhr.responseText=JSON.stringify(body);xhr.onload();}
    function auth(user='admin',token='csrf-old') {
      const xhr=requests.filter(item=>item.url==='/api/auth/session').at(-1);
      respond(xhr,200,{user:{username:user,role:user==='cashier'?'cashier':'admin'},csrfToken:token});
    }
    const result={ctx,node,requests,redirects,listeners,document,fire,auth,respond};tabs.push(result);
    return result;
  };
}
function privateData(tab) {
  tab.ctx.renderKhataTable([{id:1,name:'PRIVATE CUSTOMER',phone:'',type:'Retail',balance:1000}],[]);
  tab.ctx.allProducts=[{id:1,name:'Private catalog'}];tab.ctx.cartQuantities={1:1};
  tab.ctx.checkoutAttempt={id:'private-attempt'};tab.node('customer').value='Private customer input';
}
test('logout clears both tabs and late data responses cannot restore the previous screen',()=>{
  const create=hub(),a=create(),b=create();a.auth();b.auth();privateData(a);privateData(b);
  const oldCustomers=a.requests.find(item=>item.url==='/api/customers');
  b.ctx.post=(url,body,cb)=>cb(200,{ok:true});b.node('sign-out').onclick();
  for(const tab of [a,b]) {
    assert.deepEqual(tab.redirects,['/login']);
    assert.equal(tab.node('#customers-table tbody').innerHTML,'');
    assert.equal(tab.node('customer').value,'');
    assert.equal(tab.ctx.currentRole,'');assert.equal(tab.ctx.csrfToken,'');
    assert.equal(tab.ctx.allProducts.length,0);assert.equal(tab.ctx.checkoutAttempt,null);
    assert.equal(tab.document.documentElement.style.visibility,'hidden');
  }
  a.respond(oldCustomers,200,{customers:[{id:1,name:'PRIVATE CUSTOMER'}],settlements:[]});
  assert.equal(a.node('#customers-table tbody').innerHTML,'');
});
test('returning to a tab hides its data until an expired session is detected',()=>{
  const tab=hub()();tab.auth();privateData(tab);tab.fire('focus');
  assert.equal(tab.document.documentElement.style.visibility,'hidden');
  assert.equal(tab.requests.filter(item=>item.url==='/api/auth/session').length,2);
  tab.respond(tab.requests.at(-1),401,{error:'Sign in'});
  assert.deepEqual(tab.redirects,['/login']);assert.equal(tab.node('#customers-table tbody').innerHTML,'');
});
test('account switching clears old state and reloads cashier permissions with the new CSRF token',()=>{
  const tab=hub()();tab.auth();privateData(tab);
  const oldCustomers=tab.requests.find(item=>item.url==='/api/customers');
  tab.fire('focus');tab.auth('cashier','csrf-new');
  assert.equal(tab.ctx.currentRole,'cashier');assert.equal(tab.ctx.csrfToken,'csrf-new');
  assert.equal(tab.node('btn-record-settlement').disabled,true);
  assert.equal(tab.node('settlement-entry').hidden,true);
  assert.equal(tab.node('#customers-table tbody').innerHTML,'');
  assert.equal(tab.ctx.checkoutAttempt,null);
  tab.respond(oldCustomers,200,{customers:[{id:1,name:'OLD PRIVATE CUSTOMER'}],settlements:[]});
  assert.equal(tab.node('#customers-table tbody').innerHTML,'');
});
test('back/forward restoration revalidates without discarding a still-authorized unsent cart',()=>{
  const tab=hub()();tab.auth();tab.ctx.cartQuantities={1:2};
  tab.fire('pagehide',{persisted:true});
  assert.equal(tab.document.documentElement.style.visibility,'hidden');
  tab.fire('pageshow',{persisted:true});
  assert.equal(tab.requests.filter(item=>item.url==='/api/auth/session').length,2);
  tab.auth();
  assert.equal(tab.document.documentElement.style.visibility,'visible');
  assert.equal(tab.ctx.cartQuantities[1],2);
});
test('BroadcastChannel propagates logout when local storage is unavailable',()=>{
  const create=hub(),a=create({channel:true,blockStorage:true}),b=create({channel:true,blockStorage:true});
  a.auth();b.auth();privateData(a);
  b.ctx.post=(url,body,cb)=>cb(200,{ok:true});b.node('sign-out').onclick();
  assert.deepEqual(a.redirects,['/login']);assert.equal(a.node('#customers-table tbody').innerHTML,'');
});

test('an account-change event during revalidation cannot restore a stale identity',()=>{
  const create=hub(),a=create(),b=create();a.auth();b.auth();privateData(a);
  a.fire('focus');const oldCheck=a.requests.at(-1);
  b.ctx.window.ShopLedgerSession.announce('changed');
  assert.equal(a.node('#customers-table tbody').innerHTML,'');
  a.respond(oldCheck,200,{user:{username:'admin',role:'admin'},csrfToken:'csrf-old'});
  assert.equal(a.document.documentElement.style.visibility,'hidden');
  assert.equal(a.requests.filter(item=>item.url==='/api/auth/session').length,3);
  a.auth('cashier','csrf-new');
  assert.equal(a.ctx.currentRole,'cashier');
  assert.equal(a.document.documentElement.style.visibility,'visible');
});

test('open printable invoices are cleared when another tab signs out',()=>{
  const create=hub(),a=create(),invoice=create({invoice:true});a.auth();invoice.auth();
  assert.equal(invoice.node('.sheet').textContent,'PRIVATE INVOICE');
  a.ctx.post=(url,body,cb)=>cb(200,{ok:true});a.node('sign-out').onclick();
  assert.equal(invoice.node('.sheet').textContent,'');
  assert.deepEqual(invoice.redirects,['/login']);
});

test('an invoice reloads its content after an account switch',()=>{
  const invoice=hub()({invoice:true});invoice.auth();invoice.fire('focus');invoice.auth('cashier','new-session');
  assert.equal(invoice.node('.sheet').textContent,'');
  assert.deepEqual(invoice.redirects,['reload']);
});
