import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setupSepay} from '../helpers/sepay-fixture.ts';
import {customerPayments,deliveries,salesOrders} from '../../src/modules/sales/schema.ts';
import {sepayTransactions} from '../../src/modules/integrations/schema.ts';
import {syncPosLockGhn} from '../../src/modules/sales/api/pos-ghn-sync.ts';
import {netReceivables} from '../../src/modules/sales/api/pos-return-credit.ts';
import {positionPermissions} from '../../src/modules/staff/schema.ts';
import {posGhnFeeHint} from '../../src/modules/sales/domain/pos-ghn-fee-hint.ts';

test('POS COD: actual bank +/-100 stays a GHN difference, never changes customer receipt; replay, undo and tracking guards',async()=>{
 const f=await setupSepay(),shift=await f.open();let code='';
 f.env.ghnToken='fixture';f.env.ghnFetch=async()=>Response.json({code:200,data:{order_code:code,total_fee:5000,status:'delivered',is_partial_return:false,partial_return_code:''}});
 for(const amount of [95000,94900,95100,100000]){
  code='GHN'+amount;const fee=amount===100000?0:5000;
  const made=await f.call('/pos/checkout',f.emp,'POST',f.cart(shift.id,{pricePolicyId:'retail',rows:[{sku:'00123',qty:1,discountType:'percent',discountValue:0}],fulfillmentMode:'cod',delivery:{address:'123 Test',receiverName:'Test',receiverPhone:'0901234567',plannedDate:'2026-11-27',ghnProvinceId:202,ghnDistrictId:1442,ghnWardCode:'20101',ghnWeight:800}}));
  assert.equal(made.status,201,JSON.stringify(made.data));await syncPosLockGhn(f.env);
  // Preserve coverage for receipts produced by the old GHN flow.
  const legacyDelivery=(await f.db.select().from(deliveries).where(eq(deliveries.orderId,made.data.id)))[0]!;
  await f.db.insert(customerPayments).values({id:crypto.randomUUID(),orderId:made.data.id,customerId:f.customerId,deliveryId:legacyDelivery.id,amount:100000,method:'other',paymentSource:'ghn_cod',reference:code,paidAt:'2026-11-27',createdBy:'emp',createdAt:f.stamp});
  const oid=made.data.id,[p]=await f.db.select().from(customerPayments).where(eq(customerPayments.orderId,oid));
  const [d]=await f.db.select().from(deliveries).where(eq(deliveries.orderId,oid));assert.equal(d!.shippingFee,0);
  const e=await f.incoming('GHN fixture',amount),path=`/sepay/transactions/${e.id}/allocations`;
  const candidate=async()=>(await f.call(`/sepay/transactions/${e.id}/allocation-candidates`,f.mgr)).data.candidates.find((c:any)=>c.targetId===oid);
  assert.equal((await candidate()).ghnFeeHint,5000);
  await f.db.update(deliveries).set({shippingFee:7000}).where(eq(deliveries.id,d!.id));assert.equal((await candidate()).ghnFeeHint,7000,'keep the positive fee recorded on the delivery');
  await f.db.update(deliveries).set({shippingFee:0}).where(eq(deliveries.id,d!.id));
  const body={clientKey:crypto.randomUUID(),expectedRevision:0,lines:[{targetId:oid,existingPaymentId:p!.id,amount,ghnFee:fee,expectedAmount:100000,differenceConfirmed:true}]};
  if(amount!==95000&&amount!==100000)assert.equal((await f.call(path,f.mgr,'POST',{...body,lines:[{...body.lines[0],differenceConfirmed:false}]})).status,400);
  await f.db.update(deliveries).set({trackingCode:'NEW'}).where(eq(deliveries.id,d!.id));assert.equal((await candidate()).ghnFeeHint,0);assert.equal((await f.call(path,f.mgr,'POST',body)).status,409);
  await f.db.update(deliveries).set({trackingCode:code,carrier:'Nhất Tín'}).where(eq(deliveries.id,d!.id));assert.equal((await candidate()).ghnFeeHint,0);assert.equal((await f.call(path,f.mgr,'POST',body)).status,409);
  await f.db.update(deliveries).set({carrier:'GHN',status:'cancelled'}).where(eq(deliveries.id,d!.id));assert.equal((await f.call(path,f.mgr,'POST',body)).status,409,'cancelled shipment cannot reconcile COD');
  await f.db.update(deliveries).set({status:'delivered'}).where(eq(deliveries.id,d!.id));
  if(amount===95000)await f.db.update(customerPayments).set({deliveryId:null}).where(eq(customerPayments.id,p!.id)); // Legacy receipt with matching reference remains valid.
  if(amount===94900){
   await f.db.delete(positionPermissions).where(eq(positionPermissions.positionId,'accounting'));
   await f.db.insert(positionPermissions).values(['page.sepay','sepay.reconcile-incoming'].map(permission=>({positionId:'accounting',permission})));
   assert.equal((await f.call(path,f.accountant,'POST',body)).status,403,'reconcile alone cannot approve GHN discrepancy');
   await f.db.insert(positionPermissions).values({positionId:'accounting',permission:'sepay.replace-mismatch-receipt'});
  }
  const bookPath='/cashbook?from=2026-11-01&to=2026-11-30';
  const bookBefore=(await f.call(bookPath,f.mgr)).data.totals;
  for(let i=0;i<2;i++){const r=await f.call(path,amount===94900?f.accountant:f.mgr,'POST',body);assert.equal(r.status,200,JSON.stringify(r.data));}
  assert.deepEqual((await f.call(bookPath,f.mgr)).data.totals,bookBefore,'linking GHN COD adds no receipt to cashbook');
  const s=(await f.call(path,f.mgr)).data;assert.equal(s.remaining,0);assert.equal(s.allocations.length,1);assert.equal(s.allocations[0].difference,amount+fee-100000);assert.equal(s.allocations[0].settlementKind,'ghn_cod');assert.equal(s.allocations[0].ghnCode,code);
  assert.equal(s.allocations[0].createdReceipt,false);assert.equal(s.allocations[0].feePaymentId,null);
  assert.equal((await netReceivables(f.db,[oid],'2026-11-27')).get(oid)!.balance,0);
  const receipts=await f.db.select().from(customerPayments).where(eq(customerPayments.orderId,oid));assert.equal(receipts.length,1);assert.equal(receipts[0]!.amount,100000);assert.equal(receipts[0]!.voidedAt,null);
  assert.equal((await f.db.select().from(sepayTransactions).where(eq(sepayTransactions.id,e.id)))[0]!.amount,amount);
  const second=await f.incoming('second payout',amount);assert.equal((await f.call(`/sepay/transactions/${second.id}/allocations`,f.mgr,'POST',{...body,clientKey:crypto.randomUUID()})).status,409);
  assert.equal((await f.call(path+'/'+s.allocations[0].id+'/void',f.mgr,'POST',{expectedRevision:s.revision,reason:'QA undo'})).status,200);
  const undone=(await f.call(path,f.mgr)).data;assert.equal(undone.remaining,amount);assert.ok(undone.allocations[0].voidedAt);assert.equal(undone.allocations[0].difference,amount+fee-100000);
  assert.equal((await netReceivables(f.db,[oid],'2026-11-27')).get(oid)!.balance,0);assert.equal((await f.db.select().from(customerPayments).where(eq(customerPayments.id,p!.id)))[0]!.voidedAt,null);
 }
});

