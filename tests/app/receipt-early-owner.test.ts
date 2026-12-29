import {memoryFileStore} from '../../src/core/storage/file-store.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupEarly } from '../helpers/purchase-early-fixture.ts';
import { approveFixtureOrder } from '../helpers/approval-cost-fixture.ts';
import { products, warehouses } from '../../src/modules/catalog/schema.ts';
import { postMoves } from '../../src/modules/inventory/api/ledger.ts';

for(const mode of ['before','after','race','concurrent','typed','partial']) test('Đóng gói từ phiếu NCC đồng ý: '+mode,async()=>{
  const {db,call,cookies:c,client}=await setupEarly({files:memoryFileStore()});
  const sku='031106000', mgr=c.mgr!, emp=c.emp!;
  await db.insert(products).values({sku,name:'Cốc',unit:'cái',updatedAt:'2026-10-01'});
  await db.insert(warehouses).values({id:'receive',name:'Kho',kind:'stock'});
  await postMoves(db,'mgr',[{sku,warehouseId:'receive',qty:1510,kind:'opening',refType:'opening',refId:'opening'}]);
  const q=await call('/quotes',emp,'POST',{type:'HRC',quoteNo:'HRC_P1',customer:'Khách P',vat:8,rows:[2810,9000].map(qty=>({name:'Cốc',sku,unit:'cái',qty,price:10000}))});
  await call('/quotes/'+q.data.id+'/approve',mgr,'POST',{revision:1});
  const order=(await call('/orders',emp,'POST',{quoteId:q.data.id,warehouseId:'receive'})).data.id;
  await approveFixtureOrder({db,call},'/orders/'+order+'/status',mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});
  const path='/orders/'+order+'/packing';
  const read=async(cookie=mgr)=>(await call(path+'?early=1',cookie)).data.lines;
  const [first,second]=await read();
  const body={clientKey:'packing-early-001',pickupDate:'2026-10-24',...(mode==='typed'?{lines:[{sku,quantity:1300,orderLineId:first.id}]}:{lines:[{sku,quantity:1300}],packingLineId:first.id})};
  const draft=await call('/purchase-early-requests',mgr,'POST',body);
  assert.equal(draft.status,201,JSON.stringify(draft.data));
  assert.deepEqual((await read())[0].early,[]);
  const sent=await call('/purchase-early-requests/'+draft.data.id+'/submit',mgr,'POST',{revision:draft.data.request.revision});
  assert.equal(sent.status,200,JSON.stringify(sent.data));
  assert.deepEqual((await read())[0].early,[]);
  const accepted=await call('/supplier-portal/early-requests/'+sent.data.request.lines[0].id+'/respond',c.ncc,'POST',{status:'accepted'});
  assert.equal(accepted.status,200,JSON.stringify(accepted.data));


  const q2=await call('/quotes',emp,'POST',{type:'HRC',quoteNo:'HRC_P2',customer:'Khách B',vat:8,rows:[{name:'Cốc',sku,unit:'cái',qty:9000,price:10000}]});
  await call('/quotes/'+q2.data.id+'/approve',mgr,'POST',{revision:1});
  const other=(await call('/orders',emp,'POST',{quoteId:q2.data.id,warehouseId:'receive'})).data.id;
  await approveFixtureOrder({db,call},'/orders/'+other+'/status',mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});
  const ol=(await call('/orders/'+other+'/packing',mgr)).data.lines[0];
  const reserve=await call('/orders/'+other+'/sourcing/allocations',mgr,'POST',{clientKey:crypto.randomUUID(),kind:'purchase',orderLineId:ol.id,sourceLineId:'line-a1',qty:6700});
  assert.equal(reserve.status,201,JSON.stringify(reserve.data));
  const free=async()=> (await call('/orders/'+order+'/sourcing',mgr)).data.candidates.find((x:any)=>x.sourceLineId==='line-a1')?.free??0;
  assert.equal(await free(),0);
  if(mode==='after'){
    const x=(await read())[0].early[0];
    const r=await call(path,mgr,'POST',{schedule:{plannedDate:'2030-01-15'},allocations:[{orderLineId:first.id,source:'warehouse',sourceNote:'Chờ về · '+x.ticket+' · '+x.purchase,earlyId:x.id,earlyFingerprint:x.fingerprint,qty:1300}]});
    assert.equal(r.status,201,JSON.stringify(r.data));
  }
  const claim={clientKey:crypto.randomUUID(),createSapo:false,receivedDate:'2026-10-24',warehouse:'Kho',earlyRequestId:draft.data.id,lines:[{lineId:'line-a1',goodQty:1300,damagedQty:0}]};
  const receive=()=>call('/purchase-orders/a1/receipts',mgr,'POST',claim);
  if(mode==='partial'){
    const partial=await call('/purchase-orders/a1/receipts',mgr,'POST',{...claim,clientKey:crypto.randomUUID(),lines:[{...claim.lines[0],goodQty:300}]});
    assert.equal(partial.status,201,JSON.stringify(partial.data));
    assert.equal((await call('/orders/'+order+'/sourcing',mgr)).data.lines[0].held,1810);
    assert.equal(await free(),0);
    claim.lines[0]!.goodQty=1000;
  }
  if(mode==='concurrent'){
   const extra=()=>call('/orders/'+other+'/sourcing/allocations',mgr,'POST',{clientKey:crypto.randomUUID(),kind:'purchase',orderLineId:ol.id,sourceLineId:'line-a1',qty:1300});
   const [u,v]=await Promise.all([receive(),extra()]);
   assert.equal(u.status,201);assert.equal(v.status,409);assert.equal(await free(),0);return;
  }
  const r=await receive();if(mode==='race'){
   const again=await Promise.all([receive(),receive()]);assert.ok(again.every(a=>a.data.receiptId===r.data.receiptId));
  }
  assert.equal(r.status,201,JSON.stringify(r.data));
  const rows=(await client.query<{qty:number;fulfilled_qty:number}>('select qty,fulfilled_qty from order_line_sources')).rows;
  const extra=await call('/orders/'+other+'/sourcing/allocations',mgr,'POST',{clientKey:crypto.randomUUID(),kind:'purchase',orderLineId:ol.id,sourceLineId:'line-a1',qty:1300});
  assert.equal(extra.status,409);
  assert.equal(await free(),0);
  if(mode!=='after')assert.equal((await call('/orders/'+order+'/sourcing',mgr)).data.lines[0].held,2810);
  assert.equal(Number(rows[0]!.fulfilled_qty),0);
});
