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
