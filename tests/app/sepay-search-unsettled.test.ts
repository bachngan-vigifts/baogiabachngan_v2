import test from 'node:test';
import assert from 'node:assert/strict';
import {setupSepay} from '../helpers/sepay-fixture.ts';
import {customerPayments,salesContracts} from '../../src/modules/sales/schema.ts';
test('SePay unpaid search excludes fully paid/overpaid orders and contracts, preserves partial and voided receipts',async()=>{
 const f=await setupSepay();
 const unpaid=await f.order('UNSET_UNPAID'),partial=await f.order('UNSET_PARTIAL'),full=await f.order('UNSET_FULL'),over=await f.order('UNSET_OVER'),voided=await f.order('UNSET_VOID');
 await f.db.insert(salesContracts).values({id:'settled-contract',orderId:full.id,contractNo:'HD_UNSET_FULL',legalEntity:'BN',createdBy:'mgr',createdAt:f.stamp,updatedAt:f.stamp});
 for(const [o,amount,voidedAt] of [[partial,30000,null],[full,100000,null],[over,110000,null],[voided,100000,f.stamp]] as const){
  await f.db.insert(customerPayments).values({id:crypto.randomUUID(),orderId:o.id,amount,method:'transfer',paidAt:'2026-11-08',paymentSource:'manual',createdBy:'mgr',createdAt:f.stamp,voidedAt});
 }
 const r=await f.call('/sepay/orders?q=UNSET&unsettled=1',f.mgr);assert.equal(r.status,200,JSON.stringify(r.data));
 assert.deepEqual(r.data.orders.map((o:any)=>o.id).sort(),[unpaid.id,partial.id,voided.id].sort());
 assert.equal(r.data.orders.find((o:any)=>o.id===partial.id).outstanding,70000);
 const all=await f.call('/sepay/orders?q=UNSET',f.mgr);
 assert.equal(all.data.orders.length,5,'explicit settled view retains receipt linking');
});
