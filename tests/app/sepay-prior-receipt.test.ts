import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setupSepay} from '../helpers/sepay-fixture.ts';
import {customerPayments,deliveries,salesOrders} from '../../src/modules/sales/schema.ts';
import {posShifts} from '../../src/modules/sales/pos-schema.ts';
const ok=(r:any,status=200)=>assert.equal(r.status,status,JSON.stringify(r.data));
const reason='Đã đối chiếu sao kê, đúng khách và khoản tiền chuyển hôm trước.';
const endpoint=(id:string)=>'/sepay/transactions/'+id+'/allocations';
async function fixture(){
 const f=await setupSepay();f.env.nowSec=()=>Date.parse('2026-11-09T03:10:00Z')/1000;
 const shift=await f.open();
 const pos=async(no:string,source='pos_cod_deposit',total=100000)=>{
  const o=await f.order(no,{channel:'pos',shiftId:shift.id,status:'confirmed',fulfillmentMode:'cod',total,orderDate:'2026-11-09',createdAt:'2026-11-09T03:00:00Z'});
  const id=crypto.randomUUID();await f.db.insert(customerPayments).values({id,orderId:o.id,customerId:f.customerId,shiftId:shift.id,amount:100000,method:'transfer',paymentSource:source,paidAt:'2026-11-09',createdAt:'2026-11-09T03:00:00Z',createdBy:'emp'});
  return {...o,receiptId:id};
 };
 return {...f,shift,pos};
}
test('prior-day POS receipt requires explicit confirmation, stays searchable when settled, preserves accounting and rejects wrong amount/account/role',async()=>{
 const f=await fixture(),e=await f.incoming('Khach chuyen truoc',100000),o=await f.pos('PRIOR_POS');
 const path='/sepay/orders/'+o.id+'?transactionId='+e.id;
 const preview=await f.call(path,f.mgr);ok(preview);assert.equal(preview.data.recordMode,'pos-link');assert.equal(preview.data.existingReceipts[0].dateMismatch,true);assert.equal(preview.data.bankDate,'2026-11-08');
 const list=await f.call('/sepay/orders?q=PRIOR_POS&unsettled=1&includeUnlinked=1',f.mgr);ok(list);assert.equal(list.data.orders[0].unlinkedTransfer,true);
 const before=await f.db.select().from(customerPayments),shifts=await f.db.select().from(posShifts),orders=await f.db.select().from(salesOrders),ships=await f.db.select().from(deliveries);
 const body=f.choice(o.id,{existingPaymentId:o.receiptId,receiptDateConfirmed:true,expectedReceiptDate:'2026-11-09'});
 ok(await f.confirm(e.id,{...body,receiptDateConfirmed:false}),400);
 ok(await f.confirm(e.id,{...body,expectedReceiptDate:'2026-11-07'}),400);
 ok(await f.confirm(e.id,{...body,reason:'x'}),400);
 ok(await f.confirm(e.id,body,f.emp),403);
 const wrong=await f.incoming('wrong amount',90000);ok(await f.confirm(wrong.id,body),409);
 const wrongAccount=await f.incoming('wrong account',100000,{accountNumber:'999999'});ok(await f.confirm(wrongAccount.id,body),409);
 ok(await f.confirm(e.id,body));ok(await f.confirm(e.id,body));
 assert.deepEqual(await f.db.select().from(customerPayments),before);assert.deepEqual(await f.db.select().from(posShifts),shifts);assert.deepEqual(await f.db.select().from(salesOrders),orders);assert.deepEqual(await f.db.select().from(deliveries),ships);
 const after=await f.call('/sepay/orders?q=PRIOR_POS&unsettled=1&includeUnlinked=1',f.mgr);assert.equal(after.data.orders.length,0);
});
test('multi-order prior POS receipts link without replacement, require each confirmation, void permits relink and quick matching cannot steal an allocation',async()=>{
 const f=await fixture(),e=await f.incoming('Chuyen cho hai don',200000),a=await f.pos('PRIOR_A'),b=await f.pos('PRIOR_B','pos_deposit');
 const candidates=await f.call('/sepay/transactions/'+e.id+'/allocation-candidates?q=PRIOR_',f.mgr);ok(candidates);assert.equal(candidates.data.candidates.length,2);assert.ok(candidates.data.candidates.every((c:any)=>c.outstanding===0&&c.existingPayments[0].dateMismatch));
 const lines=[a,b].map(o=>({targetId:o.id,amount:100000,existingPaymentId:o.receiptId,receiptDateConfirmed:true,expectedReceiptDate:'2026-11-09',receiptDateReason:reason}));
 const body={clientKey:crypto.randomUUID(),expectedRevision:0,lines};
 ok(await f.call(endpoint(e.id),f.mgr,'POST',{...body,lines:lines.map((l,i)=>i?{...l,receiptDateConfirmed:false}:l)}),400);
 assert.equal((await f.call(endpoint(e.id),f.mgr)).data.detailed,false);
 const before=await f.db.select().from(customerPayments);
 ok(await f.call(endpoint(e.id),f.mgr,'POST',body));ok(await f.call(endpoint(e.id),f.mgr,'POST',body));
 assert.deepEqual(await f.db.select().from(customerPayments),before);
 const second=await f.incoming('Competing bank transfer',100000);
 ok(await f.confirm(second.id,f.choice(a.id,{existingPaymentId:a.receiptId,receiptDateConfirmed:true,expectedReceiptDate:'2026-11-09'})),409);
 const state=(await f.call(endpoint(e.id),f.mgr)).data;
 const allocation=state.allocations.find((r:any)=>r.paymentId===a.receiptId);
 ok(await f.call(endpoint(e.id)+'/'+allocation.id+'/void',f.mgr,'POST',{expectedRevision:state.revision,reason:'Gỡ phân bổ nhầm theo chứng từ'}));
 assert.deepEqual(await f.db.select().from(customerPayments),before);
 ok(await f.confirm(second.id,f.choice(a.id,{existingPaymentId:a.receiptId,receiptDateConfirmed:true,expectedReceiptDate:'2026-11-09'})));
});
test('competing cross-day quick links bind once; automatic matching stays restricted and cash receipts cannot be linked',async()=>{
 const f=await fixture(),a=await f.incoming('prior payment A'),b=await f.incoming('prior payment B'),o=await f.pos('PRIOR_RACE');
 assert.notEqual(a.status,'matched');assert.notEqual(b.status,'matched');
 const body=f.choice(o.id,{existingPaymentId:o.receiptId,receiptDateConfirmed:true,expectedReceiptDate:'2026-11-09'});
 const results=await Promise.all([f.confirm(a.id,body),f.confirm(b.id,body)]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 const cash=await f.pos('CASH_PRIOR');await f.db.update(customerPayments).set({method:'cash'}).where(eq(customerPayments.id,cash.receiptId));
 const e=await f.incoming('cash wrong source');ok(await f.confirm(e.id,f.choice(cash.id,{existingPaymentId:cash.receiptId,receiptDateConfirmed:true,expectedReceiptDate:'2026-11-09'})),409);
 const unpaid=await f.pos('PRIOR_PARTIAL','pos_cod_deposit',200000);const p=await f.incoming('partial prior');
 ok(await f.confirm(p.id,f.choice(unpaid.id,{existingPaymentId:unpaid.receiptId,receiptDateConfirmed:true,expectedReceiptDate:'2026-11-09'})));
 const detail=await f.call('/sepay/orders/'+unpaid.id+'?transactionId='+e.id,f.mgr);assert.equal(detail.data.debt.balance,100000);
});
test('real POS checkout: full and partial prepaid delivery keep COD, receipt dates and a closed shift unchanged after prior-bank linking',async()=>{
 const f=await fixture();
 for(const deposit of [50000,194400]){
  const r=await f.call('/pos/checkout',f.emp,'POST',{...f.cart(f.shift.id),fulfillmentMode:'cod',depositAmount:deposit,method:'transfer',confirmed:true,delivery:{deliveryMethod:'other',carrierName:'Giao thử nghiệm',address:'Địa chỉ fixture',receiverName:'Khách thử',receiverPhone:'0900000000',plannedDate:'2026-12-05'}});ok(r,201);
  const [receipt]=await f.db.select().from(customerPayments).where(eq(customerPayments.orderId,r.data.id));assert.ok(receipt);
  const shipments=await f.db.select().from(deliveries).where(eq(deliveries.orderId,r.data.id));assert.equal(shipments[0]!.codAmount,194400-deposit);
  const e=await f.incoming('Bank before order '+deposit,deposit);
  ok(await f.confirm(e.id,f.choice(r.data.id,{existingPaymentId:receipt.id,receiptDateConfirmed:true,expectedReceiptDate:receipt.paidAt})));
  assert.deepEqual(await f.db.select().from(deliveries).where(eq(deliveries.orderId,r.data.id)),shipments);
  assert.deepEqual((await f.db.select().from(customerPayments).where(eq(customerPayments.id,receipt.id)))[0],receipt);
 }
 ok(await f.call('/pos/shifts/'+f.shift.id+'/close',f.emp,'POST',{countedCash:500000}));
 const o=await f.pos('CLOSED_SHIFT_PRIOR'),e=await f.incoming('Prior payment closed shift');
 const shifts=await f.db.select().from(posShifts);
 ok(await f.confirm(e.id,f.choice(o.id,{existingPaymentId:o.receiptId,receiptDateConfirmed:true,expectedReceiptDate:'2026-11-09'})));
 assert.deepEqual(await f.db.select().from(posShifts),shifts);
});
