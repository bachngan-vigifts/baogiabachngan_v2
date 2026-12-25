import test from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {splitDeliveryFixture} from '../helpers/split-delivery-fixture.ts';
import {salesOrders,deliveries} from '../../src/modules/sales/schema.ts';
test('approval retains explicit past/future date for orders and contracts, leaving source trips unchanged',async()=>{
 for(const contract of [false,true])for(const approvalDate of ['2020-01-15','2099-12-31']){
  const f=await splitDeliveryFixture({contract,approvalDate,stockDate:'2026-11-20',incomingDate:'2026-11-24'});
  const [o]=await f.db.select().from(salesOrders).where(eq(salesOrders.id,f.id));assert.equal(o!.expectedDeliveryDate,approvalDate);assert.equal(o!.status,'confirmed');
  const trips=await f.db.select().from(deliveries).where(eq(deliveries.orderId,f.id));assert.deepEqual(trips.map(t=>t.plannedDate).sort(),['2026-11-20','2026-11-24']);
  const bad=await f.call('/orders/'+f.id+'/status',f.mgr,'PUT',{status:'confirmed',verified:true,deliveryDate:'2026-02-30'});assert.equal(bad.status,400);
  assert.equal((await f.db.select().from(salesOrders).where(eq(salesOrders.id,f.id)))[0]!.expectedDeliveryDate,approvalDate);
 }
});

test('customer date notice is sent only after committed approval, never rollback or retry',async()=>{
 const {employees}=await import('../../src/modules/staff/schema.ts');
 const {webNotifications}=await import('../../src/modules/notifications/schema.ts');
 const {and}=await import('drizzle-orm');
 const f=await splitDeliveryFixture();
 await f.db.insert(employees).values({id:'date-customer',email:'date-customer@fixture.test',name:'Khách fixture',role:'customer',createdAt:new Date().toISOString()});
 await f.db.update(salesOrders).set({status:'draft',createdBy:'date-customer',expectedDeliveryDate:'2026-12-01'}).where(eq(salesOrders.id,f.id));
 const notices=()=>f.db.select().from(webNotifications).where(and(eq(webNotifications.eventType,'order_delivery_date'),eq(webNotifications.targetMemberId,'date-customer')));
 const body={status:'confirmed',verified:true,costWarningsReviewed:true,deliveryDate:'2020-01-15'};
 const failed=await f.call('/orders/'+f.id+'/status',f.mgr,'PUT',{...body,costQuoteRevision:99999});assert.equal(failed.status,409);assert.equal((await notices()).length,0);
 let [order]=await f.db.select().from(salesOrders).where(eq(salesOrders.id,f.id));assert.equal(order!.status,'draft');assert.equal(order!.expectedDeliveryDate,'2026-12-01');
 assert.equal((await f.call('/orders/'+f.id+'/status',f.mgr,'PUT',body)).status,200);
 const rows=await notices();assert.equal(rows.length,1);assert.match(rows[0]!.body,/15\/01\/2020/);assert.equal(JSON.parse(rows[0]!.dataJson).date,'2020-01-15');
 assert.equal((await f.call('/orders/'+f.id+'/status',f.mgr,'PUT',body)).status,409);assert.equal((await notices()).length,1);
});

test('past approval holds until delivery (never an already-expired hold); later source send preserves explicit date and retry creates no trip',async(t)=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-08T01:30:00+07:00')});
 const {packingSlips,orderStockHolds}=await import('../../src/modules/sales/schema.ts');
 const {reservedBySku}=await import('../../src/modules/sales/api/pos-store.ts');
 const {approveFixtureOrder}=await import('../helpers/approval-cost-fixture.ts');
 for(const contract of [false,true])for(const explicit of [false,true]){
  const f=await splitDeliveryFixture({contract,deferApproval:true});
  const {postMoves}=await import('../../src/modules/inventory/api/ledger.ts');
  await postMoves(f.db,'mgr',[{sku:'00123',warehouseId:'pos-wh',qty:300,kind:'receipt',refType:'supplier_receipt',refId:'extra-stock'}]);
  // Undated incoming sources cannot create a delivery at approval.
  await f.db.update(packingSlips).set({planSource:'incoming',plannedDeliveryDate:null}).where(eq(packingSlips.orderId,f.id));
  await f.db.update(salesOrders).set({expectedDeliveryDate:'2026-11-30',holdMode:'capped'}).where(eq(salesOrders.id,f.id));
  const before=await reservedBySku(f.db,['00123'],'pos-wh');
  const result=await approveFixtureOrder(f,'/orders/'+f.id+'/status',f.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true,...(explicit?{deliveryDate:'2026-11-30'}:{})});
  assert.equal(result.status,200,JSON.stringify(result.data));
  // Ngày giao đã qua: giữ lúc duyệt vẫn hiệu lực tới khi giao / huỷ (không tạo dòng giữ đã hết hạn).
  const holds=await f.db.select().from(orderStockHolds).where(eq(orderStockHolds.orderId,f.id));
  assert.ok(holds.length>0&&holds.every(h=>h.status==='active'&&h.expiresAt==='9999-12-31T23:59:59.999Z'),JSON.stringify(holds));
  const held=holds.reduce((n,h)=>n+h.qty,0);
  assert.equal(Math.round(((await reservedBySku(f.db,['00123'],'pos-wh')).get('00123')??0)-(before.get('00123')??0)),Math.round(held),'giữ được tính vào hàng đang giữ');
  assert.equal((await f.db.select().from(deliveries).where(eq(deliveries.orderId,f.id))).length,0);
  assert.equal((await f.db.select().from(salesOrders).where(eq(salesOrders.id,f.id)))[0]!.expectedDeliveryDate,'2026-11-30');
  await f.db.update(packingSlips).set({plannedDeliveryDate:'2026-12-10'}).where(eq(packingSlips.orderId,f.id));
  const slips=await f.db.select().from(packingSlips).where(eq(packingSlips.orderId,f.id));
  const sent=await f.call('/packing/'+slips[0]!.id+'/send',f.mgr,'POST',{});assert.equal(sent.status,200,JSON.stringify(sent.data));
  const trips=await f.db.select().from(deliveries).where(eq(deliveries.orderId,f.id));assert.equal(trips.length,1);assert.equal(trips[0]!.plannedDate,'2026-12-10');
  assert.equal((await f.db.select().from(salesOrders).where(eq(salesOrders.id,f.id)))[0]!.expectedDeliveryDate,explicit?'2026-11-30':'2026-12-10');
  assert.equal((await f.call('/packing/'+slips[0]!.id+'/send',f.mgr,'POST',{})).status,409);
  assert.deepEqual(await f.db.select().from(deliveries).where(eq(deliveries.orderId,f.id)),trips);
 }
});
