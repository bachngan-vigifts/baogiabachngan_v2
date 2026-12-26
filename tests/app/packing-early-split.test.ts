import {confirmCartons} from '../helpers/confirm-cartons.ts';
import {memoryFileStore} from '../../src/core/storage/file-store.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupEarly } from '../helpers/purchase-early-fixture.ts';
import { approveFixtureOrder } from '../helpers/approval-cost-fixture.ts';
import { products, warehouses } from '../../src/modules/catalog/schema.ts';
import { postMoves } from '../../src/modules/inventory/api/ledger.ts';

for(const mode of ['split','partial','race','cancel']) test('PXH 800 + 500: '+mode,async()=>{
  const linked=true;
  const {db,call,cookies:c,client}=await setupEarly({files:memoryFileStore()});
  const sku='031106000', mgr=c.mgr!, emp=c.emp!;
  await db.insert(products).values({sku,name:'Cốc',unit:'cái',updatedAt:'2026-10-01'});
  await db.insert(warehouses).values({id:'receive',name:'Kho',kind:'stock'});
  await postMoves(db,'mgr',[{sku,warehouseId:'receive',qty:2564,kind:'opening',refType:'opening',refId:'opening'}]);
  const q=await call('/quotes',emp,'POST',{type:'HRC',quoteNo:'HRC_P1',customer:'Khách P',vat:8,rows:[2810,1500].map(qty=>({name:'Cốc',sku,unit:'cái',qty,price:10000}))});
  await call('/quotes/'+q.data.id+'/approve',mgr,'POST',{revision:1});
  const order=(await call('/orders',emp,'POST',{quoteId:q.data.id})).data.id;
  await approveFixtureOrder({db,call},'/orders/'+order+'/status',mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});
  const path='/orders/'+order+'/packing';
  const read=async(cookie=mgr)=>(await call(path+'?early=1',cookie)).data.lines;
  const [first,second]=await read();
  await client.exec("update incoming_shipment_lines set quantity=800 where id='line-a1'");const body={clientKey:'packing-early-001',pickupDate:'2026-10-24', scope:{supplierId:"a"},lines:[{sku,quantity:1300}],...(linked?{packingLineId:first.id}:{})};
  const draft=await call('/purchase-early-requests',mgr,'POST',body);
  assert.equal(draft.status,201,JSON.stringify(draft.data));
  assert.deepEqual((await read())[0].early,[]);
  const sent=await call('/purchase-early-requests/'+draft.data.id+'/submit',mgr,'POST',{revision:draft.data.request.revision});
  assert.equal(sent.status,200,JSON.stringify(sent.data));
  assert.deepEqual((await read())[0].early,[]);
  const accepted=await call('/supplier-portal/early-requests/'+sent.data.request.lines[0].id+'/respond',c.ncc,'POST',{status:'accepted'});
  assert.equal(accepted.status,200,JSON.stringify(accepted.data));
  const parent='/purchase-early-requests/'+draft.data.id;
  const split=()=>call(parent+'/split',mgr,'POST',{});
  type Choice={ticket:string;qty:number;purchase:string;id:string;fingerprint:string;linked:boolean};
  const pack=(choices:Choice[],dest=first.id,url=path)=>call(url,mgr,'POST',{
    allocations:choices.map(x=>({orderLineId:dest,source:'warehouse',sourceNote:'Chờ về · '+x.ticket+' · '+x.purchase,
      earlyId:x.id,earlyFingerprint:x.fingerprint,qty:x.qty})),schedule:{plannedDate:'2030-01-15'}});
  const original:Choice[]=(await read())[0].early;
  assert.equal(original.length,2);
  const receive=async(id:string,goodQty:number)=>call('/purchase-orders/a1/receipts',mgr,'POST',{
    clientKey:crypto.randomUUID(),earlyRequestId:id,createSapo:false,receivedDate:'2026-10-24',warehouse:'Kho',
    lines:[{lineId:'line-a1',goodQty,damagedQty:0}]});
  if(mode==='race'){
    const [a,b]=await Promise.all([split(),pack(original)]);
    assert.deepEqual([a.status,b.status],a.status===200?[200,409]:[409,201]);
    const view=(await call(path+'?early=1',mgr)).data;
    assert.equal(view.slips.length,b.status===201?2:0);
    if(b.status===201)assert.equal((await split()).status,409);
    return;
  }
  if(mode==='partial')assert.equal((await receive(draft.data.id,300)).status,201);
  const [one,two]=await Promise.all([split(),split()]);
  assert.equal(one.status,200);
  const ids=(r:typeof one)=>r.data.requests.map((x:{id:string})=>x.id).sort();
  assert.deepEqual(ids(one),ids(two));
  assert.equal(ids(one).length,2);
  assert.equal(ids(one).includes(draft.data.id),mode==='partial');
  const [a,b]=await read();
  const choices:Choice[]=a.early;
  assert.deepEqual(choices.map(x=>x.qty).sort(),mode==='partial'?[500,500]:[500,800]);
  assert.ok(choices.every(x=>x.linked));
  assert.deepEqual(b.early,[]);
  assert.equal((await pack(original)).status,409);
  assert.equal((await pack(choices,second.id)).status,409);
  if(mode==='partial'){
    assert.equal((await call(parent,mgr,'DELETE')).status,409);
    assert.equal((await pack(choices)).status,201);
    const slips=(await call(path,mgr)).data.slips;
    const slip=slips.find((s:{sourceNote:string})=>s.sourceNote.includes('PO-a1'));
    assert.equal((await call('/packing/'+slip.id+'/send',mgr,'POST',{})).status,200);
    const rest=await receive(draft.data.id,500);
    assert.equal(rest.status,201);
    const photo='data:image/jpeg;base64,'+Buffer.from([255,216,255,224,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]).toString('base64');
    const issue=()=>confirmCartons(call,'/packing/'+slip.id+'/confirm',c.kho,'POST',{warehouseId:'receive',photos:[photo],pickedCounts:{[slip.lines[0].id]:500}});
    const undo=()=>call('/supplier-receipts/'+rest.data.receiptId+'/cancel',mgr,'POST',{reason:'Kiểm tra huỷ đồng thời'});
    const [issued,cancelled]=await Promise.all([issue(),undo()]);
    assert.deepEqual([issued.status,cancelled.status].sort(),[200,409]);
    assert.equal((await issue()).status,409);
    assert.equal((await undo()).status,cancelled.status);
    assert.equal(Number((await client.query<{qty:number}>("select qty from stock_balances where warehouse_id='receive'")).rows[0]?.qty),2864);
    return;
  }
  const child='/purchase-early-requests/'+ids(one)[0];
  if(mode==='cancel'){
    assert.equal((await call(child,mgr,'DELETE')).status,200);
    assert.equal((await call(child,mgr,'DELETE')).status,200);
    assert.equal((await pack(choices)).status,409);
    const [left]=await read();
    assert.equal(left.early.length,1);
    assert.equal(left.early[0].linked,true);
    assert.equal((await pack(left.early)).status,201);
    return;
  }
 const q2=await call('/quotes',emp,'POST',{type:'VIGIFTS',quoteNo:'VG_other',customer:'Khách giả',vat:8,rows:[{name:'Cốc',sku,unit:'cái',qty:2810,price:10000}]});
 await call('/quotes/'+q2.data.id+'/approve',mgr,'POST',{revision:1});
 const other=(await call('/orders',emp,'POST',{quoteId:q2.data.id})).data.id;
 await approveFixtureOrder({db,call},'/orders/'+other+'/status',mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});
 const path2='/orders/'+other+'/packing';
 const [l]=(await call(path2+'?early=1',mgr)).data.lines;
  assert.deepEqual(l.early,[]);
  assert.equal((await pack(choices,l.id,path2)).status,409);
  assert.equal((await receive(draft.data.id,1)).status,404); // retired parent is no longer a receipt target
  assert.equal(Number((await client.query<{qty:number}>("select qty from stock_balances where warehouse_id='receive'")).rows[0]?.qty),2564);
  assert.equal((await pack(choices)).status,201);
  assert.equal((await call(child,mgr,'DELETE')).status,409);
  assert.equal((await pack(choices)).status,409);
  assert.equal((await read())[0].left,1510);
});