test('POS fee hint is advisory and requires the same GHN code, including zero and manual carriers',()=>{
 const snapshot=(ghn:any,deliveryMethod?:any)=>JSON.stringify({ghn,deliveryMethod});
 assert.equal(posGhnFeeHint(snapshot({orderCode:'ABC',fee:5000}),'abc'),5000);
 for(const fee of [0,-1,1.5,'5000',null])assert.equal(posGhnFeeHint(snapshot({orderCode:'ABC',fee}),'ABC'),0);
 assert.equal(posGhnFeeHint(snapshot({orderCode:'OLD',fee:5000}),'NEW'),0);
 assert.equal(posGhnFeeHint(snapshot({orderCode:'ABC',fee:5000},{method:'nhat_tin'}),'ABC'),0);
 assert.equal(posGhnFeeHint('{bad','ABC'),0);
 assert.equal(posGhnFeeHint(null,'ABC',7000),7000);
 assert.equal(posGhnFeeHint(snapshot({orderCode:'ABC',fee:5000}),'ABC',7000),7000);
 assert.equal(posGhnFeeHint(JSON.stringify({fees:{shippingFee:9000}}),'ABC'),0,'customer shipping is never a carrier fee hint');
});

test('GHN delivered waits for periodic bank payout: two orders, explicit fees, atomic replay-safe settlement',async()=>{
 const f=await setupSepay(),shift=await f.open();let code='';
 f.env.ghnToken='fixture';f.env.ghnFetch=async(url,init)=>{
  const lookup=String(url).endsWith('/detail');
  const waybill=lookup?JSON.parse(String(init?.body)).order_code:code;
  return Response.json({code:200,data:{order_code:waybill,total_fee:5000,...(lookup?{status:'delivered',is_partial_return:false,partial_return_code:''}:{})}});
 };
 const ids:string[]=[];
 for(let i=0;i<2;i++){
  code='PERIOD'+i;
  const made=await f.call('/pos/checkout',f.emp,'POST',f.cart(shift.id,{pricePolicyId:'retail',rows:[{sku:'00123',qty:1,discountType:'percent',discountValue:0}],fulfillmentMode:'cod',delivery:{address:'123 Test',receiverName:'Test',receiverPhone:'0901234567',plannedDate:'2026-11-27',ghnProvinceId:202,ghnDistrictId:1442,ghnWardCode:'20101',ghnWeight:800}}));
  assert.equal(made.status,201,JSON.stringify(made.data));ids.push(made.data.id);
 }
 const e=await f.incoming('CTCP DICH VU GIAO HANG NHANH-TEST periodic payout',195000),path=`/sepay/transactions/${e.id}/allocations`;
 const body={clientKey:crypto.randomUUID(),expectedRevision:0,lines:ids.map((targetId,i)=>({targetId,amount:i===0?95000:100000,ghnFee:i===0?5000:0,expectedAmount:100000,ghnCode:'PERIOD'+i,ghnPayoutConfirmed:true}))};
 assert.equal((await f.call(path,f.mgr,'POST',body)).status,409,'not delivered yet');
 const sync=await syncPosLockGhn(f.env);assert.deepEqual(sync.errors,[]);assert.equal(sync.updated,2);
 assert.equal((await f.db.select().from(customerPayments)).length,0,'delivery is not bank payment');
 for(const id of ids)assert.equal((await netReceivables(f.db,[id],'2026-11-27')).get(id)!.balance,100000);
 const bad=await f.incoming('Khach chuyen tien GHN',195000);
 assert.equal((await f.call(`/sepay/transactions/${bad.id}/allocations`,f.mgr,'POST',body)).status,409,'customer transfer is not GHN payout');
 for(const patch of [{ghnCode:'WRONG'},{ghnCode:''},{ghnPayoutConfirmed:false}]){
  assert.equal((await f.call(path,f.mgr,'POST',{...body,lines:[{...body.lines[0],...patch},body.lines[1]]})).status,409);
 }
 assert.equal((await f.db.select().from(customerPayments)).length,0,'failed evidence checks create nothing');
 for(let i=0;i<2;i++){
  const result=await f.call(path,f.mgr,'POST',body);assert.equal(result.status,200,JSON.stringify(result.data));
 }
 const payments=await f.db.select().from(customerPayments);
 assert.equal(payments.length,3);assert.equal(payments.filter(p=>p.paymentSource==='sepay_allocation').reduce((n,p)=>n+p.amount,0),195000);
 assert.equal(payments.filter(p=>p.paymentSource==='ghn_fee_offset').reduce((n,p)=>n+p.amount,0),5000);
 for(const id of ids)assert.equal((await netReceivables(f.db,[id],'2026-11-27')).get(id)!.balance,0);
 const summary=(await f.call(path,f.mgr)).data;
 assert.deepEqual(summary.allocations.map((a:any)=>a.ghnCode).sort(),['PERIOD0','PERIOD1']);
 assert.ok(summary.allocations.every((a:any)=>a.settlementKind==='ghn_cod'));
 assert.ok(payments.filter(p=>p.paymentSource==='sepay_allocation').every(p=>p.reference.includes('PERIOD')));
 const other=await f.incoming('second payout',195000);
 assert.equal((await f.call(`/sepay/transactions/${other.id}/allocations`,f.mgr,'POST',{...body,clientKey:crypto.randomUUID()})).status,409);
});

