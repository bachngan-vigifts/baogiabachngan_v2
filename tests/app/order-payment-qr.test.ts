import {test} from 'node:test';
import assert from 'node:assert/strict';
import {qrFixture} from '../helpers/order-payment-qr-fixture.ts';
import {customerPayments,salesOrders} from '../../src/modules/sales/schema.ts';
test('QR fails closed without selected account mapping, preserving permissions and data',async()=>{
 const f=await qrFixture(),path='/orders/'+f.id+'/payment-qr';
 const before=await f.db.select().from(salesOrders);
 for(const cookie of [f.emp,f.mgr]){const q=await f.call(path,cookie);assert.equal(q.status,409);assert.equal(q.data.code,'QR_ACCOUNT_MAPPING_REQUIRED');assert.equal(q.data.url,undefined);}
 assert.notEqual((await f.call(path,f.ncc)).status,200);
 assert.notEqual((await f.call('/orders/missing/payment-qr',f.emp)).status,200);
 assert.equal((await f.db.select().from(customerPayments)).length,0);assert.deepEqual(await f.db.select().from(salesOrders),before);
});
