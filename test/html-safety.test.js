const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const payload='<img src=x onerror="globalThis.injected=1">';
function fixture() {
  const nodes=new Map();
  function node(id){if(!nodes.has(id))nodes.set(id,{value:'',style:{},textContent:'',innerHTML:''});return nodes.get(id);}
  const document={getElementById:node,querySelector:node,querySelectorAll:()=>[]};
  function XMLHttpRequest(){this.open=()=>{};this.send=()=>{};}
  const ctx=vm.createContext({document,window:{},XMLHttpRequest});
  vm.runInContext(require('../test-support/browser-source'),ctx);
  return {ctx,node};
}
function safe(html) {assert.equal(html.includes('<img'),false);assert.ok(html.includes('&lt;img'));assert.equal(/\sonclick=|\sonchange=/.test(html),false);}

test('catalog, cart and inventory render product strings as text',()=>{
  const {ctx,node}=fixture();
  ctx.allProducts=[{id:payload,sku:payload,name:payload,category:payload,unit:payload,hsn:payload,gstPercent:payload,price:10,stock:payload,reserved:payload,sellable:3}];
  ctx.renderCatalogTable();safe(node('#products tbody').innerHTML);
  ctx.renderInventoryAuditTable();safe(node('#inventory-audit-table tbody').innerHTML);
  ctx.cartQuantities={[payload]:1};ctx.post=()=>{};ctx.updateCartPreview();safe(node('cart-items-list').innerHTML);
});
test('orders and reconciliation escape names, status, IDs and coupon text',()=>{
  const {ctx,node}=fixture();
  ctx.get=(url,cb)=>cb([{id:payload,date:payload,customer:payload,items:[{name:payload,qty:payload}],paymentMode:payload,status:payload,coupon:payload}],200);
  ctx.loadOrders();safe(node('#orders tbody').innerHTML);
  ctx.get=(url,cb)=>cb({rows:[{orderId:payload,date:payload,customer:payload,coupon:payload,matched:true}],mismatchCount:0,totalChecked:1},200);
  ctx.loadGstReconciliation();safe(node('#recon-table tbody').innerHTML);
});
test('customer options, ledger and settlement notes escape supplied text',()=>{
  const {ctx,node}=fixture();
  const customers=[{id:payload,name:payload,phone:payload,type:payload,gstin:payload,totalSettled:payload}];
  const settlements=[{customerName:payload,date:payload,mode:payload,note:payload}];
  ctx.get=(url,cb)=>cb({customers,settlements},200);
  ctx.loadCustomersDropdown();
  safe(node('customer-select').innerHTML);safe(node('settle-customer').innerHTML);
  safe(node('#customers-table tbody').innerHTML);safe(node('settlements-list').innerHTML);
});
test('printable invoices escape order IDs and quantities and use an external print handler',()=>{
  const invoice=require('../lib/invoice');
  const order={id:payload,customer:payload,items:[{name:payload,price:10,qty:1,hsn:'1006'}],total:10.5};
  const html=invoice.render(order);safe(html);
  assert.match(html,/src="\/js\/invoice.js"/);
});

test('customer ledger distinguishes zero, invalid and default credit limits',()=>{
  const {ctx,node}=fixture();
  ctx.renderKhataTable([{id:1,name:'Zero',creditLimit:0},{id:2,name:'Invalid',creditLimit:null},
    {id:3,name:'Default',creditLimit:5000}],[]);
  const rows=node('#customers-table tbody').innerHTML.match(/<tr>[\s\S]*?<\/tr>/g);
  const limits=rows.map(row=>row.match(/<td class="r">([\s\S]*?)<\/td>/)[1]);
  assert.deepEqual(limits,['₹0.00','<span class="err">Invalid limit</span>','₹5000.00']);
});
