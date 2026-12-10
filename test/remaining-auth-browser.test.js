const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const passwords=require('../lib/passwords');
const auth=require('../lib/auth');
const {webcrypto}=require('node:crypto');
const source=require('../test-support/browser-source');
function browser() {
  const nodes=new Map(),requests=[];
  function node(id){if(!nodes.has(id))nodes.set(id,{value:'',style:{},textContent:'',innerHTML:''});return nodes.get(id);}
  const document={getElementById:node,querySelector:node,querySelectorAll:()=>[],documentElement:{style:{}}};
  const window={crypto:webcrypto,location:{assign:()=>{},replace:()=>{}}};
  function XMLHttpRequest(){this.open=(method,url)=>{this.method=method;this.url=url;};this.setRequestHeader=()=>{};this.send=body=>{this.body=body;requests.push(this);};}
  const ctx=vm.createContext({window,document,XMLHttpRequest});vm.runInContext(source,ctx);
  const initial=requests[0];initial.status=200;initial.responseText=JSON.stringify({user:{username:'synthetic-admin',role:'admin'},csrfToken:'synthetic-csrf'});initial.onload();
  ctx.allProducts=[{id:1,name:'Rice',price:100}];return {ctx,node,requests};
}
test('an old pricing response cannot replace the newer cart total',()=>{
  const f=browser(),pending=[];f.ctx.post=(url,body,cb)=>pending.push({body,cb});
  f.ctx.cartQuantities={1:1};f.ctx.updateCartPreview();
  f.ctx.cartQuantities={1:2};f.ctx.updateCartPreview();
  pending[1].cb(200,{totals:{subtotal:200,discount:0,tax:10,total:210}});
  assert.equal(f.node('preview-total').textContent,'₹210.00');
  pending[0].cb(200,{totals:{subtotal:100,discount:0,tax:5,total:105}});
  assert.equal(f.ctx.cartQuantities[1],2);assert.equal(f.node('preview-total').textContent,'\u20b9210.00');
});
test('a pricing response after Clear cannot restore an amount on an empty bill',()=>{
  const f=browser(),pending=[];f.ctx.post=(url,body,cb)=>pending.push(cb);
  f.ctx.cartQuantities={1:1};f.ctx.updateCartPreview();f.node('clear-cart').onclick();
  assert.equal(f.node('preview-total').textContent,'₹0.00');
  pending[0](200,{totals:{subtotal:100,discount:0,tax:5,total:105}});
  assert.equal(Object.keys(f.ctx.cartQuantities).length,0);assert.equal(f.node('preview-total').textContent,'\u20b90.00');
});
test('out-of-order order history responses preserve the selected filter',()=>{
  const f=browser(),pending=[];f.ctx.get=(url,cb)=>pending.push({url,cb});
  f.node('orders-search').value='A';f.ctx.loadOrders();f.node('orders-search').value='B';f.ctx.loadOrders();
  pending[1].cb([{id:2,customer:'B',date:'01/01/2026',items:[],total:1}],200);
  pending[0].cb([{id:1,customer:'A',date:'01/01/2026',items:[],total:1}],200);
  assert.equal(f.node('orders-search').value,'B');assert.ok(f.node('#orders tbody').innerHTML.includes('<strong>B</strong>'));
});
test('malformed HTTP 201 checkout responses preserve cart and retry identity',()=>{
  const f=browser();f.ctx.cartQuantities={1:1};f.node('payment-mode').value='cash';f.node('order-status').value='completed';
  f.node('place').onclick();
  const first=f.requests.find(item=>item.method==='POST' && item.url==='/api/orders');const requestId=JSON.parse(first.body).requestId;
  first.status=201;first.responseText='{';first.onload();
  assert.equal(f.ctx.checkoutAttempt.id,requestId);assert.equal(Object.keys(f.ctx.cartQuantities).length,1);
  assert.equal(f.node('msg').className,'err');
  assert.match(f.node('msg').textContent,/confirm/);
  f.ctx.cartQuantities={1:1};f.node('place').onclick();
  const retry=f.requests.filter(item=>item.method==='POST' && item.url==='/api/orders').at(-1);
  assert.equal(JSON.parse(retry.body).requestId,requestId);
});
function request(username,password) {
  const headers={host:'127.0.0.1:3138','content-type':'application/json'};
  return {method:'POST',path:'/api/auth/login',ip:'127.0.0.1',secure:false,headers,body:{username,password},
    get:name=>headers[name.toLowerCase()],is:type=>type==='application/json'};
}
function response() {
  const result={statusCode:200,headers:{}};
  result.status=code=>{result.statusCode=code;return result;};result.setHeader=(name,value)=>{result.headers[name]=value;};
  result.json=body=>{result.body=body;return result;};return result;
}
const hashes=Promise.all([passwords.hash('Synthetic admin password separate'),passwords.hash('Known synthetic cashier password')]);
async function access() {
  const [adminHash,cashierHash]=await hashes;
  return auth.create({getUsers:()=>[{username:'admin',role:'admin',passwordHash:adminHash},{username:'cashier',role:'cashier',passwordHash:cashierHash}]});
}
async function login(instance,username,password) {
  const res=response();await instance.login(request(username,password),res,error=>{throw error;});return res;
}
test('known cashier sign-in does not erase administrator guessing history',async()=>{
  const instance=await access();
  for(let i=0;i<4;i++)assert.equal((await login(instance,'admin','wrong')).statusCode,401);
  assert.equal((await login(instance,'cashier','Known synthetic cashier password')).statusCode,200);
  assert.equal((await login(instance,'admin','wrong')).statusCode,401);
  assert.equal((await login(instance,'admin','wrong')).statusCode,429);
});
test('administrator guessing is bounded across source addresses',async()=>{
  const instance=await access();
  for(let i=0;i<6;i++) {
    const req=request('admin','wrong');req.ip='192.0.2.'+i;const res=response();
    await instance.login(req,res,error=>{throw error;});assert.equal(res.statusCode,i<5?401:429);
  }
});
test('control: five uninterrupted failed sign-ins are throttled',async()=>{
  const instance=await access();for(let i=0;i<5;i++)assert.equal((await login(instance,'admin','wrong')).statusCode,401);
  assert.equal((await login(instance,'admin','wrong')).statusCode,429);
});

