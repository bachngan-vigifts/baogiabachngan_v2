import {confirmCartons} from '../helpers/confirm-cartons.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {and,eq} from 'drizzle-orm';
import {products,warehouses} from '../../src/modules/catalog/schema.ts';
import {salesOrders,orderStockHolds} from '../../src/modules/sales/schema.ts';
import {stockMoves,stockBalances} from '../../src/modules/inventory/schema.ts';
import {orderLineSources} from '../../src/modules/sales/source-allocation-schema.ts';
import {postMoves} from '../../src/modules/inventory/api/ledger.ts';
import {setupEarly} from '../helpers/purchase-early-fixture.ts';
import {approveFixtureOrder} from '../helpers/approval-cost-fixture.ts';
import {photo} from '../helpers/warehouse-lifecycle-fixture.ts';
const DAY='2026-12-31';
const ok=(r:any)=>{assert.ok(r.status<300,JSON.stringify(r.data));return r.data};
async function fixture(a=11,b=100){
 const f=await setupEarly(),{mgr,emp,ncc}=f.cookies;
 await f.db.insert(warehouses).values(['A','B'].map(id=>({id,name:'Kho demo '+id,kind:'stock' as const})));
 await f.db.insert(products).values({sku:'MIX',name:'Cốc demo',unit:'Cái',brand:'Elmich',updatedAt:'2026-12-24'});
 await postMoves(f.db,'mgr',[{sku:'MIX',warehouseId:'A',qty:a,kind:'opening',refType:'opening',refId:'A-open'},{sku:'MIX',warehouseId:'B',qty:b,kind:'opening',refType:'opening',refId:'B-open'}]);
 const read=(id:string)=>f.call('/orders/'+id,mgr).then(ok);
 const balance=async(w:string)=>(await f.db.select().from(stockBalances).where(and(eq(stockBalances.sku,'MIX'),eq(stockBalances.warehouseId,w))))[0]?.qty||0;
 const holds=async(id:string)=>(await f.db.select().from(orderStockHolds).where(and(eq(orderStockHolds.orderId,id),eq(orderStockHolds.status,'active')))).map(h=>({lineId:h.orderLineId,warehouse:h.warehouseId,qty:h.qty}));
 const movements=async()=>(await f.db.select().from(stockMoves)).filter(m=>m.refType!=='opening').map(m=>({qty:m.qty,warehouse:m.warehouseId,refType:m.refType,refId:m.refId}));
 async function order(qty=6,other=4,w='A',kind:'orders'|'contracts'='orders'){
  const row={name:'Cốc logo A',sku:'MIX',unit:'Cái',qty,price:10000,discount:0,designImage:true,image:'https://example.test/a.png',costMode:'manual',costPrice:1000,supplierInfo:'NCC thử'};
  const q=ok(await f.call('/quotes',mgr,'POST',{type:'B2B',template:'sale',quoteNo:'LAB-'+crypto.randomUUID(),customerTaxCode:'0312345679',customer:'Khách mẫu',address:'Kho thử',vat:8,rows:other?[row,{...row,qty:other,name:'Cốc logo B',image:'https://example.test/b.png'}]:[row]}));
  ok(await f.call('/quotes/'+q.id+'/approve',mgr,'POST',{revision:1}));
  const r=ok(await f.call('/'+kind,mgr,'POST',{quoteId:q.id,warehouseId:w,pushSapo:false,saleChoiceOnly:true,...(kind==='contracts'?{legalEntity:'VG',depositRate:0,paymentDays:15}:{})}));
  const id=r.orderId||r.id,path='/orders/'+id,view=await read(id);
  assert.equal(view.lines[0].inventoryPolicy,'untracked');
  ok(await f.call(path+'/enable-line-stock',mgr,'POST',{lineId:view.lines[0].id,revision:view.order.revision,reason:'Quản lý dòng có hàng trong kho'}));
  const v=await read(id);
  assert.deepEqual(v.lines.map((l:any)=>l.inventoryPolicy),other?['managed','untracked']:['managed']);
  ok(await approveFixtureOrder(f,path+'/status',mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true,deliveryDate:DAY}));
  return {id,path,lines:v.lines,total:view.order.total};
 }
 async function pack(o:any,qs:number[],date=DAY){
  return f.call(o.path+'/packing',mgr,'POST',{schedule:{plannedDate:date,address:'Kho thử',receiverName:'Mẫu',receiverPhone:'0900000000'},allocations:o.lines.map((l:any,i:number)=>({orderLineId:l.id,qty:qs[i],source:i===0?'warehouse':'other',...(i?{sourceNote:'Sale · Không trừ kho'}:{})})).filter((l:any)=>l.qty>0)});
 }
 async function slipInfo(p:any){return Promise.all(p.slips.map(async(s:any)=>({id:s.id,...ok(await f.call('/packing/'+s.id,mgr))})));}
 async function send(s:any){return f.call('/packing/'+s.id+'/send',mgr,'POST',{});}
 async function confirm(s:any,w?:string){return confirmCartons(f.call,'/packing/'+s.id+'/confirm',mgr,'POST',{photos:[photo],...(w?{warehouseId:w}:{})})}
 async function deliver(p:any){ok(await f.call('/deliveries/'+p.deliveryId+'/status',mgr,'PUT',{status:'in_transit'}));ok(await f.call('/deliveries/'+p.deliveryId+'/status',mgr,'PUT',{status:'delivered',carrier:'Xe DEMO',shippingFee:50000}));}
 return {...f,mgr,emp,ncc,read,balance,holds,movements,order,pack,slipInfo,send,confirm,deliver};
}
test('mixed same SKU: competing hold, 2 rounds, wrong warehouse, partial credit/restock and replays',async()=>{
 const f=await fixture();
 const competitor=await f.order(5,0);
 const o=await f.order();
 assert.deepEqual(await f.holds(competitor.id),[{lineId:competitor.lines[0].id,warehouse:'A',qty:5}]);
 assert.deepEqual(await f.holds(o.id),[{lineId:o.lines[0].id,warehouse:'A',qty:6}]);
 for(let round=1;round<=2;round++){
  const p=ok(await f.pack(o,[3,2],round===1?'2026-12-29':DAY));
  const slips=await f.slipInfo(p);assert.equal(slips.length,2);
  assert.equal((await f.call('/deliveries/'+p.deliveryId+'/status',f.mgr,'PUT',{status:'in_transit'})).status,409);
  for(const s of slips){
   ok(await f.send(s));
   if(s.requiresWarehouseIssue){const before=await f.movements();assert.ok((await f.confirm(s,'B')).status>=400);assert.deepEqual(await f.movements(),before);}
   ok(await f.confirm(s,s.requiresWarehouseIssue?'A':undefined));
   assert.equal((await f.confirm(s,s.requiresWarehouseIssue?'A':undefined)).status,409);
  }
  await f.deliver(p);
  assert.equal(await f.balance('A'),11-3*round);assert.equal(await f.balance('B'),100);
  assert.deepEqual(await f.holds(competitor.id),[{lineId:competitor.lines[0].id,warehouse:'A',qty:5}]);
  assert.deepEqual(await f.holds(o.id),round===1?[{lineId:o.lines[0].id,warehouse:'A',qty:3}]:[]);
  assert.deepEqual((await f.read(o.id)).lines.map((l:any)=>l.deliveredQty),[3*round,2*round]);
  assert.equal((await f.call(o.path+'/status',f.mgr,'PUT',{status:'cancelled'})).status,409);
 }
 const retPath=o.path+'/returns',returnBody={key:crypto.randomUUID(),warehouseId:'A',reason:'Trả hàng mẫu',purpose:'credit',lines:[{orderLineId:o.lines[0].id,qty:2,disposition:'restock'},{orderLineId:o.lines[1].id,qty:3,disposition:'restock'}]};
 assert.equal((await f.call(retPath,f.mgr,'POST',{...returnBody,key:crypto.randomUUID(),lines:[{...returnBody.lines[1],qty:5}]})).status,400);
 const ret=ok(await f.call(retPath,f.mgr,'POST',returnBody));
 assert.equal(ok(await f.call(retPath,f.mgr,'POST',returnBody)).id,ret.id);
 ok(await f.call(retPath+'/'+ret.id+'/approve',f.mgr,'POST',{}));
 ok(await f.call(retPath+'/'+ret.id+'/receive',f.mgr,'POST',{confirmed:true}));
 assert.equal(ok(await f.call(retPath+'/'+ret.id+'/receive',f.mgr,'POST',{confirmed:true})).replayed,true);
 assert.equal(await f.balance('A'),7);assert.equal(await f.balance('B'),100);
 assert.deepEqual((await f.movements()).map(x=>x.qty).sort((a,b)=>a-b),[-3,-3,2]);
 const final=await f.read(o.id);assert.equal(final.returnAdjustment.credit,54000);assert.equal(final.receivable.balance,o.total-54000);
 assert.deepEqual(await f.holds(competitor.id),[{lineId:competitor.lines[0].id,warehouse:'A',qty:5}]);
 // Remaining exempt returns + one damaged tracked unit cannot add saleable stock.
 const damaged=ok(await f.call(retPath,f.mgr,'POST',{...returnBody,key:crypto.randomUUID(),lines:[
   {orderLineId:o.lines[0].id,qty:1,disposition:'damaged'},{orderLineId:o.lines[1].id,qty:1,disposition:'restock'}]}));
 ok(await f.call(retPath+'/'+damaged.id+'/approve',f.mgr,'POST',{}));
 ok(await f.call(retPath+'/'+damaged.id+'/receive',f.mgr,'POST',{confirmed:true}));
 assert.equal(await f.balance('A'),7);
 assert.equal((await f.read(o.id)).returnAdjustment.credit,75600);
 assert.equal((await f.call(retPath,f.mgr,'POST',{...returnBody,key:crypto.randomUUID(),lines:[{orderLineId:o.lines[1].id,qty:1,disposition:'restock'}]})).status,400);
});
test('mixed stock: cancel draft plans then cancel unshipped issued order, reverse only tracked stock',async()=>{
 const f=await fixture(10,100),o=await f.order();
 const p=ok(await f.pack(o,[3,2]));
 const first=await f.slipInfo(p);
 assert.equal(first.length,2);assert.deepEqual(await f.movements(),[]);
 for(const s of first)ok(await f.call('/packing/'+s.id+'/cancel',f.mgr,'POST',{}));
 // cancel schedule before recreating so total schedule demand is not duplicated.
 ok(await f.call('/deliveries/'+p.deliveryId+'/status',f.mgr,'PUT',{status:'cancelled'}));
 const newPack=ok(await f.pack(o,[6,4]));const slips=await f.slipInfo(newPack);
 for(const s of slips){ok(await f.send(s));ok(await f.confirm(s,s.requiresWarehouseIssue?'A':undefined));assert.equal((await f.call('/packing/'+s.id+'/cancel',f.mgr,'POST',{})).status,409);}
 assert.equal(await f.balance('A'),4);assert.deepEqual((await f.movements()).map(x=>x.qty),[-6]);
 ok(await f.call(o.path+'/status',f.mgr,'PUT',{status:'cancelled'}));assert.equal(await f.balance('A'),10);assert.equal(await f.balance('B'),100);
 assert.deepEqual((await f.movements()).map(x=>x.qty).sort((a,b)=>a-b),[-6,6]);assert.deepEqual(await f.holds(o.id),[]);
 assert.equal((await f.read(o.id)).order.status,'cancelled');
 const moveCount=(await f.movements()).length;await f.call(o.path+'/status',f.mgr,'PUT',{status:'cancelled'});assert.equal((await f.movements()).length,moveCount);
});
test('mixed stock: switching warehouses must never strand old holds or steal other warehouse commitments',async()=>{
 const f=await fixture(11,4),other=await f.order(1,0,'B'),o=await f.order();
 assert.deepEqual(await f.holds(o.id),[{lineId:o.lines[0].id,warehouse:'A',qty:6}]);
 const p=ok(await f.pack(o,[2,2]));
 assert.equal((await f.call(o.path+'/warehouse',f.mgr,'PUT',{warehouseId:'B'})).status,409);
 for(const s of await f.slipInfo(p))ok(await f.call('/packing/'+s.id+'/cancel',f.mgr,'POST',{}));
 ok(await f.call('/deliveries/'+p.deliveryId+'/status',f.mgr,'PUT',{status:'cancelled'}));
 const change=()=>f.call(o.path+'/warehouse',f.mgr,'PUT',{warehouseId:'B'});
 const before=(await f.read(o.id)).order;
 const move=await change();assert.equal(move.status,409,JSON.stringify(move.data));assert.equal(move.data.code,'STOCK_HOLD_IN_USE');
 assert.equal((await f.read(o.id)).order.warehouseId,'A');assert.equal((await f.read(o.id)).order.revision,before.revision);
 assert.deepEqual(await f.holds(o.id),[{lineId:o.lines[0].id,warehouse:'A',qty:6}]);
 ok(await f.call(o.path+'/holds/release',f.mgr,'POST',{reason:'Đổi kho thử nghiệm'}));assert.deepEqual(await f.holds(o.id),[]);
 // An active supplier source must not silently migrate either (synthetic row only).
 await f.db.insert(orderLineSources).values({id:'source-demo',orderId:o.id,orderLineId:o.lines[0].id,sku:'MIX',kind:'purchase',sourceLineId:'fixture-source',qty:1,clientKey:'demo-source-key',createdBy:'mgr',createdAt:'2026-12-25T00:00:00Z'});
 const sourceReject=await change();assert.equal(sourceReject.status,409);assert.equal(sourceReject.data.code,'STOCK_PLAN_IN_USE');
 await f.db.update(orderLineSources).set({status:'released',releasedAt:'2026-12-25T00:00:00Z',releasedBy:'mgr',releasedReason:'Test release'}).where(eq(orderLineSources.id,'source-demo'));
 assert.equal((await f.call(o.path+'/warehouse',f.emp,'PUT',{warehouseId:'B'})).status,404);
 await f.db.update(salesOrders).set({ownerId:'emp'}).where(eq(salesOrders.id,o.id));
 assert.equal((await f.call(o.path+'/warehouse',f.emp,'PUT',{warehouseId:'B'})).status,403);
 ok(await change());
 ok(await f.call(o.path+'/holds',f.mgr,'POST',{clientKey:crypto.randomUUID()}));
 const updated=await f.read(o.id);
 assert.equal(updated.order.warehouseId,'B');
 assert.deepEqual(await f.holds(o.id),[{lineId:o.lines[0].id,warehouse:'B',qty:3}],'old A hold must be released; B capped at 4-1');
 assert.deepEqual(await f.holds(other.id),[{lineId:other.lines[0].id,warehouse:'B',qty:1}]);
 assert.deepEqual(await f.movements(),[]);
});

