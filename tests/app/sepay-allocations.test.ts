import {test} from 'node:test';
import assert from 'node:assert/strict';
import {and,eq} from 'drizzle-orm';
import {setupSepay} from '../helpers/sepay-fixture.ts';
import {customerPayments,deliveries,salesContracts} from '../../src/modules/sales/schema.ts';
import {webStoreOrders as web,posRegisters} from '../../src/modules/sales/pos-schema.ts';
import {employees,positionPermissions} from '../../src/modules/staff/schema.ts';
import {suggestedWebCod} from '../../src/modules/sales/api/web-order-ghn.ts';
import {readWebSepayPaidAt} from '../../src/modules/sales/api/web-sepay-evidence.ts';
import {ingestPayment} from '../../src/modules/sales/api/sepay-payment-store.ts';
const endpoint=(id:string)=>`/sepay/transactions/${id}/allocations`;
test('allocation limits reject bank/debt overflow and malformed amounts without creating receipts',async()=>{
 const f=await setupSepay(),o=await f.order('ALLOC_LIMITS'),small=await f.incoming('ALLOC_SMALL',25000),large=await f.incoming('ALLOC_LARGE',150000);
 const send=(id:string,amount:number)=>f.call(endpoint(id),f.mgr,'POST',{clientKey:crypto.randomUUID(),expectedRevision:0,lines:[{targetId:o.id,amount}]});
 assert.equal((await send(small.id,30000)).status,409);assert.equal((await send(large.id,110000)).status,409);
 for(const amount of [0,-1,1.5,1000000000001])assert.equal((await send(large.id,amount)).status,400);
 assert.equal((await f.db.select().from(customerPayments)).length,0);assert.equal((await f.call(endpoint(large.id),f.mgr)).data.detailed,false);
});
test('allocation batch: 2 đơn đủ và 1 đơn 30%, replay/concurrent không ghi trùng; lỗi dòng giữa rollback',async()=>{
 const f=await setupSepay(),a=await f.order('ALLOC_A',{id:'a-full'}),b=await f.order('ALLOC_B'),c=await f.order('ALLOC_C'),e=await f.incoming('ALLOC_BATCH',230000);
 const payload={clientKey:crypto.randomUUID(),expectedRevision:0,lines:[{targetId:a.id,amount:100000},{targetId:b.id,amount:100000},{targetId:c.id,amount:30000}]};
 const replies=await Promise.all([1,2].map(()=>f.call(endpoint(e.id),f.mgr,'POST',payload)));
 for(const r of replies)assert.equal(r.status,200,JSON.stringify(r.data));
 assert.equal((await f.db.select().from(customerPayments)).length,3);
 const d=await f.call(endpoint(e.id),f.mgr);assert.equal(d.data.allocated,230000);assert.equal(d.data.remaining,0);assert.equal(d.data.revision,1);
 assert.equal((await f.call(endpoint(e.id),f.mgr,'POST',{...payload,lines:[{targetId:a.id,amount:1}]})).status,409);
 const e2=await f.incoming('ALLOC_ROLLBACK',100000);
 const first=await f.order('ROLLBACK_FIRST',{id:'0-first'});
 assert.equal((await f.call(endpoint(e2.id),f.mgr,'POST',{clientKey:crypto.randomUUID(),expectedRevision:0,lines:[{targetId:first.id,amount:1000},{targetId:a.id,amount:1}]})).status,409);
 assert.equal((await f.db.select().from(customerPayments)).length,3);
 assert.equal((await f.call(endpoint(e2.id),f.mgr)).data.detailed,false,'rollback cả marker/batch/dòng đã tạo trước lỗi');
});
test('web evidence: quick legacy, partial allocation, Woo paid claim and void never count the bank amount twice',async()=>{
 const f=await setupSepay();await f.db.update(posRegisters).set({name:'Cửa hàng LocknLock'}).where(eq(posRegisters.id,f.registerId));
 const snapshot=(paidAt:string|null)=>JSON.stringify({version:1,coupons:[],fees:[],shipping:[],payment:{paidAt}});
 const seed=async(id:string,paidAt:string|null)=>{await f.db.insert(web).values({id,source:'lock',externalId:id,orderNo:'WEB_'+id,registerId:f.registerId,status:'on-hold',total:100000,currency:'VND',paymentMethod:'SePay QR',orderedAt:'2026-10-01T00:00:00Z',orderedAtVerified:true,updatedAt:f.stamp,financialSnapshot:snapshot(paidAt)});};
 await seed('legacy',null);await seed('partial',null);await seed('woo','2026-11-08T03:00:00Z');
 const legacy=await f.incoming('WEB_LEGACY_PROOF');assert.equal((await f.confirm(legacy.id,f.choice('web:legacy'))).status,200);
 const view=async(id:string)=>{const r=await f.call('/orders/web:'+id,f.mgr);assert.equal(r.status,200,JSON.stringify(r.data));return r.data.document;};
 assert.equal((await view('legacy')).paid,100000);assert.equal((await view('woo')).paid,null,'Woo đã paid chỉ là claim');
 for(const id of ['partial','woo']){
  const e=await f.incoming('WEB_ALLOC_'+id,60000);
  const r=await f.call(endpoint(e.id),f.mgr,'POST',{clientKey:crypto.randomUUID(),expectedRevision:0,lines:[{targetId:'web:'+id,amount:30000,paymentReviewed:true}]});assert.equal(r.status,200,JSON.stringify(r.data));
  assert.deepEqual([(await view(id)).paid,(await view(id)).outstanding],[30000,70000]);
  const original=(await f.db.select().from(web).where(eq(web.id,id)))[0]!;
  assert.equal(suggestedWebCod(original,await readWebSepayPaidAt(f.db,id)),70000);
  assert.equal((await f.db.select().from(customerPayments)).length,0,'web không tạo phiếu CRM');
  const summary=(await f.call(endpoint(e.id),f.mgr)).data;
  const removed=await f.call(endpoint(e.id)+'/'+summary.allocations[0].id+'/void',f.mgr,'POST',{expectedRevision:summary.revision,reason:'Sửa nhầm chứng từ'});assert.equal(removed.status,200,JSON.stringify(removed.data));
  assert.equal((await view(id)).paid,id==='woo'?null:0);
 }
 const list=(await f.call('/orders?source=web',f.mgr)).data;assert.equal(list.summary.paid,100000);
 const board=(await f.call(`/pos/orders?registerId=${f.registerId}&source=web`,f.mgr)).data;assert.equal(board.orders.find((o:any)=>o.webOrderId==='legacy'||o.id==='legacy'||o.id==='web:legacy')?.paid,100000);
});
test('same revision with different keys: one wins; per-target scope and revoke are rechecked, failed batch makes no receipt',async()=>{
 const f=await setupSepay(),a=await f.order('ALLOC_RACE'),e=await f.incoming('ALLOC_RACE_BANK');
 const send=(clientKey:string)=>f.call(endpoint(e.id),f.mgr,'POST',{clientKey,expectedRevision:0,lines:[{targetId:a.id,amount:1000}]});
 const rs=await Promise.all([send(crypto.randomUUID()),send(crypto.randomUUID())]);assert.deepEqual(rs.map(r=>r.status).sort(),[200,409]);
 await f.db.update(employees).set({positionId:'sale-admin'}).where(eq(employees.id,'emp'));
 await f.db.insert(positionPermissions).values(['page.sepay','sepay.reconcile-incoming'].map(permission=>({positionId:'sale-admin',permission}))).onConflictDoNothing();
 await f.db.insert(web).values({id:'scope-web',source:'lock',externalId:'scope-web',orderNo:'SCOPE_ALLOC',registerId:f.registerId,status:'on-hold',total:100000,orderedAt:f.stamp,updatedAt:f.stamp});
 const incoming=await f.incoming('ALLOC_SCOPE_BANK',50000);
 assert.equal((await f.call(endpoint(incoming.id),f.emp,'POST',{clientKey:crypto.randomUUID(),expectedRevision:0,lines:[{targetId:a.id,amount:100},{targetId:'web:scope-web',amount:100}]})).status,404);
 assert.equal((await f.db.select().from(customerPayments)).length,1);
 await f.db.insert(positionPermissions).values({positionId:'sale-admin',permission:'sepay.reconcile-all-stores'});
 const payload={clientKey:crypto.randomUUID(),expectedRevision:0,lines:[{targetId:'web:scope-web',amount:100,paymentReviewed:true}]};
 assert.equal((await f.call(endpoint(incoming.id),f.emp,'POST',payload)).status,200);
 await f.db.delete(positionPermissions).where(and(eq(positionPermissions.positionId,'sale-admin'),eq(positionPermissions.permission,'sepay.reconcile-all-stores')));
 assert.equal((await f.call(endpoint(incoming.id),f.emp)).status,404);assert.equal((await f.call(endpoint(incoming.id),f.emp,'POST',payload)).status,404);
 assert.equal((await f.call('/sepay/transactions/'+incoming.id,f.emp)).status,404);
});
test('canonical contract alias duplicates are rejected; linking an existing receipt and unallocating never creates or voids the source receipt',async()=>{
 const f=await setupSepay(),o=await f.order('ALLOC_RECEIPT'),e=await f.incoming('ALLOC_RECEIPT_BANK');
 await f.db.insert(salesContracts).values({id:'alloc-contract',orderId:o.id,contractNo:'HD_ALLOC',legalEntity:'BN',createdBy:'mgr',createdAt:f.stamp,updatedAt:f.stamp});
 assert.equal((await f.call(endpoint(e.id),f.mgr,'POST',{clientKey:crypto.randomUUID(),expectedRevision:0,lines:[{targetId:o.id,amount:1},{targetId:'contract:alloc-contract',amount:1}]})).status,400);
 await f.db.insert(customerPayments).values({id:'alloc-existing',orderId:o.id,amount:100000,method:'transfer',paidAt:'2026-11-08',paymentSource:'manual',createdBy:'mgr',createdAt:f.stamp});
 const candidates=await f.call('/sepay/transactions/'+e.id+'/allocation-candidates?q=ALLOC_RECEIPT',f.mgr);assert.equal(candidates.status,200,JSON.stringify(candidates.data));assert.equal(candidates.data.candidates[0].outstanding,0);assert.equal(candidates.data.candidates[0].existingPayments[0].id,'alloc-existing');
 const payload={clientKey:crypto.randomUUID(),expectedRevision:0,lines:[{targetId:o.id,amount:100000,existingPaymentId:'alloc-existing'}]};
 assert.equal((await f.call(endpoint(e.id),f.mgr,'POST',payload)).status,200);
 const d=(await f.call(endpoint(e.id),f.mgr)).data;assert.equal((await f.call(endpoint(e.id)+'/'+d.allocations[0].id+'/void',f.mgr,'POST',{expectedRevision:d.revision,reason:'Chọn lại đúng phân bổ'})).status,200);
 assert.equal((await f.db.select().from(customerPayments))[0]!.voidedAt,null);
 assert.equal((await f.call(endpoint(e.id),f.mgr,'POST',{...payload,clientKey:crypto.randomUUID(),expectedRevision:2})).status,200);
 assert.equal((await f.db.select().from(customerPayments)).length,1);
});
test('partial allocation locks legacy matching; new keys with stale revision and duplicate aliases are rejected',async()=>{
 const f=await setupSepay(),a=await f.order('ALLOC_PARTIAL'),b=await f.order('ALLOC_OTHER'),e=await f.incoming('ALLOC_PARTIAL_BANK',100000);
 const payload={clientKey:crypto.randomUUID(),expectedRevision:0,lines:[{targetId:a.id,amount:30000}]};
 assert.equal((await f.call(endpoint(e.id),f.mgr,'POST',payload)).status,200);
 assert.equal((await f.confirm(e.id,f.choice(b.id))).status,409);
 const replay=await ingestPayment(f.env,{providerId:e.providerId,amount:e.amount,accountNumber:e.accountNumber,transactionAt:e.transactionAt,transferType:'in',content:e.content,payload:e.payload});
 assert.equal(replay.duplicate,true);assert.equal((await f.db.select().from(customerPayments)).length,1,'worker không tạo thu sau marker');
 const bankView=await f.call('/sepay/transactions/'+e.id,f.mgr);assert.equal(bankView.status,200);assert.equal(bankView.data.transaction.status,'review');
 assert.equal((await f.call(endpoint(e.id),f.mgr,'POST',{...payload,clientKey:crypto.randomUUID()})).status,409);
 assert.equal((await f.call(endpoint(e.id),f.mgr,'POST',{clientKey:crypto.randomUUID(),expectedRevision:1,lines:[{targetId:b.id,amount:1},{targetId:b.id,amount:2}]})).status,400);
 const receipt=(await f.db.select().from(customerPayments))[0]!;
 assert.equal((await f.call(`/payments/${receipt.id}/void`,f.mgr,'POST',{reason:'Sửa nhầm phân bổ'})).status,409);
 const d=(await f.call(endpoint(e.id),f.mgr)).data,allocation=d.allocations[0];
 const v=await f.call(endpoint(e.id)+'/'+allocation.id+'/void',f.mgr,'POST',{expectedRevision:d.revision,reason:'Đối soát nhầm đơn'});assert.equal(v.status,200,JSON.stringify(v.data));
 assert.equal((await f.call(endpoint(e.id),f.mgr)).data.remaining,100000);
 assert.ok((await f.db.select().from(customerPayments).where(eq(customerPayments.id,receipt.id)))[0]!.voidedAt);
 assert.equal((await f.confirm(e.id,f.choice(b.id))).status,409,'marker vẫn chặn sau khi gỡ');
});

