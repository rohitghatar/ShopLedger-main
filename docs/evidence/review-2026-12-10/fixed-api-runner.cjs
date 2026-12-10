const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'fixed-runtime');
const store=require(path.join(root,'lib/store'));
const passwords=require(path.join(root,'lib/passwords'));
let db,writes;
function reset(){db={products:[{id:1,sku:'RICE',name:'Rice',category:'Staples',hsn:'1006',price:100,stock:10,reserved:0}],
  customers:[{id:1,name:'Synthetic',openingBalance:0,totalBilled:1000,totalSettled:0,creditLimit:5000}],
  orders:[],settlements:[],auditLog:[],nextOrderId:1,nextSettlementId:1};writes=0;}
store.read=()=>structuredClone(db);store.write=value=>{db=structuredClone(value);writes++;};
test('fixed HTTP boundaries reject malformed data and retain normal billing/payment retries',async()=>{
  const password='Synthetic verification only';const passwordHash=await passwords.hash(password);
  const app=require(path.join(root,'server')).createApp({auth:{getUsers:()=>[{username:'admin',role:'admin',passwordHash}]}});
  const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+server.address().port,results=[];
  try{
    const login=await fetch(base+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'admin',password})});
    assert.equal(login.status,200);const session=await login.json();
    const headers={cookie:login.headers.get('set-cookie').split(';')[0],'x-csrf-token':session.csrfToken,'content-type':'application/json'};
    async function request(route,body){const response=await fetch(base+route,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,body:await response.json()};}
    const item={items:[{id:1,qty:1}]},poison={toString:null,valueOf:null};
    const cases=[
      ['/api/orders',{},400],['/api/orders',{items:[null]},400],['/api/orders',{items:[{id:1,qty:0}]},400],
      ['/api/pricing/preview',{items:[{id:1,qty:1.5}]},400],['/api/pricing/preview',{items:[{id:999,qty:1}]},400],
      ['/api/orders',{...item,paymentMode:{}},400],['/api/orders?from=2026-02-31',undefined,400],['/api/orders/999',undefined,404],
      ['/api/products?search[]=Rice',undefined,400],['/api/products?search[value]=Rice',undefined,400],['/api/products?category[]=Staples',undefined,400],
      ['/api/pricing/preview',{...item,coupon:poison},400],['/api/orders',{...item,coupon:poison},400],
      ...[poison,999,'not-a-number',[1]].map(customerId=>['/api/orders',{...item,customerId},400]),
      ...[123,{},'crypto'].map(mode=>['/api/customers/1/settle',{amount:10,mode},400]),
      ['/api/customers/1/settle',{amount:10,note:poison},400],['/api/customers/1/settle',{amount:1e308},400]
    ];
    for(const [route,body,status] of cases){reset();const before=JSON.stringify(db);const result=await request(route,body);assert.equal(result.status,status,route);assert.equal(JSON.stringify(db),before);assert.equal(writes,0);results.push({route,status,unchanged:true});}
    reset();
    const malformed=await fetch(base+'/api/orders',{method:'POST',headers,body:'{"items":'});assert.equal(malformed.status,400);
    const large=await request('/api/orders',{extra:'x'.repeat(110000)});assert.equal(large.status,413);
    const bill={...item,customerId:1,paymentMode:'khata',requestId:'fixed-checkout'};
    const preview=await request('/api/pricing/preview',bill),first=await request('/api/orders',bill),retry=await request('/api/orders',bill);
    assert.equal(first.status,201);assert.equal(retry.body.id,first.body.id);assert.equal(first.body.total,preview.body.totals.total);assert.equal(writes,1);assert.equal(db.products[0].stock,9);
    const payment={amount:10,mode:'neft',note:'Synthetic receipt',requestId:'fixed-payment'};
    const paid=await request('/api/customers/1/settle',payment),repaid=await request('/api/customers/1/settle',payment);
    assert.equal(paid.status,201);assert.equal(repaid.body.settlement.id,paid.body.settlement.id);assert.equal(writes,2);assert.equal(db.settlements.length,1);
    assert.equal((await request('/api/orders/'+first.body.id+'/cancel',{})).status,200);
    assert.equal(db.products[0].stock,10);assert.equal(db.customers[0].totalBilled,1000);assert.equal(writes,3);
    assert.equal((await request('/api/orders/'+first.body.id+'/cancel',{})).status,400);assert.equal(writes,3);
    assert.equal((await request('/api/products')).status,200);
    fs.writeFileSync(path.join(__dirname,'fixed-api-results.json'),JSON.stringify({cases:results,malformedJson:400,oversizedBody:413,checkoutRetry:true,settlementRetry:true,cancellation:true},null,2));
    console.log(`${results.length} rejection cases plus normal preview/checkout/retry/settlement/cancellation passed`);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