test('reservation and warehouse change racing cannot create old-warehouse holds on a moved Sale order',async()=>{
 const f=await fixture(10,4),o=await f.order();
 ok(await f.call(o.path+'/holds/release',f.mgr,'POST',{reason:'Chuẩn bị đổi kho'}));
 const [hold,move]=await Promise.all([f.call(o.path+'/holds',f.mgr,'POST',{clientKey:crypto.randomUUID()}),f.call(o.path+'/warehouse',f.mgr,'PUT',{warehouseId:'B'})]);
 assert.ok(hold.status===201||hold.status===200,JSON.stringify(hold.data));
 assert.ok(move.status===200||move.status===409,JSON.stringify(move.data));
 const current=(await f.read(o.id)).order.warehouseId,h=await f.holds(o.id);
 assert.ok(h.length>0);
 assert.ok(h.every(x=>x.warehouse===current&&x.lineId===o.lines[0].id));
 assert.equal(h.reduce((n,x)=>n+x.qty,0),current==='A'?6:4);
 assert.deepEqual(await f.movements(),[]);
});

test('lịch giao: hai chuyến giống nhau, đúng phiếu và kho, bảo toàn giữ hàng khi xác nhận đồng thời',async()=>{
 const f=await fixture(), competitor=await f.order(5,0), order=await f.order();
 const before=await f.holds(competitor.id);
 const rounds=[ok(await f.pack(order,[3,2])),ok(await f.pack(order,[3,2]))];
 for(const p of rounds) for(const slip of p.slips) ok(await f.send(slip));
 for(const p of rounds){
  const path='/deliveries/'+p.deliveryId;
  const view=ok(await f.call(path+'/packing',f.mgr));
  assert.deepEqual(view.slips.map((s:any)=>s.id).sort(),p.slips.map((s:any)=>s.id).sort());
  const wrong=rounds.find(other=>other!==p);
  for(const slip of await f.slipInfo(p)){
   const body={calendarDeliveryId:p.deliveryId,calendarDeliveryDate:DAY,calendarVersion:view.version,
    photos:[photo],expectedRevision:view.slips.find((s:any)=>s.id===slip.id).revision,pickedCounts:Object.fromEntries(slip.lines.map((l:any)=>[l.id,l.qty])),
    ...(slip.requiresWarehouseIssue?{warehouseId:'A',expectedWarehouseId:'A'}:{})};
   const submit=(change={})=>confirmCartons(f.call,'/packing/'+slip.id+'/confirm',f.mgr,'POST',{...body,...change});
   const start=await f.movements();
   assert.equal((await submit({calendarDeliveryId:wrong.deliveryId})).status,409);
   assert.equal((await submit({cartonCheck:{}})).status,400);
   if(slip.requiresWarehouseIssue) assert.ok((await submit({warehouseId:'B'})).status>=400);
   assert.deepEqual(await f.movements(),start);
   const results=await Promise.all([submit(),submit()]);
   assert.deepEqual(results.map(r=>r.status).sort(),[200,409],JSON.stringify(results));
   assert.equal((await f.movements()).length,start.length+Number(slip.requiresWarehouseIssue));
   assert.deepEqual(await f.holds(competitor.id),before);
  }
  const dispatch=()=>f.call(path+'/status',f.mgr,'PUT',{status:'in_transit',calendarDay:DAY,calendarVersion:view.version});
  assert.deepEqual((await Promise.all([dispatch(),dispatch()])).map(r=>r.status).sort(),[200,409]);
 }
 assert.equal(await f.balance('A'),5);
 assert.equal(await f.balance('B'),100);
});
