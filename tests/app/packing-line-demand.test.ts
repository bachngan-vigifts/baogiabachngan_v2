import {memoryFileStore} from '../../src/core/storage/file-store.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupEarly } from '../helpers/purchase-early-fixture.ts';
import { approveFixtureOrder } from '../helpers/approval-cost-fixture.ts';
import { products, warehouses } from '../../src/modules/catalog/schema.ts';
import { postMoves } from '../../src/modules/inventory/api/ledger.ts';

for(const mode of ['allocation-first','packing-first','exact-fit','reload','race','holds','release'] as const) test('PO-a2 và PXH từ PO-a1 cùng một dòng bán: '+mode,async()=>{
  const linked=true;
  const {db,call,cookies:c,client}=await setupEarly({files:memoryFileStore()});
  const sku='031106000', mgr=c.mgr!, emp=c.emp!;
  await db.insert(products).values({sku,name:'Cốc',unit:'cái',updatedAt:'2026-10-01'});
  await db.insert(warehouses).values({id:'receive',name:'Kho',kind:'stock'});
  await postMoves(db,'mgr',[{sku,warehouseId:'receive',qty:2564,kind:'opening',refType:'opening',refId:'opening'}]);
  const q=await call('/quotes',emp,'POST',{type:'HRC',quoteNo:'HRC_P1',customer:'Khách P',vat:8,rows:[2810,100].map(qty=>({name:'Cốc',sku,unit:'cái',qty,price:10000}))});
  await call('/quotes/'+q.data.id+'/approve',mgr,'POST',{revision:1});
  const order=(await call('/orders',emp,'POST',{quoteId:q.data.id})).data.id;
  await approveFixtureOrder({db,call},'/orders/'+order+'/status',mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});
  // Bind the ticket to its actual receiving warehouse at creation.
  if(mode==='holds')await client.query("update sales_orders set warehouse_id='receive',hold_mode='capped',holds_stock=true where id=$1",[order]);
  const path='/orders/'+order+'/packing';
  const read=async(cookie=mgr)=>(await call(path+'?early=1',cookie)).data.lines;
  const [first,second]=await read();
  const body={clientKey:'packing-early-001',pickupDate:'2026-10-24',lines:[{sku,quantity:1300}],...(linked?{packingLineId:first.id}:{})};
  const draft=await call('/purchase-early-requests',mgr,'POST',body);
  assert.equal(draft.status,201,JSON.stringify(draft.data));
  assert.deepEqual((await read())[0].early,[]);
  const sent=await call('/purchase-early-requests/'+draft.data.id+'/submit',mgr,'POST',{revision:draft.data.request.revision});
  assert.equal(sent.status,200,JSON.stringify(sent.data));
  assert.deepEqual((await read())[0].early,[]);
  const accepted=await call('/supplier-portal/early-requests/'+sent.data.request.lines[0].id+'/respond',c.ncc,'POST',{status:'accepted'});
  assert.equal(accepted.status,200);
  const [a,b]=await read();
  assert.equal(a.early.length,1);
  assert.equal(b.early.length,linked?0:1);
  assert.deepEqual((await read(emp))[0].early,[]);
  const x=a.early[0];
  assert.equal(x.qty,1300);assert.equal(x.linked,linked);
  const part={orderLineId:first.id,source:'warehouse',sourceNote:'Chờ về · '+x.ticket+' · '+x.purchase,earlyId:x.id,earlyFingerprint:x.fingerprint,qty:1300};
  const save=(allocations:object[],cookie=mgr)=>call(path,cookie,'POST',{allocations,schedule:{plannedDate:'2030-01-15'},sendToWarehouse:true});
 const allocate=()=>call('/orders/'+order+'/sourcing/allocations',mgr,'POST',{clientKey:crypto.randomUUID(),kind:'purchase',orderLineId:first.id,sourceLineId:'line-a2',qty:mode==='exact-fit'?1510:2810});
 const coverage=async()=> (await call('/orders/'+order+'/sourcing',mgr)).data.lines.find((l:any)=>l.lineId===first.id);
 const plan=()=>save([part]);
 let left,right;
 if(mode==='holds'){
   const hold=()=>call('/orders/'+order+'/holds',mgr,'POST',{clientKey:crypto.randomUUID()});
   const h=await hold();
   assert.equal(h.status,201,JSON.stringify(h.data));
   const held=(await coverage()).held;
   assert.equal(held,2564);
   assert.equal((await read())[0].sourceRoom,2810-held);
   assert.equal((await plan()).status,409);
   assert.equal((await call('/orders/'+order+'/holds/release',mgr,'POST',{reason:'Đổi nguồn hàng'})).status,200);
   assert.equal((await plan()).status,201);
   assert.equal((await hold()).status,201);
   assert.equal((await coverage()).held,1510);
   return;
 }
 if(mode==='release'){
   assert.equal((await allocate()).status,201);
   const data=(await call('/orders/'+order+'/sourcing',mgr)).data;
   assert.equal((await read())[0].packRoom,0);
   assert.equal((await plan()).status,409);
   const r=await call('/orders/'+order+'/sourcing/allocations/'+data.allocations[0].id+'/release',mgr,'POST',{reason:'Đổi nguồn hàng'});
   assert.equal(r.status,200,JSON.stringify(r.data));
   assert.equal((await plan()).status,201);
   assert.equal((await coverage()).pending,1300);
   return;
 }
 if(mode==='race'){
   const both=await Promise.all([allocate(),plan()]);
   const t=await coverage();
   assert.deepEqual(both.map(r=>r.status).sort(),[201,409]);
   assert.ok(t.pending<=t.remaining);
   return;
 }
 if(mode==='reload'){
   assert.equal((await allocate()).status,201);
   const fresh=(await read())[0].early.find((a:{id:string})=>a.id===x.id);
   assert.equal(fresh,undefined);
   assert.equal((await coverage()).pending,2810);
   return;
 }
 if(mode==='packing-first'){left=await plan();right=await allocate();}
 else {left=await allocate();right=await plan();}
 const t=await coverage(), view=(await call(path,mgr)).data;
 assert.equal(left.status,201);
 assert.equal(right.status,mode==='exact-fit'?201:409);
 assert.equal(t.pending,mode==='packing-first'?1300:2810);
 if(mode==='allocation-first'){assert.deepEqual(view.slips,[]);assert.deepEqual(view.schedules,[]);}
});

