import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {qrFixture} from '../helpers/order-payment-qr-fixture.ts';
import {customerPayments,salesOrders} from '../../src/modules/sales/schema.ts';
import {orderPaymentQr} from '../../src/modules/sales/domain/order-payment-qr.ts';
test('QR resolves entity, excludes held money, rejects settled/cancelled/unsupported documents',()=>{
 const base={channel:'crm',status:'confirmed',quoteType:'HRC',orderNo:'DH_1',balance:100000,held:20000};
 assert.equal(orderPaymentQr(base).amount,80000);assert.equal(orderPaymentQr(base).account,'579268');
 const vg=orderPaymentQr({...base,contract:{legalEntity:'VG',contractNo:'HDKT/VG-123'}});assert.equal(vg.account,'159063909');assert.equal(vg.content,'Thanh toan HDKT/VG-123');
 assert.equal(orderPaymentQr({...base,quoteType:'VIGIFTS'}).entity,'VG');
 for(const patch of [{held:100000},{balance:0},{balance:-1},{status:'cancelled'},{channel:'pos'},{quoteType:'UNKNOWN'},{balance:1.5}])assert.throws(()=>orderPaymentQr({...base,...patch}));
});
test('QR endpoint is scoped, refreshes balance and creates no payment or order change',async()=>{
 const f=await qrFixture(),path='/orders/'+f.id+'/payment-qr';
 const before=await f.db.select().from(salesOrders).where(eq(salesOrders.id,f.id));
 const q=await f.call(path,f.emp);assert.equal(q.status,200,JSON.stringify(q.data));assert.equal(q.data.amount,6036768);assert.equal(new URL(q.data.url).searchParams.get('amount'),'6036768');
 assert.notEqual((await f.call(path,f.ncc)).status,200);
 // Other store staff follow the existing order visibility policy.
 assert.equal((await f.call(path,f.other)).status,(await f.call('/orders/'+f.id,f.other)).status);
 assert.notEqual((await f.call('/orders/missing/payment-qr',f.emp)).status,200);
 assert.equal((await f.db.select().from(customerPayments)).length,0);assert.deepEqual(await f.db.select().from(salesOrders).where(eq(salesOrders.id,f.id)),before);
 await f.db.insert(customerPayments).values({id:'qr-paid',orderId:f.id,amount:100000,paidAt:'2026-12-07',createdBy:'mgr',createdAt:f.now});
 assert.equal((await f.call(path,f.mgr)).data.amount,5936768);
 await f.db.update(customerPayments).set({amount:6036768}).where(eq(customerPayments.id,'qr-paid'));
 assert.equal((await f.call(path,f.mgr)).status,409);assert.equal((await f.db.select().from(customerPayments)).length,1);
});
