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