test('GHN allocation filter finds shipped orders across channels without duplicating split deliveries',async()=>{
 const f=await setupSepay(),event=await f.incoming('GHN_FILTER');
 const crm=await f.order('CRM_GHN'),pos=await f.order('POS_GHN',{channel:'pos',shiftId:(await f.open()).id}),
  unknown=await f.order('POS_NO_SHIFT',{channel:'pos'}),other=await f.order('OTHER');
 for(const [i,order] of [crm,crm,pos,unknown,other].entries()){
  await f.db.insert(deliveries).values({id:'ship'+i,deliveryNo:'ship'+i,orderId:order.id,plannedDate:'2026-11-08',carrier:order===other?'Khác':'GHN',createdBy:'emp',createdAt:f.stamp,updatedAt:f.stamp});
 }
 for(const id of ['with-code','without-code']){
  await f.db.insert(web).values({id,source:'lock',externalId:id,orderNo:id,registerId:f.registerId,status:'on-hold',total:100000,currency:'VND',ghnOrderCode:id==='with-code'?'GHN123':'',orderedAt:f.stamp,updatedAt:f.stamp});
 }
 const r=await f.call('/sepay/transactions/'+event.id+'/allocation-candidates?source=ghn',f.mgr);
 assert.equal(r.status,200,JSON.stringify(r.data));
 assert.deepEqual(r.data.candidates.map((row:{targetId:string})=>row.targetId).sort(),[crm.id,pos.id,'web:with-code'].sort());
});

