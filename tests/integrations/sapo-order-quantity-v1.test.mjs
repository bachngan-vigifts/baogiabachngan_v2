'use strict';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {run} from '../../scripts/sapo_order_quantity_from_crm_v1.js';

const line = (id, sku, quantity, price, discount_rate, tax_rate) => ({
  id, sku, variant_id:id, quantity, price, discount_rate, discount_value:0, tax_rate,
  discount_items:[{rate:discount_rate,value:0,amount:0}],
});
function draft() {
  return {id:101,location_id:42,customer_id:99,status:'draft',fulfillment_status:'unshipped',
    fulfillments:[], invoices:[],einvoice_status:'uncreated',
    order_line_items:[line(1,'SKU-A',3,10000,10,8),line(2,'SKU-B',4,20000,5,10)]};
}
const recompute = o => {
  o.total = 0;
  for (const l of o.order_line_items) {
    l.discount_amount = l.quantity*l.price*l.discount_rate/100;
    l.discount_items[0].amount = l.discount_amount;
    l.tax_amount = (l.quantity*l.price-l.discount_amount)*l.tax_rate/100;
    o.total += l.quantity*l.price-l.discount_amount+l.tax_amount;
  }
};
function fixture(t) {
  const stateDir=fs.mkdtempSync(path.join(os.tmpdir(),'sapo-qty-test-'));
  t.after(()=>fs.rmSync(stateDir,{force:true,recursive:true}));
  const ctx={order:draft(), log:[], results:[], items:[], sapoId:'101'};
  recompute(ctx.order);
  const reply=(b,status=200)=>new Response(JSON.stringify(b),{status});
  const fetchFn=async (url,o)=>{
    const route=url.split('/').pop();
    ctx.log.push([o.method,route]);
    if (route==='claim') {
      if(ctx.claimRefuse)return reply({},409);
      return reply({ok:true,...JSON.parse(o.body),sapo_order_id:ctx.sapoId,items:ctx.items});
    }
    if (route==='result') {
      if(ctx.resultFailure){ctx.resultFailure=false;throw Error('network');}
      if(ctx.resultStale)return reply({},409);
      const result=JSON.parse(o.body);ctx.results.push(result);return reply({ok:true,status:result.status});
    }
    if(route!=='101.json')return reply({},404);
    if(o.method==='GET') {
      if(ctx.readFailure){ctx.readFailure=false;throw Error('network');}
      return reply({order:ctx.order});
    }
    assert.equal(o.method,'PUT');
    const payload=JSON.parse(o.body).order;
    assert.equal(payload.id,101);
    ctx.order.order_line_items=payload.order_line_items;
    recompute(ctx.order);
    if(ctx.failReadAfterWrite)ctx.readFailure=true;
    if(ctx.timeoutAfterWrite){const e=Error('timeout');e.name='TimeoutError';throw e;}
    return reply({order:ctx.order});
  };
  const token=crypto.randomBytes(32).toString('hex');
  ctx.run=(id='req-1',a=5,b=4)=>{
    ctx.items=[{sku:'SKU-A',quantity:a},{sku:'SKU-B',quantity:b}];
    return run({request_id:id,crm_order_id:'crm-order'},{
      fetchFn,stateDir,crmOrigin:'http://127.0.0.1:1234',crmToken:token,readCookie:()=>'',sapoRoot:'https://example.invalid/admin',
    });
  };
  ctx.puts=()=>ctx.log.filter(([m])=>m==='PUT').length;
  return ctx;
}
test('one changed; decrease and change two; keep discounts and mixed VAT',async t=>{
  const f=fixture(t), same=structuredClone(f.order.order_line_items[1]);
  assert.equal((await f.run()).status,'updated');
  assert.deepEqual(f.order.order_line_items[1],same);
  assert.equal(f.order.total,132200);
  const r=await f.run('req-2',2,6);
  assert.deepEqual(r.items,[{sku:'SKU-A',quantity:2},{sku:'SKU-B',quantity:6}]);
  assert.equal(f.order.total,144840);
  assert.deepEqual(f.order.order_line_items.map(x=>[x.price,x.discount_rate,x.tax_rate]),[[10000,10,8],[20000,5,10]]);
  assert.equal(f.order.status,'draft');assert.equal(f.order.location_id,42);assert.equal(f.order.customer_id,99);
});
for(const [name,field] of Object.entries({
  confirmed:{status:'active'},cancelled:{status:'cancelled'},shipped:{fulfillment_status:'shipped'},invoice:{invoices:[{id:12}]},
}))test(name+' is blocked before PUT',async t=>{
  const f=fixture(t);Object.assign(f.order,field);
  const before=structuredClone(f.order);
  assert.equal((await f.run()).status,'failed');assert.equal(f.puts(),0);assert.deepEqual(f.order,before);
});
test('result network failure: rerun sends result only, then returns cached result',async t=>{
  const f=fixture(t);f.resultFailure=true;
  assert.equal((await f.run()).result_reported,false);
  const n=f.log.length;
  assert.equal((await f.run()).result_reported,true);
  assert.deepEqual(f.log.slice(n),[['POST','result']]);assert.equal(f.puts(),1);
  const n2=f.log.length;await f.run('req-1',100,200);assert.equal(f.log.length,n2);
  assert.equal(f.order.order_line_items[0].quantity,5);
});
test('timeout after successful PUT: use GET read-back',async t=>{
  const f=fixture(t);f.timeoutAfterWrite=true;
  const r=await f.run();assert.equal(r.status,'updated');assert.equal(r.items[0].quantity,5);assert.equal(f.puts(),1);
  assert.deepEqual(f.log.slice(-2),[['GET','101.json'],['POST','result']]);
});
test('timeout plus failed read: rerun only reads Sapo and posts result',async t=>{
  const f=fixture(t);f.timeoutAfterWrite=true;f.failReadAfterWrite=true;
  assert.equal((await f.run()).status,'verification_pending');assert.equal(f.results.length,0);
  const n=f.log.length;
  assert.equal((await f.run()).status,'updated');assert.deepEqual(f.log.slice(n),[['GET','101.json'],['POST','result']]);assert.equal(f.puts(),1);
});
test('CRM claim 409 stops before Sapo, result 409 does not retry',async t=>{
  const f=fixture(t);f.claimRefuse=true;
  await assert.rejects(f.run(),/409/);assert.deepEqual(f.log,[['POST','claim']]);
  f.claimRefuse=false;f.resultStale=true;
  assert.equal((await f.run('other')).result_reported,false);
  const n=f.log.length;await f.run('other');assert.equal(f.log.length,n);
});
test('wrong Sapo ID and wrong SKU do not write',async t=>{
  const f=fixture(t);f.sapoId='202';
  assert.equal((await f.run()).status,'failed');f.sapoId='101';f.order.order_line_items[1].sku='SKU-C';
  assert.match((await f.run('another')).message,/SKU/);assert.equal(f.puts(),0);
});
