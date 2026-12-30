// PXH không được hứa vượt lượng còn về của một dòng đơn mua (audit 29/12/2026, kịch bản A).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setupEarly} from '../helpers/purchase-early-fixture.ts';
import {products,warehouses} from '../../src/modules/catalog/schema.ts';
import {warehouseSellers} from '../../src/modules/inventory/schema.ts';
import {postMoves} from '../../src/modules/inventory/api/ledger.ts';
import {incomingShipments} from '../../src/modules/suppliers/schema.ts';
import {purchaseEarlyRequestAllocations as alloc,purchaseEarlyRequestLines as reqLines,purchaseEarlyRequests as reqs} from '../../src/modules/suppliers/early-request-schema.ts';
const sku='031106000';
async function make(){const f=await setupEarly();await f.db.insert(products).values({sku,name:'Ly',unit:'Cái',updatedAt:'2026-10-01T00:00:00Z'});return f;}
const body=(n:number,extra:Record<string,unknown>={})=>({clientKey:crypto.randomUUID(),pickupDate:'2026-10-24',scope:{supplierId:'a'},lines:[{sku,quantity:n,sourceOrders:[{orderNo:'PO-a1',supplierOrderNo:'',quantity:n}]}],...extra});
const onA1=async(f:any)=>(await f.db.select({a:alloc,deletedAt:reqs.deletedAt}).from(alloc).innerJoin(reqLines,eq(reqLines.id,alloc.requestLineId)).innerJoin(reqs,eq(reqs.id,reqLines.requestId)).where(eq(alloc.purchaseLineId,'line-a1'))).filter((r:any)=>r.a.status!=='rejected'&&!r.deletedAt).reduce((n:number,r:any)=>n+r.a.quantity,0);
test('lần lượt: phiếu thứ hai chỉ còn 3.000; xoá nháp trả lại lượng',async()=>{
 const f=await make();
 const r1=await f.call('/purchase-early-requests',f.cookies.mgr,'POST',body(5000));assert.equal(r1.status,201);
 const r2=await f.call('/purchase-early-requests',f.cookies.sa,'POST',body(5000));
 assert.equal(r2.status,409,JSON.stringify(r2.data));assert.equal(r2.data.code,'EARLY_CAPACITY_EXCEEDED');assert.match(r2.data.error,/nháp 5000/);
 assert.equal((await f.call('/purchase-early-requests',f.cookies.sa,'POST',body(3000))).status,201);
 assert.equal((await f.call('/purchase-early-requests',f.cookies.sa,'POST',body(1))).status,409);
 assert.equal(await onA1(f),8000);
 // Sửa chính phiếu của mình không tự chặn bởi phần nó đang giữ.
 const put=await f.call('/purchase-early-requests/'+r1.data.id,f.cookies.mgr,'PUT',{...body(5000),clientKey:r1.data.request?.clientKey??body(5000).clientKey,revision:r1.data.request.revision});
 assert.ok([200,201].includes(put.status),JSON.stringify(put.data));
 assert.equal((await f.call('/purchase-early-requests/'+r1.data.id,f.cookies.mgr,'DELETE',{})).status,200);
 assert.equal((await f.call('/purchase-early-requests',f.cookies.sa,'POST',body(5000))).status,201);
 assert.equal(await onA1(f),8000);
});
test('đồng thời: hai phiếu 5.000 gửi cùng lúc, chỉ một phiếu được tạo',async()=>{
 const f=await make();
 const res=await Promise.all([f.call('/purchase-early-requests',f.cookies.mgr,'POST',body(5000,{submit:true})),f.call('/purchase-early-requests',f.cookies.sa,'POST',body(5000,{submit:true}))]);
 assert.deepEqual(res.map(r=>r.status).sort(),[201,409],JSON.stringify(res.map(r=>r.data)));
 assert.equal(await onA1(f),5000);
});
test('phiếu cũ đã xin vượt: chấp nhận phiếu thứ hai bị chặn, không tự sửa dữ liệu',async()=>{
 const f=await make();
 const r1=await f.call('/purchase-early-requests',f.cookies.mgr,'POST',body(5000,{submit:true}));assert.equal(r1.status,201);
 assert.equal((await f.call('/purchase-early-request-lines/'+r1.data.request.lines[0].id+'/manager-confirm',f.cookies.mgr,'POST',{supplierId:'a'})).status,200);
 // Dữ liệu cũ (trước bản sửa): phiếu thứ hai 5.000 cùng dòng PO.
 const now='2026-10-21T00:00:00Z';
 await f.db.insert(reqs).values({id:'legacy',ticketNumber:'PXH_LEGACY',clientKey:'legacy-key-1',payloadHash:'x',createdBy:'sa',createdAt:now,status:'submitted',pickupDate:'2026-10-24',scope:'{}',updatedAt:now});
 await f.db.insert(reqLines).values({id:'legacy-line',requestId:'legacy',lineNo:1,sku,name:'Ly',unit:'Cái',quantity:5000});
 await f.db.insert(alloc).values({id:'legacy-alloc',requestLineId:'legacy-line',purchaseLineId:'line-a1',supplierId:'a',quantity:5000,status:'pending'});
 const second=await f.call('/purchase-early-request-lines/legacy-line/manager-confirm',f.cookies.mgr,'POST',{supplierId:'a'});
 assert.equal(second.status,409,JSON.stringify(second.data));assert.equal(second.data.code,'EARLY_CAPACITY_EXCEEDED');
 const batch=await f.call('/purchase-early-requests/manager-confirm-batch',f.cookies.mgr,'POST',{allocationIds:['legacy-alloc']});
 assert.equal(batch.status,409);
 assert.equal((await f.db.select().from(alloc).where(eq(alloc.id,'legacy-alloc')))[0]!.status,'pending');
});
test('phần PXH đã tự nhận không chiếm thêm; phần còn lại vẫn được giữ',async()=>{
 const f=await make();
 await f.db.insert(warehouses).values({id:'receive',name:'KHO NHẬN',kind:'stock'});
 await f.db.insert(warehouseSellers).values({warehouseId:'receive',positionId:'warehouse'});await f.db.update(incomingShipments).set({warehouse:'KHO NHẬN'});
 await postMoves(f.db,'mgr',[{sku,warehouseId:'receive',qty:1,kind:'opening',refType:'opening',refId:'opening'}]);
 const r1=await f.call('/purchase-early-requests',f.cookies.mgr,'POST',body(5000,{submit:true}));
 assert.equal((await f.call('/purchase-early-request-lines/'+r1.data.request.lines[0].id+'/manager-confirm',f.cookies.mgr,'POST',{supplierId:'a'})).status,200);
 const got=await f.call('/purchase-orders/a1/receipts',f.cookies.kho,'POST',{clientKey:crypto.randomUUID(),earlyRequestId:r1.data.id,receivedDate:'2026-10-24',warehouse:'KHO NHẬN',lines:[{lineId:'line-a1',goodQty:2000,damagedQty:0}]});
 assert.equal(got.status,201,JSON.stringify(got.data));
 // Còn về 6.000; PXH1 còn mở 3.000 → phiếu mới tối đa 3.000.
 assert.equal((await f.call('/purchase-early-requests',f.cookies.sa,'POST',body(3001))).status,409);
 assert.equal((await f.call('/purchase-early-requests',f.cookies.sa,'POST',body(3000))).status,201);
});

const st=(r:any)=>r.status;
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