import { fixture, ok } from '../helpers/warehouse-lifecycle-fixture.ts';
import { revertSourceReceipt } from '../../src/modules/suppliers/api/source-allocation.ts';

test('Không mở lại nguồn đã nhận khi phiếu đóng gói đã sử dụng phần giữ tương ứng',async()=>{
  const f=await fixture(), c=f.cookies, root='/orders/'+f.order.id;
  ok(await f.call(root+'/sourcing/allocations',c.emp,'POST',{clientKey:crypto.randomUUID(),orderLineId:f.lines[0]!.id,kind:'purchase',sourceLineId:'line-a1',qty:2}),201);
  const receipt=ok(await f.call('/purchase-orders/a1/receipts',c.kho,'POST',{clientKey:crypto.randomUUID(),warehouse:'KHO VIGIFTS',receivedDate:'2026-10-24',lines:[{lineId:'line-a1',goodQty:2,damagedQty:0}]}),201);
  await f.pack(0);
  await assert.rejects(f.db.transaction(tx=>revertSourceReceipt(tx as any,'receipt:'+receipt.receiptId,'mgr')),/trùng nguồn/);
  const view=ok(await f.call(root+'/sourcing',c.emp));
  assert.equal(view.lines[0].held,2);
  assert.equal(view.lines[0].pending,0);
  assert.equal(view.lines[0].toAdd,0);
});