test('ordinary POS transfer still links its existing receipt without GHN payout evidence',async()=>{
 const f=await setupSepay(),shift=await f.open();
 const o=await f.order('POS_ORDINARY',{channel:'pos',shiftId:shift.id});
 const id=crypto.randomUUID();
 await f.db.insert(customerPayments).values({id,orderId:o.id,customerId:f.customerId,amount:100000,method:'transfer',paymentSource:'pos_transfer',paidAt:'2026-11-08',createdBy:'emp',createdAt:'2026-11-08T00:00:00Z'});
 const e=await f.incoming('Customer transfer',100000);
 const result=await f.call(`/sepay/transactions/${e.id}/allocations`,f.mgr,'POST',{clientKey:crypto.randomUUID(),expectedRevision:0,lines:[{targetId:o.id,existingPaymentId:id,amount:100000}]});
 assert.equal(result.status,200,JSON.stringify(result.data));
 assert.equal((await f.db.select().from(customerPayments)).length,1);
});

test('mixed GHN payout: preserve unlinked POS deposit and legacy receipt, settle only remaining COD once',async()=>{
 const f=await setupSepay(),shift=await f.open();
 const fresh=await f.order('DEPOSIT_GHN',{channel:'pos',shiftId:shift.id,fulfillmentMode:'cod',status:'delivered'});
 const old=await f.order('LEGACY_GHN',{channel:'pos',shiftId:shift.id,fulfillmentMode:'cod',status:'delivered'});
 for(const [o,code,cod] of [[fresh,'DEP123',60000],[old,'OLD123',100000]] as const){
  await f.db.insert(deliveries).values({id:crypto.randomUUID(),deliveryNo:code,createdBy:'emp',orderId:o.id,status:'delivered',carrier:'GHN',trackingCode:code,codAmount:cod,plannedDate:'2026-11-08',createdAt:f.stamp,updatedAt:f.stamp});
 }
 await f.db.insert(customerPayments).values([
  {id:'deposit',orderId:fresh.id,customerId:f.customerId,amount:40000,method:'transfer',paymentSource:'pos_transfer',paidAt:'2026-11-08',createdBy:'emp',createdAt:f.stamp},
  {id:'legacy',orderId:old.id,customerId:f.customerId,amount:100000,method:'other',paymentSource:'ghn_cod',reference:'OLD123',paidAt:'2026-11-08',createdBy:'emp',createdAt:f.stamp},
 ]);
 const before=await f.db.select().from(customerPayments);
 const e=await f.incoming('CTCP DICH VU GIAO HANG NHANH-TEST',155000),path=`/sepay/transactions/${e.id}/allocations`;
 const body={clientKey:crypto.randomUUID(),expectedRevision:0,lines:[
  {targetId:fresh.id,amount:55000,ghnFee:5000,expectedAmount:60000,ghnCode:'DEP123',ghnPayoutConfirmed:true},
  {targetId:old.id,amount:100000,existingPaymentId:'legacy',expectedAmount:100000},
 ]};
 for(let i=0;i<2;i++){const r=await f.call(path,f.mgr,'POST',body);assert.equal(r.status,200,JSON.stringify(r.data));}
 const after=await f.db.select().from(customerPayments);
 assert.equal(after.length,4);
 for(const p of before)assert.deepEqual(after.find(x=>x.id===p.id),p);
 assert.equal(after.find(p=>p.paymentSource==='sepay_allocation')!.amount,55000);
 assert.equal(after.find(p=>p.paymentSource==='ghn_fee_offset')!.amount,5000);
 assert.equal((await netReceivables(f.db,[fresh.id],'2026-11-08')).get(fresh.id)!.balance,0);
 const summary=(await f.call(path,f.mgr)).data;
 assert.equal(summary.remaining,0);assert.ok(summary.allocations.every((a:any)=>a.paymentId!=='deposit'));
});

