import {memoryFileStore} from '../../src/core/storage/file-store.ts';
import { supplierReceipts, receiptJobs } from '../../src/modules/suppliers/schema.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupEarly } from '../helpers/purchase-early-fixture.ts';
import { approveFixtureOrder } from '../helpers/approval-cost-fixture.ts';
import { products, warehouses } from '../../src/modules/catalog/schema.ts';
import { postMoves } from '../../src/modules/inventory/api/ledger.ts';

for (const mode of ["linked","legacy","receive","hold","otherPO","smallerRoom"]) test('Sourcing: receipt evidence on '+mode+' pickup',async()=>{
  const stale = ['hold','otherPO','smallerRoom'].includes(mode);
  const linked=mode==='linked';
  const {db,call,cookies:c,client}=await setupEarly({files:memoryFileStore()});
  const sku='031106000', mgr=c.mgr!, emp=c.emp!;
  await db.insert(products).values({sku,name:'Cốc',unit:'cái',updatedAt:'2026-10-01'});
  await db.insert(warehouses).values({id:'receive',name:'Kho',kind:'stock'});
  await postMoves(db,'mgr',[{sku,warehouseId:'receive',qty:stale?2564:500,kind:'opening',refType:'opening',refId:'opening'}]);
  const q=await call('/quotes',emp,'POST',{type:'HRC',quoteNo:'HRC_P1',customer:'Khách P',vat:8,rows:(stale?[2810]:[2810,100]).map(qty=>({name:'Cốc',sku,unit:'cái',qty,price:10000}))});
  await call('/quotes/'+q.data.id+'/approve',mgr,'POST',{revision:1});
  const created=await call('/orders',mgr,'POST',{quoteId:q.data.id,warehouseId:'receive'});assert.equal(created.status,201,JSON.stringify(created.data));const order=created.data.id;
  await approveFixtureOrder({db,call},'/orders/'+order+'/status',mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});
  // Duyệt là tự giữ tới khi giao (25/12/2026); kịch bản cũ bắt đầu khi đơn chưa giữ: huỷ giữ để đi tiếp đúng luồng lấy trước.
  if(stale)assert.equal((await call('/orders/'+order+'/holds/release',mgr,'POST',{reason:'Kiểm thử luồng lấy trước'})).status,200);
  await db.insert(warehouses).values({id:'other',name:'Kho khác',kind:'stock'});
  await postMoves(db,'mgr',[{sku,warehouseId:'other',qty:1,kind:'opening',refType:'opening',refId:'opening-other'}]);
  assert.equal((await call('/orders/'+order,mgr)).data.order.warehouseId,'receive');
  const path='/orders/'+order+'/packing';
  const read=async(cookie=mgr)=>(await call(path+'?early=1',cookie)).data.lines;
  const [first]=await read();
  const body={clientKey:'packing-early-001',pickupDate:'2026-10-24',lines:[{sku,quantity:1300}],...(linked?{packingLineId:first.id}:{})};
  const draft=await call('/purchase-early-requests',mgr,'POST',body);
  assert.equal(draft.status,201,JSON.stringify(draft.data));
  assert.deepEqual((await read())[0].early,[]);
  const sent=await call('/purchase-early-requests/'+draft.data.id+'/submit',mgr,'POST',{revision:draft.data.request.revision});
  assert.equal(sent.status,200,JSON.stringify(sent.data));
  assert.deepEqual((await read())[0].early,[]);
  const accepted=await call('/supplier-portal/early-requests/'+sent.data.request.lines[0].id+'/respond',c.ncc,'POST',{status:'accepted'});
  assert.equal(accepted.status,200);
 const receive=(goodQty:number,earlyRequestId?:string,clientKey:string=crypto.randomUUID(),warehouse='Kho')=>call('/purchase-orders/a1/receipts',mgr,'POST',{clientKey,earlyRequestId,createSapo:false,receivedDate:'2026-10-24',warehouse,lines:[{lineId:'line-a1',goodQty,damagedQty:0}]});
 const id=draft.data.id;

 if(stale){
   const [offer]=(await read())[0].quickPickups;
   const submit=(fingerprint:string,key=crypto.randomUUID())=>call('/purchase-orders/a1/receipts',mgr,'POST',{
     clientKey:key,quickPickup:{orderId:order,lineId:first.id,fingerprint},earlyRequestId:id,createSapo:true,
     receivedDate:'2026-10-24',warehouse:'Kho',lines:[{lineId:'line-a1',goodQty:300,damagedQty:0}]});
   const change=mode==='hold'
     ? await call('/orders/'+order+'/holds',mgr,'POST',{clientKey:crypto.randomUUID()})
     : await call('/orders/'+order+'/sourcing/allocations',mgr,'POST',{clientKey:crypto.randomUUID(),
         orderLineId:first.id,kind:'purchase',sourceLineId:'line-a2',qty:mode==='otherPO'?2810:100});
   assert.equal(change.status,201,JSON.stringify(change.data));
   const [current]=(await read())[0].quickPickups;
   assert.equal(!!current,mode==='smallerRoom');
   const refused=await submit(offer.fingerprint);
   assert.equal(refused.status,409,JSON.stringify(refused.data));
   assert.match(JSON.stringify(refused.data),/QUICK_PICKUP_CHANGED/);
   assert.equal((await db.select().from(supplierReceipts)).length,0);
   assert.equal((await db.select().from(receiptJobs)).length,0);
   if(current){
     const key=crypto.randomUUID();
     const saved=await submit(current.fingerprint,key);
     assert.equal(saved.status,201,JSON.stringify(saved.data));
     assert.equal((await submit(current.fingerprint,key)).data.receiptId,saved.data.receiptId);
     assert.equal((await db.select().from(receiptJobs)).length,1);
   }else{
     // A real warehouse receipt through the ordinary PXH path remains valid.
     const ordinary=await receive(300,id);
     assert.equal(ordinary.status,201,JSON.stringify(ordinary.data));
   }
   assert.equal((await db.select().from(supplierReceipts)).length,1);
   return;
 }
 if(mode==='receive'){
   assert.deepEqual((await read())[0].quickPickups,[], 'legacy duplicate SKU must be resolved first');
   const assign=await call('/orders/'+order+'/sourcing/allocations',mgr,'POST',{clientKey:crypto.randomUUID(),orderLineId:first.id,kind:'purchase',sourceLineId:'line-a1',qty:1300});
   assert.equal(assign.status,201,JSON.stringify(assign.data));
   const [a,b]=await read();
   assert.deepEqual(b.quickPickups,[]);
   assert.deepEqual(a.early,[], 'receipt does not offer another allocation');
   assert.deepEqual((await read(emp))[0].quickPickups,[]);
   const [offer]=a.quickPickups;
   assert.equal(offer.qty,1300);
   const quick=(fingerprint:string,lineId=first.id,key:string=crypto.randomUUID(),warehouse='Kho',cookie=mgr)=>
     call('/purchase-orders/a1/receipts',cookie,'POST',{clientKey:key,quickPickup:{orderId:order,lineId,fingerprint},
       earlyRequestId:id,createSapo:false,receivedDate:'2026-10-24',warehouse,lines:[{lineId:'line-a1',goodQty:300,damagedQty:0}]});
   assert.equal((await quick(offer.fingerprint,b.id)).status,409);
   assert.equal((await quick(offer.fingerprint,first.id,undefined,'Kho khác')).status,409);
   assert.ok((await quick(offer.fingerprint,first.id,undefined,'Kho',emp)).status>=400);
   const key=crypto.randomUUID();
   const saved=await quick(offer.fingerprint,first.id,key);
   assert.equal(saved.status,201,JSON.stringify(saved.data));
   assert.equal((await quick(offer.fingerprint,first.id,key)).data.receiptId,saved.data.receiptId);
   assert.equal((await quick(offer.fingerprint)).status,409);
   const [next]=(await read())[0].quickPickups;
   assert.equal(next.qty,1000);
   const results=await Promise.all([quick(next.fingerprint),quick(next.fingerprint)]);
   assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
   assert.equal((await read())[0].quickPickups[0].qty,700);
   return;
 }
 const initial=await receive(300,id);
 assert.equal(initial.status,201);
 const [a,b]=await read();
 const x=a.early[0];
 assert.equal(x.linked,linked);
 assert.equal(x.receivedQty,300);
 assert.equal(x.qty,1000);
 if(linked)assert.deepEqual(b.early,[]);
 assert.deepEqual((await read(emp))[0].early,[]);
  const part={orderLineId:first.id,source:'warehouse',sourceNote:'Chờ về · '+x.ticket+' · '+x.purchase,earlyId:x.id,earlyFingerprint:x.fingerprint,qty:1000};
  const save=(allocations:object[],cookie=mgr)=>call(path,cookie,'POST',{allocations,schedule:{plannedDate:'2030-01-15'},sendToWarehouse:true});
 const plan=()=>save([part]);

 assert.equal((await plan()).status,201);
 const progress=async(n:number)=>{
   assert.equal((await call(path,mgr)).data.stockAvailability[0].available,800);
   const [line,other]=await read();
   assert.deepEqual(line.pickupProgress,[{ticket:x.ticket,qty:1000,received:n}]);
   assert.equal(other.pickupProgress,undefined);
   assert.equal((await read(emp))[0].pickupProgress,undefined);
   assert.deepEqual(line.early,[]);
   const source=(await call('/orders/'+order+'/sourcing',mgr)).data.lines.find((l:{lineId:string})=>l.lineId===first.id);
   assert.equal(source.held,800); // 500 opening + 300 received before scheduling
   assert.equal(source.pending,1000);
   assert.equal(source.toAdd,1010); // 2810 - 800 held - 1000 planned
 };
 await progress(0);
 assert.equal((await plan()).status,409);
 const r=await receive(400,id);
 assert.equal(r.status,201);
 await progress(400);
 assert.equal((await call('/supplier-receipts/'+r.data.receiptId+'/cancel',mgr,'POST',{reason:'Hủy phiếu thử'})).status,200);
 await progress(0);
 assert.equal((await receive(1000,id)).status,201);
 await progress(1000);
});
