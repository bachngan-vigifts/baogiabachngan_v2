// AUDIT REPRO A: PO còn 8.000, hai nhân viên cùng xin 5.000 hàng giao trước.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setupEarly} from '../helpers/purchase-early-fixture.ts';
import {products} from '../../src/modules/catalog/schema.ts';
import {purchaseEarlyRequestAllocations as alloc} from '../../src/modules/suppliers/early-request-schema.ts';
const st=(r:any)=>r.status;
async function make(){const f=await setupEarly();await f.db.insert(products).values({sku:'031106000',name:'Ly',unit:'Cái',updatedAt:'2026-10-01T00:00:00Z'});return f;}
const body=(n:number)=>({clientKey:crypto.randomUUID(),pickupDate:'2026-10-24',scope:{supplierId:'a'},lines:[{sku:'031106000',quantity:n,sourceOrders:[{orderNo:'PO-a1',supplierOrderNo:'',quantity:n}]}]});
test('A1 tuần tự: hai phiếu nháp 5.000 trên PO-a1 (8.000)',async()=>{
 const f=await make();
 const r1=await f.call('/purchase-early-requests',f.cookies.mgr,'POST',body(5000));
 const r2=await f.call('/purchase-early-requests',f.cookies.sa,'POST',body(5000));
 const rows=await f.db.select().from(alloc).where(eq(alloc.purchaseLineId,'line-a1'));
 console.log('A1 draft statuses',st(r1),st(r2),'allocated on line-a1 =',rows.reduce((n,r)=>n+r.quantity,0));
 const s1=await f.call('/purchase-early-requests/'+r1.data.id+'/submit',f.cookies.mgr,'POST',{revision:r1.data.request.revision});
 const s2=r2.data.id?await f.call('/purchase-early-requests/'+r2.data.id+'/submit',f.cookies.sa,'POST',{revision:r2.data.request.revision}):{status:0,data:{}};
 const after=await f.db.select().from(alloc).where(eq(alloc.purchaseLineId,'line-a1'));
 console.log('A1 submit statuses',st(s1),st(s2),JSON.stringify(s2.data).slice(0,200),'allocated after submit =',after.reduce((n,r)=>n+r.quantity,0));
 const acc=[];for(const a of after){const line=a.requestLineId;acc.push(st(await f.call('/purchase-early-request-lines/'+line+'/manager-confirm',f.cookies.mgr,'POST',{supplierId:'a'})));}
 const fin=await f.db.select().from(alloc).where(eq(alloc.purchaseLineId,'line-a1'));
 console.log('A1 confirm statuses',acc,'accepted =',fin.filter(r=>r.status==='accepted').reduce((n,r)=>n+r.quantity,0));
 assert.ok(fin.filter(r=>r.status!=='rejected').reduce((n,r)=>n+r.quantity,0)<=8000,'PO-a1 bị cam kết vượt 8.000');
});
test('A2 đồng thời: hai phiếu 5.000 gửi cùng lúc',async()=>{
 const f=await make();
 const [r1,r2]=await Promise.all([f.call('/purchase-early-requests',f.cookies.mgr,'POST',{...body(5000),submit:true}),f.call('/purchase-early-requests',f.cookies.sa,'POST',{...body(5000),submit:true})]);
 const rows=await f.db.select().from(alloc).where(eq(alloc.purchaseLineId,'line-a1'));
 console.log('A2 statuses',st(r1),st(r2),'allocated =',rows.reduce((n,r)=>n+r.quantity,0));
 assert.ok(rows.reduce((n,r)=>n+r.quantity,0)<=8000,'PO-a1 bị cam kết vượt 8.000');
});
test('5 simultaneous drafts share one PO budget',async()=>{
 const f=await make();
 const replies=await Promise.all(Array.from({length:5},()=>f.call('/purchase-early-requests',f.cookies.mgr,'POST',body(2000))));
 assert.deepEqual(replies.map(st).sort(),[201,201,201,201,409]);
 const rows=await f.db.select().from(alloc).where(eq(alloc.purchaseLineId,'line-a1'));
 assert.equal(rows.reduce((sum,row)=>sum+row.quantity,0),8000);
});
test('legacy overcommit blocks new confirmations, including batch, and preserves pending rows',async()=>{
 const f=await make();
 const replies=[];
 for(const n of [5000,3000]){
   const r=await f.call('/purchase-early-requests',f.cookies.mgr,'POST',{...body(n),submit:true});
   assert.equal(r.status,201,JSON.stringify(r.data));replies.push(r.data.request.lines[0]);
 }
 await f.client.query("update incoming_shipment_lines set quantity=7000 where id='line-a1'");
 const rows=await f.db.select().from(alloc).where(eq(alloc.purchaseLineId,'line-a1'));
 for(const r of [
   await f.call('/purchase-early-request-lines/'+replies[0].id+'/manager-confirm',f.cookies.mgr,'POST',{supplierId:'a'}),
   await f.call('/purchase-early-requests/manager-confirm-batch',f.cookies.mgr,'POST',{allocationIds:rows.map(a=>a.id)})
 ]){
   assert.equal(r.status,409,JSON.stringify(r.data));
   assert.equal(r.data.code,'EARLY_CAPACITY_EXCEEDED');
 }
 assert.equal((await f.db.select().from(alloc)).filter(a=>a.status==='accepted').length,0);
});
