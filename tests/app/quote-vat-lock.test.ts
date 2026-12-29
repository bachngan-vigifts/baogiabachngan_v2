import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setup} from '../helpers/pos-fixture.ts';
import {customerPayments,paymentSchedules,salesContracts,salesOrderLines,salesOrders} from '../../src/modules/sales/schema.ts';
import {quoteRevisions} from '../../src/modules/quotes/schema.ts';

for(const route of ['orders','contracts'])for(const mode of ['swap','lower']){
 test(route+' khóa VAT từng dòng trùng SKU '+mode,async()=>{
  const f=await setup();
  const rows=[8,10].map((taxRate,i)=>({name:'Ly',sku:'LY',unit:'cái',qty:1,price:100000*(i+1),taxRate}));
  const q=await f.call('/quotes',f.mgr,'POST',{type:'B2B',quoteNo:'VAT-'+route+mode,vat:8,customer:'Khách thử',customerTaxCode:'0312345679',paymentTerms:{depositRate:50,balanceTerm:'5'},rows});
  assert.equal(q.status,201);
  const path='/quotes/'+q.data.id;
  const read=async()=>(await f.call(path,f.mgr)).data;
  const original=await read();
  const created=await f.call('/'+route,f.mgr,'POST',{quoteId:q.data.id,warehouseId:'pos-wh',legalEntity:'BN',depositRate:50,paymentDays:5,pushSapo:false});
  assert.equal(created.status,201,JSON.stringify(created.data.error));
  const id=created.data.orderId||created.data.id;
  const snapshot=async()=>({
    order:(await f.db.select().from(salesOrders).where(eq(salesOrders.id,id)))[0]!,
    lines:await f.db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId,id)).orderBy(salesOrderLines.id),
    plans:await f.db.select().from(paymentSchedules).where(eq(paymentSchedules.orderId,id)).orderBy(paymentSchedules.id),
    receipts:await f.db.select().from(customerPayments).where(eq(customerPayments.orderId,id)),
    contract:await f.db.select().from(salesContracts).where(eq(salesContracts.orderId,id)),
    history:await f.db.select().from(quoteRevisions).where(eq(quoteRevisions.quoteId,q.data.id)).orderBy(quoteRevisions.revision)
  });
  const before=await snapshot();
  assert.equal(before.order.total,328000);
  const put=(data:any)=>f.call(path,f.mgr,'PUT',{revision:original.revision,data});
  const block=async(edit:(r:any[])=>void)=>{
    const data=structuredClone(original.data);
    edit(data.rows);
    const saved=await put(data);
    assert.equal(saved.status,409,'HTTP '+saved.status+' tổng '+(await snapshot()).order.total);
    assert.equal(saved.data.code,'QUOTE_VAT_LINKED');
  };
  if(mode==='swap') await block(r=>{r[0].taxRate=10;r[1].taxRate=8;});
  else await block(r=>{r[0].taxRate=5;});
  for(const rate of [0,5,8])await block(r=>{r[1].taxRate=rate;});
  await block(r=>{r.reverse();r[1].taxRate=0;});
  await block(r=>{r.push({...r[0]});});
  await block(r=>{r.pop();});
  await block(r=>{r[0].qty=3;r.pop();});
  await block(r=>{r[0].price=200000;r[1].price=100000;});
  assert.deepEqual(await snapshot(),before);
  const reordered=structuredClone(original.data);
  reordered.rows.reverse();
  reordered.notes='Giao trong giờ hành chính';
  const saved=await put(reordered);
  assert.equal(saved.status,200,JSON.stringify(saved.data.error));
  assert.equal((await put(original.data)).status,409);
  const after=await snapshot();
  assert.equal(after.order.total,328000);
  assert.equal(after.order.tax,28000);
  assert.equal(after.history.length,before.history.length+1);
  assert.equal((await read()).data.notes,reordered.notes);
  assert.deepEqual(after.lines.map(l=>[l.id,l.amount,l.taxRate]),before.lines.map(l=>[l.id,l.amount,l.taxRate]));
  assert.deepEqual(after.plans.map(p=>[p.id,p.amount]),before.plans.map(p=>[p.id,p.amount]));
  assert.deepEqual(after.receipts,[]);
 });
}