test('two waybills on one order: another bank event cannot reuse an active waybill; void permits reuse',async()=>{
 const f=await setupSepay(),shift=await f.open();
 const o=await f.order('TWO_GHN',{channel:'pos',shiftId:shift.id,fulfillmentMode:'cod',status:'delivered',total:200000,subtotal:200000});
 for(const code of ['SHIP_A','SHIP_B'])await f.db.insert(deliveries).values({id:crypto.randomUUID(),deliveryNo:code,createdBy:'emp',orderId:o.id,status:'delivered',carrier:'GHN',trackingCode:code,codAmount:100000,plannedDate:'2026-11-08',createdAt:f.stamp,updatedAt:f.stamp});
 const incoming=()=>f.incoming('CTCP DICH VU GIAO HANG NHANH-TEST',95000);
 const a=await incoming(),b=await incoming(),duplicate=await incoming();
 const path=(id:string)=>`/sepay/transactions/${id}/allocations`;
 const body=(code:string,revision=0)=>({clientKey:crypto.randomUUID(),expectedRevision:revision,lines:[{targetId:o.id,amount:95000,ghnFee:5000,expectedAmount:100000,ghnCode:code,ghnPayoutConfirmed:true}]});
 assert.equal((await f.call(path(a.id),f.mgr,'POST',body('SHIP_A'))).status,200);
 assert.equal((await netReceivables(f.db,[o.id],'2026-11-08')).get(o.id)!.balance,100000);
 const blocked=await f.call(path(duplicate.id),f.mgr,'POST',body('SHIP_A'));
 assert.equal(blocked.status,409);assert.match(blocked.data.error,/Vận đơn GHN đã/);
 assert.equal((await f.db.select().from(customerPayments)).length,2,'duplicate transaction rolls back all receipts');
 assert.equal((await f.call(path(b.id),f.mgr,'POST',body('SHIP_B'))).status,200);
 const summary=(await f.call(path(a.id),f.mgr)).data;
 const undo=await f.call(path(a.id)+'/'+summary.allocations[0].id+'/void',f.mgr,'POST',{expectedRevision:summary.revision,reason:'Fixture đối soát lại'});
 assert.equal(undo.status,200,JSON.stringify(undo.data));
 assert.equal((await netReceivables(f.db,[o.id],'2026-11-08')).get(o.id)!.balance,100000);
 const again=await f.call(path(duplicate.id),f.mgr,'POST',body('SHIP_A'));
 assert.equal(again.status,200,JSON.stringify(again.data));
 assert.equal((await netReceivables(f.db,[o.id],'2026-11-08')).get(o.id)!.balance,0);
});

