import {reservedBySku} from '../../src/modules/sales/api/pos-store.ts';
import {slipSources} from '../../src/modules/sales/packing-links.ts';
import {confirmCartons} from '../helpers/confirm-cartons.ts';
import {memoryFileStore} from '../../src/core/storage/file-store.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupEarly } from '../helpers/purchase-early-fixture.ts';
import { approveFixtureOrder } from '../helpers/approval-cost-fixture.ts';
import { products, warehouses } from '../../src/modules/catalog/schema.ts';
import { postMoves } from '../../src/modules/inventory/api/ledger.ts';

for(const mode of ['before packing','handoff', 'đúng dòng','chọn lại phiếu cũ','cùng nguồn vượt hạn mức','cùng nguồn vừa đủ']) test('Đóng gói từ phiếu NCC đồng ý: '+mode,async()=>{
  const before=mode==='before packing',handoff=mode==='handoff'||before;
  const linked=mode!=='chọn lại phiếu cũ', batch=mode.startsWith('cùng nguồn');
  const {db,call,cookies:c,client}=await setupEarly({files:memoryFileStore()});
  const sku='031106000', mgr=c.mgr!, emp=c.emp!;
  await db.insert(products).values({sku,name:'Cốc',unit:'cái',updatedAt:'2026-10-01'});
  await db.insert(warehouses).values({id:'receive',name:'Kho',kind:'stock'});
  await postMoves(db,'mgr',[{sku,warehouseId:'receive',qty:handoff?1510:2564,kind:'opening',refType:'opening',refId:'opening'}]);
  const q=await call('/quotes',emp,'POST',{type:'HRC',quoteNo:'HRC_P1',customer:'Khách P',vat:8,rows:[2810,batch||before?9000:100].map(qty=>({name:'Cốc',sku,unit:'cái',qty,price:10000}))});
  await call('/quotes/'+q.data.id+'/approve',mgr,'POST',{revision:1});
  const order=(await call('/orders',emp,'POST',{quoteId:q.data.id,...(handoff?{warehouseId:'receive'}:{})})).data.id;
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
  assert.equal(accepted.status,200,JSON.stringify(accepted.data));
  if(before){
    const assign=(qty:number)=>call('/orders/'+order+'/sourcing/allocations',mgr,'POST',{clientKey:crypto.randomUUID(),kind:'purchase',
      orderLineId:second.id,sourceLineId:'line-a1',qty});
    const reserved=await assign(6700);
    assert.equal(reserved.status,201,JSON.stringify(reserved.data));
    const input={clientKey:crypto.randomUUID(),createSapo:false,receivedDate:'2026-10-24',warehouse:'Kho',earlyRequestId:draft.data.id,
      lines:[{lineId:'line-a1',goodQty:1300,damagedQty:0}]};
    const receive=()=>call('/purchase-orders/a1/receipts',mgr,'POST',input);
    const [a,b]=await Promise.all([receive(),receive()]);
    assert.deepEqual([a.status,b.status].sort(),[200,201]);
    assert.equal(b.data.receiptId,a.data.receiptId,JSON.stringify(b.data));
    const held=async()=> (await call('/orders/'+order+'/sourcing',mgr)).data.lines.map((l:{held:number})=>l.held);
    assert.deepEqual(await held(),[2810,0]);
    assert.equal((await assign(1300)).status,409);
    const cancel=await call('/supplier-receipts/'+a.data.receiptId+'/cancel',mgr,'POST',{reason:'Đảo nhận kiểm thử'});
    assert.equal(cancel.status,200,JSON.stringify(cancel.data));
    assert.deepEqual(await held(),[1510,0]);
    assert.equal((await assign(1300)).status,409);
    return;
  }
  if(batch){
    const secondDraft=await call('/purchase-early-requests',mgr,'POST',{...body,clientKey:'packing-early-002',pickupDate:'2026-10-25'});
    const submitted=await call('/purchase-early-requests/'+secondDraft.data.id+'/submit',mgr,'POST',{revision:secondDraft.data.request.revision});
    assert.equal((await call('/supplier-portal/early-requests/'+submitted.data.request.lines[0].id+'/respond',c.ncc,'POST',{status:'accepted'})).status,200);
    const over=mode.endsWith('vượt hạn mức');
    const reserve=await call('/orders/'+order+'/sourcing/allocations',mgr,'POST',{clientKey:crypto.randomUUID(),kind:'purchase',
      orderLineId:second.id,sourceLineId:'line-a1',qty:over?6700:5400});
    if(over){
      assert.equal(reserve.status,409);
      assert.equal(reserve.data.code,'SOURCE_OVER_CAPACITY');
      // Reproduce historic overcommit after the new guard blocks creation.
      const valid=await call('/orders/'+order+'/sourcing/allocations',mgr,'POST',{clientKey:crypto.randomUUID(),kind:'purchase',
        orderLineId:second.id,sourceLineId:'line-a1',qty:5400});
      assert.equal(valid.status,201);
      await client.query("update order_line_sources set qty=6700 where source_line_id='line-a1'");
    }else assert.equal(reserve.status,201);
    const choices=(await read())[0].early;
    assert.equal(choices.length,2);
    type Line={ticket:string;purchase:string;id:string;fingerprint:string;qty:number;selectableTogether:boolean};
    assert.ok(choices.every((x:Line)=>x.selectableTogether===!over));
    const plan=(items:Line[])=>call(path,mgr,'POST',{allocations:items.map(x=>({orderLineId:first.id,source:'warehouse',
      sourceNote:'Chờ về · '+x.ticket+' · '+x.purchase,earlyId:x.id,earlyFingerprint:x.fingerprint,qty:x.qty})),schedule:{plannedDate:'2030-01-15'}});
    const both=await plan(choices);
    if(over){
      assert.equal(both.status,409);
      assert.equal(both.data.code,'SOURCE_OVER_CAPACITY');
      const untouched=(await call(path,mgr)).data;
      assert.deepEqual(untouched.slips,[]);
      assert.deepEqual(untouched.schedules,[]);
      const tabs=await Promise.all([plan([choices[0]]),plan([choices[1]])]);
      assert.deepEqual(tabs.map(t=>t.status).sort(),[201,409]);
    }else assert.equal(both.status,201);
    const replay=await plan(choices);
    assert.equal(replay.status,400); // 2600 exceeds the unpacked balance before source validation
    assert.match(replay.data.error,over?/chỉ còn 1510 /:/chỉ còn 210 /);
    const after=(await call(path,mgr)).data;
    assert.equal(after.slips.length,over?1:2);
    assert.equal(after.schedules.length,1);
    assert.equal((await read())[0].early.length,0);
    return;
  }
  const [a,b]=await read();
  assert.equal(a.early.length,1);
  assert.equal(b.early.length,linked?0:1);
  assert.deepEqual((await read(emp))[0].early,[]);
  const x=a.early[0];
  assert.equal(x.qty,1300);assert.equal(x.linked,linked);
  const part={orderLineId:first.id,source:'warehouse',sourceNote:'Chờ về · '+x.ticket+' · '+x.purchase,earlyId:x.id,earlyFingerprint:x.fingerprint,qty:1300};
  const save=(allocations:object[],cookie=mgr)=>call(path,cookie,'POST',{allocations,schedule:{plannedDate:'2030-01-15'},sendToWarehouse:true});
  assert.equal((await save([part],emp)).status,409);
  assert.equal((await save([{...part,earlyFingerprint:'stale'}])).status,409);
  await db.insert(warehouses).values({id:'other',name:'Kho khác',kind:'stock'});
  await client.query("update incoming_shipments set receiving_warehouse_id='other' where id='a1'");
  assert.deepEqual((await read())[0].early,[]);
  assert.equal((await save([part])).status,409);
  await client.query("update incoming_shipments set receiving_warehouse_id=null where id='a1'");
  assert.equal((await save([{...part,orderLineId:second.id,qty:10}])).status,409);
  const free=async()=> (await call('/orders/'+order+'/sourcing',mgr)).data.candidates.find((x:any)=>x.sourceLineId==='line-a1')?.free;
  assert.equal(await free(),6700); // PXH remains reserved even without a packing slip
  await client.query("update sales_orders set quote_type='VIGIFTS' where id=$1",[order]);
  if(linked)assert.deepEqual((await read())[0].early,[]);
  assert.equal((await save([part])).status,409);
  await client.query("update sales_orders set quote_type='HRC' where id=$1",[order]);
  const allocations=[part,{orderLineId:first.id,source:'warehouse',qty:1510}];
  const results=await Promise.all([save(allocations),save(allocations)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[201,409],JSON.stringify(results));
  if(handoff){
    const verify=async(onHand:number)=>{
      const data=(await call(path+'?early=1',mgr)).data;
      const crm=data.stockAvailability[0];
      assert.equal(crm.onHand,onHand);
      assert.equal(await free(),6700);
      assert.equal(crm.available,0);
      assert.equal((await reservedBySku(db,[sku],'receive')).get(sku),onHand);
    };
    await verify(1510);
    const input={clientKey:crypto.randomUUID(),createSapo:false,receivedDate:'2026-10-24',warehouse:'Kho'};
    const url='/purchase-orders/a1/receipts';
    const excess=await call(url,mgr,'POST',{...input,lines:[{lineId:'line-a1',goodQty:6701,damagedQty:0}]});
    assert.equal(excess.data.code,'EARLY_RECEIPT_RESERVED',JSON.stringify(excess.data));
    await verify(1510);
    const claim={...input,clientKey:crypto.randomUUID(),earlyRequestId:draft.data.id,lines:[{lineId:'line-a1',goodQty:1300,damagedQty:0}]};
    const receive=()=>call(url,mgr,'POST',claim);
    const receipt=await receive();
    assert.equal(receipt.status,201,JSON.stringify(receipt.data));
    assert.equal((await receive()).data.receiptId,receipt.data.receiptId);
    await verify(2810);
    const cancel=()=>call('/supplier-receipts/'+receipt.data.receiptId+'/cancel',mgr,'POST',{reason:'Đảo nhận kiểm thử'});
    const reversed=await cancel();
    assert.equal(reversed.status,200,JSON.stringify(reversed.data));
    await verify(1510);
    assert.ok([200,409].includes((await cancel()).status));
    await verify(1510);
    return;
  }
  // Synthetic audit retention must not release an already claimed source.
  const sourceRows=await client.query<{order_line_id:string;qty:number}>('select order_line_id, qty from packing_slip_sources');
  assert.equal(sourceRows.rows.length,1);
  assert.equal(sourceRows.rows[0]!.order_line_id,first.id);
  assert.equal(Number(sourceRows.rows[0]!.qty),1300);
  await client.query("delete from audit_logs where action in ('packing-early-plan','packing-trip')");
  const data=(await call(path+'?early=1',mgr)).data;
  assert.equal(data.slips.length,2);
  assert.ok(data.slips.every((s:any)=>s.status==='draft'));
  assert.equal(data.slips.find((s:any)=>s.planSource==='incoming').totalQty,1300);
  assert.deepEqual(data.lines[1].early,[]);
  assert.equal(data.lines[0].left,0);
  assert.equal((await client.query<{n:number}>("select count(*)::int n from supplier_receipts")).rows[0]!.n,0);
  const slip=data.slips.find((s:any)=>s.planSource==='incoming');
  assert.equal(await free(),6700);
  const overview=await call('/orders/'+order+'/sourcing',mgr);
  assert.equal(overview.data.lines.find((l:any)=>l.lineId===first.id).pending,1300);
  const status=overview.data.lines.find((l:any)=>l.lineId===first.id);
  assert.equal(status.plannedPacking,1510);
  assert.equal(status.toAdd,0);
  const reserve=await call('/orders/'+order+'/sourcing/allocations',mgr,'POST',{clientKey:crypto.randomUUID(),kind:'purchase',orderLineId:second.id,sourceLineId:'line-a1',qty:8000});
  assert.equal(reserve.data.code,'SOURCE_OVER_CAPACITY',JSON.stringify(reserve.data));
  assert.equal((await call('/packing/'+slip.id+'/send',mgr,'POST',{})).status,200);
  const photo='data:image/jpeg;base64,'+Buffer.from([255,216,255,224,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]).toString('base64');
  const balance=async()=>Number((await client.query<{qty:number}>("select qty from stock_balances where warehouse_id='receive'")).rows[0]?.qty);
  const confirm=(warehouseId='receive')=>confirmCartons(call,'/packing/'+slip.id+'/confirm',c.kho,'POST',{warehouseId,photos:[photo],pickedCounts:{[slip.lines[0].id]:1300}});
  if(linked){
    const savedSources=await db.delete(slipSources).returning();
    const missing=await confirm();
    assert.equal(missing.data.code,'EARLY_SOURCE_REQUIRED',JSON.stringify(missing.data));
    assert.equal(await balance(),2564);
    await db.insert(slipSources).values(savedSources);
  }
  const trip=results.find(r=>r.status===201)!.data.deliveryId;
  const calendar=await call('/deliveries/'+trip+'/packing',mgr);
  assert.equal(calendar.status,200,JSON.stringify(calendar.data));
  const choice=calendar.data.slips.find((s:any)=>s.id===slip.id);
  const early=await confirmCartons(call,'/packing/'+slip.id+'/confirm',mgr,'POST',{
    warehouseId:'receive',expectedWarehouseId:(await call('/packing/'+slip.id,mgr)).data.fixedIssueWarehouse?.id??null,photos:[photo],pickedCounts:{[slip.lines[0].id]:1300},
    calendarDeliveryId:trip,calendarDeliveryDate:calendar.data.date,calendarVersion:calendar.data.version,expectedRevision:choice.revision});
  assert.equal(early.data.code,'EARLY_RECEIPT_REQUIRED',JSON.stringify(early.data));
  const blocked=await confirm();
  assert.equal(blocked.data.code,'EARLY_RECEIPT_REQUIRED',JSON.stringify(blocked.data));
  assert.equal(await balance(),2564);
  if(!linked){
    assert.equal((await call('/packing/'+slip.id+'/cancel',mgr,'POST',{})).status,200);
    assert.equal(await free(),6700); // PXH remains reserved even without a packing slip
    assert.equal((await read())[0].early[0].qty,1300);
  }
  const received=await call('/purchase-orders/a1/receipts',mgr,'POST',{
    clientKey:crypto.randomUUID(),earlyRequestId:draft.data.id,createSapo:false,receivedDate:'2026-10-24',warehouse:'Kho',
    lines:[{lineId:'line-a1',goodQty:300,damagedQty:0}]});
  assert.equal(received.status,201,JSON.stringify(received.data));
  if(linked){
    assert.equal((await confirm()).data.code,'EARLY_RECEIPT_REQUIRED');
    assert.equal(await balance(),2864);
    assert.equal(await free(),6700);
    const rest=await call('/purchase-orders/a1/receipts',mgr,'POST',{
      clientKey:crypto.randomUUID(),earlyRequestId:draft.data.id,createSapo:false,receivedDate:'2026-10-24',warehouse:'Kho',
      lines:[{lineId:'line-a1',goodQty:1000,damagedQty:0}]});
    assert.equal(rest.status,201,JSON.stringify(rest.data));

    assert.equal((await confirm('other')).status,409);
    const done=await confirm();
    assert.equal(done.status,200,JSON.stringify(done.data));
    assert.equal(await balance(),2564);
    assert.equal((await confirm()).status,409);
    assert.equal(await free(),6700);
    assert.equal((await call('/supplier-receipts/'+rest.data.receiptId+'/cancel',mgr,'POST',{reason:'Thử huỷ sau xuất'})).status,409);
    assert.equal(await balance(),2564);
    return;
  }
  assert.equal((await read())[0].early[0].qty,1000);
  assert.equal((await save([part])).status,409);
  assert.equal((await read())[0].left,1300);
  const undo=await call('/supplier-receipts/'+received.data.receiptId+'/cancel',mgr,'POST',{reason:'Huỷ phiếu nhận thử'});assert.equal(undo.status,200,JSON.stringify(undo.data));
  assert.equal(await free(),6700); // PXH remains reserved even without a packing slip
  assert.equal((await read())[0].early[0].qty,1300);
  const q2=await call('/quotes',emp,'POST',{type:'VIGIFTS',quoteNo:'VG_P2',customer:'Khách khác',vat:8,rows:[{name:'Cốc',sku,unit:'cái',qty:8000,price:10000}]});
  await call('/quotes/'+q2.data.id+'/approve',mgr,'POST',{revision:1});
  const other=(await call('/orders',emp,'POST',{quoteId:q2.data.id})).data.id;
  const line=(await call('/orders/'+other+'/packing',mgr)).data.lines[0];
  const [plan,allocation]=await Promise.all([
    call(path,mgr,'POST',{allocations:[part]}),
    call('/orders/'+other+'/sourcing/allocations',mgr,'POST',{clientKey:crypto.randomUUID(),kind:'purchase',orderLineId:line.id,sourceLineId:'line-a1',qty:8000})
  ]);
  assert.deepEqual([plan.status,allocation.status].sort(),[201,409],JSON.stringify([plan.data,allocation.data]));
  assert.equal((await free())??0,plan.status===201?6700:0);
});
