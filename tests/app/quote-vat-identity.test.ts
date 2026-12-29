import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setup} from '../helpers/pos-fixture.ts';
import {salesOrderLines,salesOrders,paymentSchedules,salesContracts} from '../../src/modules/sales/schema.ts';

for(const route of ['orders','contracts']){
 test(route+' 218.000đ trùng SKU và giá, khóa VAT theo dòng logo và ngày giao', async()=>{
  const f=await setup();
  for(const identical of [false,true]){
   const rows=[8,10].map((taxRate,i)=>({name:'Ly',sku:'LY',unit:'cái',qty:1,price:100000,taxRate,
    printDescription:i&&!identical?'Logo B':'Logo A',deliveryDate:i&&!identical?'2027-01-01':'2026-12-31'}));
   const q=await f.call('/quotes',f.mgr,'POST',{type:'B2B',quoteNo:'VAT-ID-'+Number(identical),vat:8,customer:'Khách thử',customerTaxCode:'0312345679',rows});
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
    contract:await f.db.select().from(salesContracts).where(eq(salesContracts.orderId,id))
   });
   const before=await snapshot();
   assert.equal(before.order.total,218000);
   const put=(quote:any)=>f.call(path,f.mgr,'PUT',{revision:quote.revision,data:quote.data});
   const block=async(edit:(a:any,b:any)=>void)=>{
    const copy=structuredClone(original);
    const [a,b]=copy.data.rows;
    a.taxRate=10;b.taxRate=8;
    edit(a,b);
    const result=await put(copy);
    assert.equal(result.status,409,'HTTP '+result.status+' tổng '+(await snapshot()).order.total);
    assert.equal(result.data.code,'QUOTE_VAT_LINKED');
   };
   await block(()=>{});
   await block((a,b)=>{[a.printDescription,b.printDescription]=[b.printDescription,a.printDescription];[a.deliveryDate,b.deliveryDate]=[b.deliveryDate,a.deliveryDate];});
   await block((a,b)=>{delete a.id;delete b.id;});
   if(!identical)await block((a,b)=>{[a.id,b.id]=[b.id,a.id];});
   await block((a,b)=>{a.id=b.id;});
   await block((a,b)=>{a.id=crypto.randomUUID();b.id=crypto.randomUUID();});
   assert.deepEqual(await snapshot(),before);
   const copy=structuredClone(original);
   copy.data.rows.reverse();
   copy.data.rows[0].productStatus='Đang sản xuất';
   copy.data.notes='Giao trong giờ hành chính';
   const saved=await put(copy);
   assert.equal(saved.status,200,JSON.stringify(saved.data.error));
   const reopened=await read();
   for(const doc of [saved.data,reopened]){
    assert.deepEqual(doc.data.rows.map((r:any)=>[r.id,r.taxRate,r.printDescription,r.deliveryDate]),
      copy.data.rows.map((r:any)=>[r.id,r.taxRate,r.printDescription,r.deliveryDate]));
   }
   const after=await snapshot();
   assert.deepEqual(after.lines.map(l=>[l.id,l.taxRate]),before.lines.map(l=>[l.id,l.taxRate]));
   assert.equal(after.order.total,218000);
   reopened.data.rows[0].taxRate=8;
   reopened.data.rows[1].taxRate=10;
   assert.equal((await put(reopened)).status,409);
   const legacy=await read();
   for(const r of legacy.data.rows)delete r.id;
   legacy.data.notes='Giữ đúng mẫu đã duyệt';
   assert.equal((await put(legacy)).status,200);
   assert.deepEqual((await read()).data.rows.map((r:any)=>r.id),copy.data.rows.map((r:any)=>r.id));
  }
 });
}