test('legacy COD allocation without comparison metadata still reserves its waybill',async()=>{
 const {sepayAllocationBatches}=await import('../../src/modules/sales/sepay-allocation-schema.ts');
 const f=await setupSepay(),shift=await f.open();
 const o=await f.order('LEGACY_RESERVED',{channel:'pos',shiftId:shift.id,fulfillmentMode:'cod',status:'delivered',total:200000,subtotal:200000});
 await f.db.insert(deliveries).values({id:'legacy-shipment',deliveryNo:'LEGACY_SHIP',createdBy:'emp',orderId:o.id,status:'delivered',carrier:'GHN',trackingCode:'LEGACY_SHIP',codAmount:100000,plannedDate:'2026-11-08',createdAt:f.stamp,updatedAt:f.stamp});
 await f.db.insert(customerPayments).values({id:'old-cod',orderId:o.id,deliveryId:'legacy-shipment',customerId:f.customerId,amount:100000,method:'other',paymentSource:'ghn_cod',reference:'LEGACY_SHIP',paidAt:'2026-11-08',createdBy:'emp',createdAt:f.stamp});
 const old=await f.incoming('CTCP DICH VU GIAO HANG NHANH-OLD',100000);
 const r=await f.call(`/sepay/transactions/${old.id}/allocations`,f.mgr,'POST',{clientKey:crypto.randomUUID(),expectedRevision:0,lines:[{targetId:o.id,amount:100000,existingPaymentId:'old-cod'}]});
 assert.equal(r.status,200,JSON.stringify(r.data));
 await f.db.update(sepayAllocationBatches).set({result:'{}'});
 const incoming=await f.incoming('CTCP DICH VU GIAO HANG NHANH-NEW',100000);
 const duplicate=await f.call(`/sepay/transactions/${incoming.id}/allocations`,f.mgr,'POST',{clientKey:crypto.randomUUID(),expectedRevision:0,lines:[{targetId:o.id,amount:100000,ghnCode:'LEGACY_SHIP',ghnPayoutConfirmed:true}]});
 assert.equal(duplicate.status,409);assert.match(duplicate.data.error,/Vận đơn GHN đã/);
 assert.equal((await f.db.select().from(customerPayments)).length,1);
});