test('legacy object settlement notes cannot break receipt rendering',()=>{
  const f=browser();assert.doesNotThrow(()=>f.ctx.renderKhataTable([], [{id:1,customerName:'Legacy',amount:1,date:'01/01/2026',mode:'upi',note:{toString:null,valueOf:null}}]));
  assert.ok(f.node('settlements-list').innerHTML.includes('Legacy'));
});

test('checkout confirms only a positive integer ID and finite numeric total',()=>{
  for (const body of [null, [], {}, {id:0,total:1}, {id:1.5,total:1}, {id:1,total:'1'}, {id:1,total:null}, {id:1,total:-1}]) {
    const f=browser();f.ctx.cartQuantities={1:1};f.node('payment-mode').value='cash';f.node('order-status').value='completed';
    f.node('place').onclick();const req=f.requests.find(item=>item.url==='/api/orders');
    const requestId=JSON.parse(req.body).requestId;
    req.status=201;req.responseText=JSON.stringify(body);req.onload();
    assert.equal(f.ctx.checkoutAttempt.id,requestId);assert.equal(f.ctx.cartQuantities[1],1);
    assert.equal(f.node('msg').className,'err');
  }
});

test('a superseded history error cannot erase newer matching results',()=>{
  const f=browser(),pending=[];f.ctx.get=(url,cb)=>pending.push(cb);
  f.node('orders-search').value='A';f.ctx.loadOrders();f.node('orders-search').value='B';f.ctx.loadOrders();
  pending[1]([{id:2,customer:'B',date:'01/01/2026',items:[],total:1}],200);
  pending[0]({error:'Old filter error'},400);
  assert.ok(f.node('#orders tbody').innerHTML.includes('<strong>B</strong>'));
  assert.equal(f.node('orders-filter-msg').textContent,'');
});

test('throttle expires after its fixed window while successful logins alone do not consume failures',async()=>{
  const [adminHash,cashierHash]=await hashes;let clock=1000;
  const instance=auth.create({now:()=>clock,getUsers:()=>[{username:'admin',role:'admin',passwordHash:adminHash},{username:'cashier',role:'cashier',passwordHash:cashierHash}]});
  for(let i=0;i<6;i++)assert.equal((await login(instance,'cashier','Known synthetic cashier password')).statusCode,200);
  for(let i=0;i<5;i++)assert.equal((await login(instance,'admin','wrong')).statusCode,401);
  assert.equal((await login(instance,'admin','Synthetic admin password separate')).statusCode,429);
  clock+=15*60*1000;
  assert.equal((await login(instance,'admin','Synthetic admin password separate')).statusCode,200);
});

test('reconciliation explains subtotal and line mismatches even when total delta is zero',()=>{
  const f=browser();
  f.ctx.get=(url,cb)=>cb({totalChecked:1,mismatchCount:1,totalDelta:0,rows:[{
    orderId:1,date:'01/01/2026',customer:'Customer',matched:false,delta:0,
    ledgerSubtotal:200,ledgerDiscount:100,ledgerTax:5,ledgerTotal:105,
    invoiceDiscount:0,invoiceTax:5,invoiceTotal:105,
    subtotalDelta:-100,discountDelta:-100,taxDelta:0,
    lineConsistencyMatched:false,lineVariances:{gross:0,discount:0.01,taxable:0,tax:0,net:-0.01,'<img src=x>':99}
  }]},200);
  f.ctx.loadGstReconciliation();const html=f.node('#recon-table tbody').innerHTML;
  assert.match(html,/Subtotal.*-.*100\.00/);assert.match(html,/Discount.*-.*100\.00/);
  assert.match(html,/Line discount.*0\.01/);assert.match(html,/Line net.*-.*0\.01/);
  assert.ok(!html.includes('<img'));
});
