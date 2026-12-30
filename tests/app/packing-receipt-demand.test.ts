import {confirmCartons} from '../helpers/confirm-cartons.ts';
import {purchaseUsage} from '../../src/modules/suppliers/api/packing-early-budget.ts';
import {memoryFileStore} from '../../src/core/storage/file-store.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupEarly } from '../helpers/purchase-early-fixture.ts';
import { approveFixtureOrder } from '../helpers/approval-cost-fixture.ts';
import { products, warehouses } from '../../src/modules/catalog/schema.ts';
import { postMoves } from '../../src/modules/inventory/api/ledger.ts';

for(const mode of ['full','partial','race','release','reverse','multiple','wrong-store','replacement'] as const) test('PO-a1 ordinary receipt with active PXH: '+mode,async()=>{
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
 const plan=()=>save([part]);
 assert.equal((await plan()).status,201);
 const receive=(goodQty:number,earlyRequestId?:string,clientKey:string=crypto.randomUUID(),warehouse='Kho')=>call('/purchase-orders/a1/receipts',mgr,'POST',{clientKey,earlyRequestId,createSapo:false,receivedDate:'2026-10-24',warehouse,lines:[{lineId:'line-a1',goodQty,damagedQty:0}]});
 const slip=(await call(path,mgr)).data.slips.find((s:any)=>s.planSource==='incoming');
  assert.equal((await call('/packing/'+slip.id+'/send',mgr,'POST',{})).status,200);
  const photo='data:image/jpeg;base64,'+Buffer.from([255,216,255,224,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]).toString('base64');
  const confirm=(warehouseId='receive')=>confirmCartons(call,'/packing/'+slip.id+'/confirm',c.kho,'POST',{warehouseId,photos:[photo],pickedCounts:{[slip.lines[0].id]:1300}});
  const blocked=await confirm();
  assert.equal(blocked.data.code,'EARLY_RECEIPT_REQUIRED',JSON.stringify(blocked.data));
  const balance=async()=>Number((await client.query<{qty:number}>("select qty from stock_balances where warehouse_id='receive'")).rows[0]?.qty);
 const id=draft.data.id;
 const usage=async()=> (await purchaseUsage(db,['line-a1'])).get('line-a1');
 const reject=async(qty:number,request?:string)=>{
   const prev=await balance(), used=await usage();
   const r=await receive(qty,request);
   assert.equal(r.status,409,JSON.stringify(r.data));
   assert.equal(r.data.code,'EARLY_RECEIPT_RESERVED');
   assert.equal(await balance(),prev);
   assert.equal(await usage(),used);
 };
 if(mode==='release'){
   assert.equal((await call('/packing/'+slip.id+'/cancel',mgr,'POST',{})).status,200);
   // Cancelling packing alone leaves the accepted early request reserved.
   await reject(8000);
   const removed=await call('/purchase-early-requests/'+id,mgr,'DELETE',{});
   assert.equal(removed.status,200,JSON.stringify(removed.data));
   assert.equal((await receive(8000)).status,201);
   assert.equal(await balance(),10564);
   assert.equal(await usage(),8000);
   return;
 }
 if(mode==='multiple'){
   const another=await call('/purchase-early-requests',mgr,'POST',{...body,clientKey:'second-early-001',pickupDate:'2026-10-25'});
   const submitted=await call('/purchase-early-requests/'+another.data.id+'/submit',mgr,'POST',{revision:another.data.request.revision});
   assert.equal((await call('/supplier-portal/early-requests/'+submitted.data.request.lines[0].id+'/respond',c.ncc,'POST',{status:'accepted'})).status,200);
   const y=(await read())[0].early[0];
   assert.equal((await call(path,mgr,'POST',{allocations:[{...part,earlyId:y.id,earlyFingerprint:y.fingerprint,sourceNote:'Chờ về · '+y.ticket+' · '+y.purchase}]})).status,201);
   await reject(5401);
   assert.equal((await receive(5400)).status,201);
   assert.equal((await receive(1300,another.data.id)).status,201);
   assert.equal((await confirm()).status,409);
   assert.equal(await usage(),8000);
 }else if(mode==='race'){
   const both=await Promise.all([receive(3351),receive(3351)]);
   assert.deepEqual(both.map(r=>r.status).sort(),[201,409]);
   assert.equal(both.find(r=>r.status===409)!.data.code,'EARLY_RECEIPT_RESERVED');
   assert.equal(await balance(),5915);
   assert.equal((await receive(3349)).status,201);
 }else{
   await reject(8000);
   if(mode==='wrong-store'){
     await db.insert(warehouses).values({id:'other',name:'Kho khác',kind:'stock'});
     await client.query("update incoming_shipments set receiving_warehouse_id='receive' where id='a1'");
     const r=await receive(1300,id,crypto.randomUUID(),'Kho khác');
     assert.equal(r.status,409);
     assert.equal(r.data.code,'EARLY_RECEIPT_SCOPE');
   }
   if(mode==='partial'||mode==='reverse'){
     const first=await receive(300,id);
     assert.equal(first.status,201);
     await reject(6701);
     if(mode==='reverse'){
       assert.equal((await call('/supplier-receipts/'+first.data.receiptId+'/cancel',mgr,'POST',{reason:'Huỷ nhận mẫu'})).status,200);
       assert.equal(await balance(),2564);
       await reject(6701);
     }
   }
   const key=crypto.randomUUID();
   const saved=await receive(6700,undefined,key);
   assert.equal(saved.status,201,JSON.stringify(saved.data));
   assert.equal((await receive(6700,undefined,key)).data.receiptId,saved.data.receiptId);
 }
 assert.equal(await usage(),8000);
 assert.equal((await confirm()).status,409);
 const r=await receive(mode==='partial'?1000:1300,id);
 assert.equal(r.status,201,JSON.stringify(r.data));
 assert.equal(await usage(),8000);
 assert.equal(await balance(),10564);
 const previewReturn=async()=>{
   const revision=(await call('/purchase-orders/a1',mgr)).data.revision;
   const body={revision,clientKey:crypto.randomUUID(),mode:'replacement',receiptId:r.data.receiptId,returnedDate:'2026-10-24',reason:'Nhận bù từ phiếu xin hàng',lines:[{lineId:'line-a1',quantity:300}]};
   const preview=await call('/purchase-orders/a1/returns/preview',mgr,'POST',body);
   return {preview,body};
 };
 if(mode==='replacement'){
   const {preview,body}=await previewReturn();
   assert.equal(preview.status,200,JSON.stringify(preview.data));
   const posted=await call('/purchase-orders/a1/returns',mgr,'POST',{...body,previewToken:preview.data.previewToken,confirm:true,confirmation:preview.data.confirmation});
   assert.equal(posted.status,201,JSON.stringify(posted.data));
   assert.equal(await balance(),10264);
   await reject(300);
   assert.equal((await confirm()).status,409);
   assert.equal((await receive(300,id)).status,201);
 }
 assert.equal((await confirm()).status,200);
 if(mode==='replacement')assert.equal((await previewReturn()).preview.status,409);
 assert.equal((await confirm()).status,409);
 assert.equal(await balance(),9264);
});
