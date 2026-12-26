import {confirmCartons} from '../helpers/confirm-cartons.ts';
import {memoryFileStore} from '../../src/core/storage/file-store.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupEarly } from '../helpers/purchase-early-fixture.ts';
import { approveFixtureOrder } from '../helpers/approval-cost-fixture.ts';
import { products, warehouses } from '../../src/modules/catalog/schema.ts';
import { postMoves } from '../../src/modules/inventory/api/ledger.ts';

for(const mode of ['wrong','legacy','race','cancel','po-change','order-change','post-plan'])test('Kho nhận trước và sau khi lập phiếu · '+mode,async()=>{
  const linked=true;
  const {db,call,cookies:c,client}=await setupEarly({files:memoryFileStore()});
  const sku='031106000', mgr=c.mgr!, emp=c.emp!;
  await db.insert(products).values({sku,name:'Cốc',unit:'cái',updatedAt:'2026-10-01'});
  await db.insert(warehouses).values({id:'receive',name:'Kho',kind:'stock'});
  await postMoves(db,'mgr',[{sku,warehouseId:'receive',qty:500,kind:'opening',refType:'opening',refId:'opening'}]);
  const q=await call('/quotes',emp,'POST',{type:'HRC',quoteNo:'HRC_P1',customer:'Khách P',vat:8,rows:[2810,100].map(qty=>({name:'Cốc',sku,unit:'cái',qty,price:10000}))});
  await call('/quotes/'+q.data.id+'/approve',mgr,'POST',{revision:1});
  const created=await call('/orders',mgr,'POST',{quoteId:q.data.id,warehouseId:'receive'});assert.equal(created.status,201,JSON.stringify(created.data));const order=created.data.id;
  await approveFixtureOrder({db,call},'/orders/'+order+'/status',mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});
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
 const wrong=()=>receive(300,id,crypto.randomUUID(),'Kho khác');
 const balance=async()=> (await client.query("select warehouse_id,qty from stock_balances order by warehouse_id")).rows;
 const before=await balance();
 const reject=async(res:Awaited<ReturnType<typeof wrong>>)=>{
   assert.equal(res.status,409,JSON.stringify(res.data));
   assert.equal(res.data.code,'EARLY_RECEIPT_SCOPE');
   assert.match(res.data.error,/điều chuyển/);
 };
 if(mode==='po-change'||mode==='order-change'){
   if(mode==='po-change')await client.query("update incoming_shipments set receiving_warehouse_id='other' where id='a1'");
   else await client.query("update sales_orders set warehouse_id='other'");
   await reject(await receive(300,id));
   await reject(await wrong());
   assert.deepEqual(await balance(),before);
   assert.equal((await read())[0].early.length,0);
   return;
 }
 if(mode==='wrong'){
   await reject(await wrong());
   assert.deepEqual(await balance(),before);
   assert.equal((await read())[0].early[0].qty,1300);
 }
 const [initial,other]=await Promise.all([receive(300,id),mode==='race'?wrong():null]);
 if(other)assert.equal(other.status,409);
 assert.equal(initial.status,201,JSON.stringify(initial.data));
 if(mode==='cancel'){
   assert.equal((await call('/supplier-receipts/'+initial.data.receiptId+'/cancel',mgr,'POST',{reason:'Hủy phiếu thử'})).status,200);
   await reject(await wrong());
   assert.deepEqual(await balance(),before);
   assert.equal((await read())[0].early[0].qty,1300);
   return;
 }
 const a=(await read())[0];
  const x=a.early[0];
  assert.equal(x.qty,1000);assert.equal(x.linked,linked);
  const part={orderLineId:first.id,source:'warehouse',sourceNote:'Chờ về · '+x.ticket+' · '+x.purchase,earlyId:x.id,earlyFingerprint:x.fingerprint,qty:1000};
  const save=(allocations:object[],cookie=mgr)=>call(path,cookie,'POST',{allocations,schedule:{plannedDate:'2030-01-15'},sendToWarehouse:true});
 const plan=()=>save([part]);
 const simulateLegacy=async()=>{await client.query("update stock_moves set warehouse_id='other' where kind='receipt'")};
 if(mode==='legacy'){
    await simulateLegacy();
    const frozen=await balance();
    const [stale,otherLine]=await read();
    assert.deepEqual(stale.early,[]);
    assert.match(stale.earlyWarning,/điều chuyển/);
    assert.equal(otherLine.earlyWarning,undefined);
    await reject(await plan());
    await reject(await receive(1000,id));
    await reject(await wrong());
    const after=(await call(path,mgr)).data;
    assert.equal(after.slips.length+after.schedules.length,0);
    assert.deepEqual(await balance(),frozen);
    return;
 }
 const result=await plan();
 assert.equal(result.status,201,JSON.stringify(result.data));
 await reject(await wrong());
 const intended=await receive(1000,id);
 assert.equal(intended.status,201,JSON.stringify(intended.data));
 const slip=(await call(path,mgr)).data.slips.find((s:any)=>s.planSource==='incoming');
  assert.equal((await call('/packing/'+slip.id+'/send',mgr,'POST',{})).status,200);
  const photo='data:image/jpeg;base64,'+Buffer.from([255,216,255,224,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]).toString('base64');
  const confirm=(warehouseId='receive')=>confirmCartons(call,'/packing/'+slip.id+'/confirm',c.kho,'POST',{warehouseId,photos:[photo],pickedCounts:{[slip.lines[0].id]:1000}});
 if(mode==='post-plan'){
   await simulateLegacy();
   const frozen=await balance();
   assert.equal((await confirm()).status,409);
   assert.deepEqual(await balance(),frozen);
 }else assert.equal((await confirm()).status,200);
});