for(const channel of ['crm','web'])for(const route of ['confirm','allocate']){
 test('Non-POS '+channel+' '+route+' accepts historical SePay local time and explicit offsets',async()=>{
  const f=await setupSepay();
  await f.db.update(posRegisters).set({name:'Cửa hàng LocknLock'}).where(eq(posRegisters.id,f.registerId));
  for(const [i,transactionDate] of ['2026-11-08T10:00:00','2026-11-08 10:00:00','2026-11-01T01:30:00-04:00','2026-11-01T01:30:00-05:00'].entries()){
   const id='historic'+i;
   let targetId='web:'+id;
   if(channel==='web')await f.db.insert(web).values({id,source:'lock',externalId:id,orderNo:'WEB_'+id,registerId:f.registerId,status:'on-hold',total:100000,currency:'VND',paymentMethod:'SePay QR',orderedAt:'2026-10-01T00:00:00Z',orderedAtVerified:true,updatedAt:f.stamp});
   else targetId=(await f.order('HIST_'+i)).id;
   const e=await f.incoming('BANK HISTORICAL '+i,100000,{transactionDate});
   assert.equal(e.transactionAt,['2026-11-08T03:00:00.000Z','2026-11-08T03:00:00.000Z','2026-11-01T05:30:00.000Z','2026-11-01T06:30:00.000Z'][i]);
   const post=()=>f.call(endpoint(e.id),f.mgr,'POST',{clientKey:crypto.randomUUID(),expectedRevision:0,lines:[{targetId,amount:e.amount,paymentReviewed:true}]});
   const preview=await f.call('/sepay/orders/'+targetId+'?transactionId='+e.id,f.mgr);
   assert.equal(preview.status,200,JSON.stringify(preview.data));
   const result=route==='confirm'?await f.confirm(e.id,f.choice(targetId)):await post();
   assert.equal(result.status,200,transactionDate+JSON.stringify(result.data));
   assert.equal((await post()).status,409);
  }
 });
}
