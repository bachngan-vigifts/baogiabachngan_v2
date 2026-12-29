import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {eq,sql} from 'drizzle-orm';
import {setup} from '../helpers/pos-fixture.ts';
import {quotations} from '../../src/modules/quotes/schema.ts';
import {customerPayments,paymentSchedules,salesContracts,salesOrderLines,salesOrders} from '../../src/modules/sales/schema.ts';

for(const route of ['orders','contracts'])for(const vatFirst of [true,false]){
 test(route+' hai tab cùng phiên bản, ưu tiên '+(vatFirst?'VAT':'chứng từ'),{skip:!process.env.TEST_PG_URL},async()=>{
  const f=await setup();
  const q=await f.call('/quotes',f.mgr,'POST',{type:'B2B',quoteNo:'VAT-FIRST',vat:8,customer:'Khách thử',customerTaxCode:'0312345679',
   paymentTerms:{depositRate:50,balanceTerm:'5'},rows:[{name:'Bộ',qty:30,price:900000,discount:10,printFee:85000,taxRate:8}]});
  assert.equal(q.status,201);
  const path='/quotes/'+q.data.id;
  const quote=(await f.call(path,f.mgr)).data;
  assert.equal(quote.approvalStatus,'approved');
  const data=quote.data;
  data.vat=data.vatChoice=10;
  Object.assign(data.rows[0],{taxRate:10,vatFrom8:true});
  const save=()=>f.call(path,f.mgr,'PUT',{revision:quote.revision,data});
  const link=()=>f.call('/'+route,f.mgr,'POST',{quoteId:q.data.id,warehouseId:'pos-wh',legalEntity:'BN',depositRate:50,paymentDays:5,pushSapo:false});
  const requests:ReturnType<typeof save>[]=[];
  await f.db.transaction(async tx=>{
   await tx.select().from(quotations).where(eq(quotations.id,q.data.id)).for('update');
   // Queue the two actual requests at the row lock in a known order.
   for(const send of (vatFirst?[save,link]:[link,save])){
    requests.push(send());
    const deadline=Date.now()+15000;
    for(;;){
     const waiting=await tx.select({pid:sql<number>`pid`}).from(sql`pg_locks`)
       .where(sql`not granted and pid in (select pid from pg_locks where relation='staff_quotations'::regclass and database=(select oid from pg_database where datname=current_database()))`);
     if(new Set(waiting.map(x=>x.pid)).size>=requests.length)break;
     assert.ok(Date.now()<deadline,'Không thấy yêu cầu chờ khóa');
     await sleep(20);
    }
   }
  });
  const [first,second]=await Promise.all(requests);
  assert.equal(first!.status,vatFirst?200:201,JSON.stringify(first!.data.error));
  assert.equal(second!.status,409,JSON.stringify(second!.data.error));
  const saved=(await f.call(path,f.mgr)).data;
  assert.equal(saved.data.rows[0].taxRate,vatFirst?10:8);
  if(vatFirst){
   for(const table of [salesOrders,salesContracts,salesOrderLines,paymentSchedules,customerPayments])
    assert.deepEqual(await f.db.select().from(table),[]);
   assert.equal((await link()).status,201);
  }
  const orders=await f.db.select().from(salesOrders);
  assert.equal(orders.length,1);
  assert.equal(orders[0]!.total,vatFirst?29535000:28998000);
  assert.deepEqual((await f.db.select().from(salesOrderLines)).map(l=>l.taxRate),[vatFirst?10:8]);
  assert.deepEqual((await f.db.select().from(salesContracts)).map(k=>k.value),route==='contracts'?[orders[0]!.total]:[]);
  assert.deepEqual((await f.db.select().from(paymentSchedules)).map(p=>p.amount),Array(2).fill(vatFirst?14767500:14499000));
  assert.deepEqual(await f.db.select().from(customerPayments),[]);
  if(vatFirst){
   // A separate synthetic receipt, never inferred from the previous notes.
   const orderId=orders[0]!.id, now=new Date().toISOString();
   await f.db.insert(customerPayments).values({id:crypto.randomUUID(),orderId,amount:14499000,
     createdBy:'mgr',paidAt:now,createdAt:now,reference:'fixture-only'});
   const view=(await f.call('/orders/'+orderId,f.mgr)).data.receivable;
   assert.equal(view.balance,15036000);
   assert.equal(view.deposit-view.depositPaid,268500);
   const old=structuredClone(saved.data);
   old.rows[0].taxRate=8;
   assert.equal((await f.call(path,f.mgr,'PUT',{revision:saved.revision,data:old})).data.code,'QUOTE_VAT_LINKED');
   assert.deepEqual((await f.call('/orders/'+orderId,f.mgr)).data.receivable,view);
   assert.equal((await f.db.select().from(customerPayments)).length,1);
  }
 });
}
