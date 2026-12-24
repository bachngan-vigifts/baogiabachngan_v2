import {sepayTransactions as bank} from '../../src/modules/integrations/schema.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {and,eq} from 'drizzle-orm';
import {readFileSync} from 'node:fs';
import {promotionFixture,PROGRAM,GIFT} from '../helpers/pos-promotion-fixture.ts';
import {calculateCart,reservedBySku} from '../../src/modules/sales/api/pos-store.ts';
import {products,productPrices} from '../../src/modules/catalog/schema.ts';
import {posPromotionPrograms} from '../../src/modules/sales/promotion-schema.ts';
import {salesOrders,salesOrderLines,customerPayments,deliveries} from '../../src/modules/sales/schema.ts';
import {stockBalances,stockMoves} from '../../src/modules/inventory/schema.ts';
import {cashDrawers} from '../../src/modules/sales/cash-schema.ts';
import {posShifts,posRegisters,posPaymentRequests} from '../../src/modules/sales/pos-schema.ts';
const ok=(r:any,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.data));return r.data;};

test('gift eligibility uses strictly greater post-discount/VAT goods; fees cannot qualify; register scoping and manager versioned configuration',async()=>{
 const f=await promotionFixture();
 const preview=async(extra={})=>ok(await f.call('/pos/preview',f.emp,'POST',f.body(extra)));
 const p=await preview();assert.equal(p.total,1080000);assert.equal(p.promotion.applied,true);assert.equal(p.lines[1].sku,GIFT);assert.equal(p.lines[1].total,0);
 assert.equal((await f.call('/pos/promotions?registerId='+f.registerId,f.other)).status,403,'Lock cashier cannot read Minh Long program');
 assert.equal((await f.call('/pos/promotions?registerId='+f.registerId)).status,401);
 assert.equal((await preview({rows:[{sku:'00123',qty:9}],shippingFee:200000})).promotion.applied,false);
 assert.equal((await preview({voucher:{code:'TEST',type:'amount',value:100000}})).promotion.applied,false);
 assert.equal((await preview({promotionOptOutReason:'Khách từ chối nhận quà'})).lines.length,1);
 assert.equal((await f.call('/pos/preview',f.emp,'POST',f.body({promotionOptOutReason:'x'}))).status,400);
 await f.db.update(productPrices).set({price:1000000}).where(and(eq(productPrices.sku,'00123'),eq(productPrices.policyId,'retail-vat')));
 assert.equal((await preview({rows:[{sku:'00123',qty:1}]})).promotion.applied,false,'equal threshold is not eligible');
 await f.db.update(productPrices).set({price:1000001}).where(and(eq(productPrices.sku,'00123'),eq(productPrices.policyId,'retail-vat')));
 assert.equal((await preview({rows:[{sku:'00123',qty:1}]})).promotion.applied,true);
 await f.db.insert(cashDrawers).values({id:'other-store-drawer',name:'Két Lock kiểm thử',updatedAt:new Date().toISOString()});
 const other=ok(await f.call('/pos/registers',f.mgr,'POST',{name:'CỬA HÀNG LOCKNLOCK CẦN THƠ',cashDrawerId:'other-store-drawer',warehouseId:'pos-wh',pricePolicyId:'retail-vat',secondPricePolicyId:'retail',taxRate:8}));
 await f.db.update(posRegisters).set({cashDrawerId:'other-store-drawer'}).where(eq(posRegisters.id,other.id));
 const unrelated=await calculateCart(f.db,f.body({registerId:other.id,rows:[{sku:'00123',qty:1}]}));assert.equal(unrelated.promotion,null);assert.equal(unrelated.lines.length,1);
 assert.equal((await f.call('/pos/promotions/'+f.registerId,f.emp,'PUT',{...PROGRAM,revision:1})).status,403);
 assert.equal((await f.call('/pos/promotions/'+f.registerId,f.ncc,'PUT',{...PROGRAM,revision:1})).status,403);
 assert.equal((await f.call('/pos/promotions/'+f.registerId,f.mgr,'PUT',PROGRAM)).status,409);
 assert.equal((await f.call('/pos/promotions/'+f.registerId,f.mgr,'PUT',{...PROGRAM,revision:1,giftSku:'BAD'})).status,400);
 const next=ok(await f.call('/pos/promotions/'+f.registerId,f.mgr,'PUT',{...PROGRAM,revision:1,enabled:false}));assert.equal(next.program.revision,2);assert.equal((await preview()).promotion.applied,false);
 assert.equal((await f.call('/pos/checkout',f.emp,'POST',f.body({rows:[{sku:'00123',qty:1}]}))).data.code,'POS_PROMOTION_CHANGED');
 // Re-run only the seed statement on synthetic data: default applies to the exact verified showroom, never Lock.
 await f.db.delete(posPromotionPrograms);
 const migration=readFileSync('migrations/postgres/20261113054030_pos_promotion_programs.sql','utf8');await f.client.exec(migration.slice(migration.indexOf('INSERT INTO')));
 const seeded=await f.db.select().from(posPromotionPrograms);assert.equal(seeded.length,1);assert.equal(seeded[0]!.registerId,f.registerId);assert.equal(seeded[0]!.giftSku,GIFT);
 const declined=ok(await f.call('/pos/checkout',f.emp,'POST',f.body({rows:[{sku:'00123',qty:1}],promotionOptOutReason:'Khách từ chối nhận quà'})),201);
 assert.equal(declined.promotion.applied,false);assert.equal(declined.promotion.optOutReason,'Khách từ chối nhận quà');assert.equal(declined.lines.length,1);
 assert.equal((await f.db.select().from(stockBalances)).find(b=>b.sku===GIFT)!.qty,10,'declined gift does not issue stock');
});

test('COD reserves and dispatches both paid/gift quantities once; only monetary lines affect COD and manager edits preserve the gift snapshot',async()=>{
 const f=await promotionFixture();
 const body=f.body({fulfillmentMode:'cod',rows:[{sku:'00123',qty:9},{sku:GIFT,qty:1}],delivery:{address:'123 Đường kiểm thử',receiverName:'Khách kiểm thử',receiverPhone:'0901234567',plannedDate:'2026-11-13'}});
 const done=ok(await f.call('/pos/checkout',f.emp,'POST',body),201);assert.equal(done.total,1080000);
 assert.equal((await reservedBySku(f.db,[GIFT],'pos-wh')).get(GIFT),2);
 assert.equal((await f.db.select().from(stockBalances)).find(b=>b.sku===GIFT)!.qty,10,'COD has not issued yet');
 const order=(await f.db.select().from(salesOrders).where(eq(salesOrders.id,done.id)))[0]!;
 ok(await f.call('/orders/'+done.id+'/pos',f.mgr,'PUT',{revision:order.revision,reason:'Cập nhật ghi chú đơn có quà',note:'Giao cùng quà khuyến mãi'}));
 const detail=ok(await f.call('/orders/'+done.id,f.mgr));
 const edited=await f.call('/orders/'+done.id+'/pos',f.mgr,'PUT',{revision:detail.order.revision,reason:'Thử thay đổi hàng khuyến mãi',lines:detail.lines.map((l:any)=>({id:l.id,qty:l.qty+1,price:l.listUnitPrice??l.unitPrice,discountType:l.discountType,discountValue:l.discountValue}))});assert.equal(edited.data.code,'POS_PROMOTION_LOCKED');
 const [ship]=await f.db.select().from(deliveries).where(eq(deliveries.orderId,done.id));assert.equal(ship!.codAmount,1080000);
 ok(await f.call('/deliveries/'+ship!.id+'/status',f.mgr,'PUT',{status:'delivered',carrier:'Xe công ty',shippingFee:50000}));
 assert.equal((await f.db.select().from(stockBalances)).find(b=>b.sku===GIFT)!.qty,8);
 const after=await f.db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId,done.id));assert.ok(after.every(l=>l.deliveredQty===l.qty));
});

test('checkout includes the free gift atomically, aggregates sold+gift same SKU stock, preserves QR fingerprint and replays without a second issue',async()=>{
 const f=await promotionFixture(),body=f.body({rows:[{sku:'00123',qty:9},{sku:GIFT,qty:1}]});
 const before=ok(await f.call('/pos/preview',f.emp,'POST',body));assert.equal(before.lines.filter((l:any)=>l.sku===GIFT).length,2);assert.equal(before.total,1080000);
 const done=ok(await f.call('/pos/checkout',f.emp,'POST',body),201);assert.equal(done.total,before.total);assert.equal(done.lines.at(-1).isPromotionGift,true);assert.equal(done.promotion.revision,1);
 const balances=await f.db.select().from(stockBalances);assert.equal(balances.find(b=>b.sku===GIFT)!.qty,8);
 const lines=await f.db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId,done.id));assert.equal(lines.length,3);assert.equal(lines.at(-1)!.amount,0);assert.equal(lines.at(-1)!.deliveredQty,1);
 const replay=ok(await f.call('/pos/checkout',f.emp,'POST',body),201);assert.equal(replay.replayed,true);
 assert.equal((await f.db.select().from(customerPayments).where(eq(customerPayments.orderId,done.id))).length,1);
 assert.equal((await f.db.select().from(stockMoves).where(and(eq(stockMoves.refId,done.id),eq(stockMoves.sku,GIFT)))).length,1);
 const bill=ok(await f.call('/pos/bills/'+done.id,f.emp));assert.equal(bill.promotion.giftSku,GIFT);
 // Full cancellation returns both paid and gifted quantities but only refunds money actually paid.
 const path='/pos/orders/'+done.id+'/quick-cancel',cancelPreview=ok(await f.call(path,f.mgr));
 ok(await f.call(path,f.mgr,'POST',{key:crypto.randomUUID(),revision:cancelPreview.revision,shiftId:f.shift.id,reason:'Kiểm thử hủy bill có quà, nhận lại đủ hàng',confirmed:true,reference:''}));
 assert.equal((await f.db.select().from(stockBalances)).find(b=>b.sku===GIFT)!.qty,10);
});

test('gift shortages roll back the entire sale; return below threshold requires gift and gift has zero refund',async()=>{
 const f=await promotionFixture();await f.db.update(stockBalances).set({qty:0}).where(eq(stockBalances.sku,GIFT));
 const failed=await f.call('/pos/checkout',f.emp,'POST',f.body());assert.equal(failed.status,409);assert.equal(failed.data.code,'POS_STOCK_SHORT');assert.equal((await f.db.select().from(salesOrders)).length,0);
 await f.db.update(stockBalances).set({qty:10}).where(eq(stockBalances.sku,GIFT));
 const done=ok(await f.call('/pos/checkout',f.emp,'POST',f.body()),201),lines=await f.db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId,done.id));
 const paid=lines.find(l=>l.sku==='00123')!,gift=lines.find(l=>l.sku===GIFT)!;
 const request={key:crypto.randomUUID(),orderId:done.id,shiftId:f.shift.id,reason:'Khách trả hàng có quà tặng',lines:[{orderLineId:paid.id,qty:1}]};
 const denied=await f.call('/pos/returns',f.emp,'POST',request);assert.equal(denied.data.code,'POS_GIFT_RETURN_REQUIRED');
 const returned=ok(await f.call('/pos/returns',f.emp,'POST',{...request,lines:[...request.lines,{orderLineId:gift.id,qty:1}]}),201);
 ok(await f.call('/pos/returns/'+returned.id+'/approve',f.mgr,'POST',{}));
 const detail=ok(await f.call('/pos/returns?orderId='+done.id,f.emp));assert.ok(detail);
 ok(await f.call('/pos/returns/'+returned.id+'/receive',f.emp,'POST',{shiftId:f.shift.id,confirmed:true}));
 assert.equal(returned.total,108000,'gift does not increase refund');
});

test('QR amount excludes the gift and configuration changes invalidate stale checkout without issuing stock or duplicating receipts',async()=>{
 const f=await promotionFixture(),body=f.body();
 const preview=ok(await f.call('/pos/preview',f.emp,'POST',body)),qr=ok(await f.call('/pos/qr',f.emp,'POST',body));
 const [request]=await f.db.select().from(posPaymentRequests).where(eq(posPaymentRequests.id,qr.id));assert.equal(request!.amount,preview.total);assert.equal(request!.fingerprint,preview.fingerprint);
 assert.equal((await f.call('/pos/checkout',f.emp,'POST',{...body,method:'transfer',confirmed:true,paymentRequestId:qr.id})).status,409,'chưa có SePay');
 await f.sepayPay(qr);
 const paid=ok(await f.call('/pos/checkout',f.emp,'POST',{...body,method:'transfer',confirmed:true,paymentRequestId:qr.id}),201);
 assert.equal(paid.promotion.applied,true);assert.equal(paid.total,1080000);
 assert.equal((await f.db.select().from(customerPayments).where(eq(customerPayments.orderId,paid.id)))[0]!.paymentSource,'vietqr');
 ok(await f.call('/pos/promotions/'+f.registerId,f.mgr,'PUT',{...PROGRAM,revision:1,giftQty:2}));
 assert.equal((await f.call('/pos/checkout',f.emp,'POST',f.body())).data.code,'POS_PROMOTION_CHANGED');
 const replay=ok(await f.call('/pos/checkout',f.emp,'POST',{...body,method:'transfer',confirmed:true,paymentRequestId:qr.id}),201);assert.equal(replay.replayed,true);assert.equal(replay.promotion.giftQty,1,'saved bill retains original program');
});

test('a paid QR remains detectable after changing the free program; cash checkout cannot collect the same cart again',async()=>{
 const f=await promotionFixture(),body=f.body(),qr=ok(await f.call('/pos/qr',f.emp,'POST',body));
 const original=(await f.db.select().from(posPaymentRequests).where(eq(posPaymentRequests.id,qr.id)))[0]!;
 await f.sepayPay(qr);
 ok(await f.call('/pos/promotions/'+f.registerId,f.mgr,'PUT',{...PROGRAM,revision:1,giftQty:2}));
 const next=ok(await f.call('/pos/preview',f.emp,'POST',{...body,promotionRevision:2}));assert.equal(next.fingerprint,original.fingerprint);
 const refused=await f.call('/pos/checkout',f.emp,'POST',{...body,promotionRevision:2});assert.equal(refused.data.code,'POS_QR_ALREADY_PAID');assert.equal((await f.db.select().from(salesOrders)).length,0);
 const paid=ok(await f.call('/pos/checkout',f.emp,'POST',{...body,promotionRevision:2,method:'transfer',confirmed:true}),201);assert.equal(paid.promotion.giftQty,2);
 assert.equal((await f.db.select().from(customerPayments))[0]!.amount,1080000);assert.equal((await f.db.select().from(stockBalances)).find(b=>b.sku===GIFT)!.qty,8);
});

test('highest eligible tier wins and one tier can issue several distinct gifts',async()=>{
 const f=await promotionFixture(),giftSkus=['GT23482009000','GT23482309000','GT23482709000'];
 await f.db.insert(products).values(giftSkus.map((sku,i)=>({sku,name:'Dĩa Camellia '+i,unit:'cái',updatedAt:new Date().toISOString()})));
 const current=ok(await f.call('/pos/promotions?registerId='+f.registerId,f.mgr)).program;
 const programs=[...current.programs,{id:'camellia-2500000',title:'Minh Long · Tặng bộ 3 dĩa Camellia',enabled:true,threshold:2500000,gifts:giftSkus.map(sku=>({sku,qty:1}))}];
 const saved=ok(await f.call('/pos/promotions/'+f.registerId,f.mgr,'PUT',{revision:current.revision,programs})).program;
 assert.equal(saved.programs.length,2);assert.equal(saved.revision,2);
 const low=ok(await f.call('/pos/preview',f.emp,'POST',f.body({rows:[{sku:'00123',qty:20}],promotionRevision:2})));assert.equal(low.promotion.title,PROGRAM.title);assert.equal(low.lines.filter((l:any)=>l.isPromotionGift).length,1);
 const high=ok(await f.call('/pos/preview',f.emp,'POST',f.body({rows:[{sku:'00123',qty:24}],promotionRevision:2})));assert.equal(high.promotion.title,'Minh Long · Tặng bộ 3 dĩa Camellia');assert.deepEqual(high.lines.filter((l:any)=>l.isPromotionGift).map((l:any)=>l.sku),giftSkus);
});

test('line discount + gift requires explicit cashier proof for this invoice, QR and sale; only same-key replay succeeds',async()=>{
 const f=await promotionFixture();
 const post=(path:string,b:object,actor=f.emp)=>f.call('/pos/'+path,actor,'POST',b);
 const rows=[{sku:'00123',qty:10,discountType:'percent',discountValue:5}];
 const body=f.body({rows,giftInvoice:crypto.randomUUID()});
 const pending=ok(await post('preview',body));
 assert.equal(pending.total,1026000);
 assert.equal(pending.lines.length,1);
 assert.equal(pending.promotion.applied,false);
 assert.ok(pending.giftChallenge);
 for(const extra of [{},{acceptGift:true,giftConsent:crypto.randomUUID()},{giftConsent:pending.giftChallenge}]){
  for(const path of ['checkout','qr'])assert.equal(ok(await post(path,{...body,...extra}),409).code,'POS_GIFT_CONFIRM_REQUIRED');
 }
 const confirm={...body,acceptGift:true,giftChallenge:pending.giftChallenge};
 for(const change of [{giftChallenge:'fake'},{acceptGift:false},{giftInvoice:crypto.randomUUID()},{promotionRevision:0}])
  ok(await post('confirm-discount-gift',{...confirm,...change}),409);
 ok(await post('confirm-discount-gift',confirm,f.other),403);
 const approved={...body,giftConsent:ok(await post('confirm-discount-gift',confirm)).giftConsent};
 assert.equal(ok(await post('confirm-discount-gift',confirm)).giftConsent,approved.giftConsent);
 assert.equal(ok(await post('preview',approved)).promotion.applied,true);
 ok(await post('qr',{...approved,registerId:'other-register'}),403);
 ok(await post('checkout',{...approved,registerId:'other-register'}),403);
 for(const change of [{giftInvoice:crypto.randomUUID()},{rows:[{...rows[0],qty:11}]},{rows:[{...rows[0],discountValue:4}]},{rows:[{...rows[0],qty:9},{sku:GIFT,qty:1}]}]){
  const stale={...approved,...change};
  assert.ok(ok(await post('preview',stale)).giftChallenge);
  for(const path of ['qr','checkout'])ok(await post(path,stale),409);
 }
 assert.equal((await f.db.select().from(posPaymentRequests)).length,0);
 assert.equal((await f.db.select().from(customerPayments)).length,0);
 const qr=ok(await post('qr',approved));
 await f.sepayPay(qr);
 const sale={...approved,method:'transfer',confirmed:true,paymentRequestId:qr.id};
 const result=ok(await post('checkout',sale),201);
 assert.equal(result.total,1026000);
 assert.equal(result.lines.at(-1).isPromotionGift,true);
 assert.equal(ok(await post('checkout',sale),201).replayed,true);
 ok(await post('checkout',{...sale,key:crypto.randomUUID()}),409);
 ok(await post('confirm-discount-gift',confirm),409);
 assert.equal((await f.db.select().from(customerPayments)).length,1);
 assert.equal((await f.db.select().from(stockMoves).where(eq(stockMoves.refId,result.id))).length,2);
});

test('gift proof expires on program revision and survives failed stock check; voucher cannot bypass confirmation',async()=>{
 const f=await promotionFixture();
 const post=(path:string,b:object)=>f.call('/pos/'+path,f.emp,'POST',b);
 const b=f.body({giftInvoice:crypto.randomUUID(),voucher:{type:'amount',value:1000}});
 const approve=async(body:object)=>{
  const preview=ok(await post('preview',body));assert.ok(preview.giftChallenge);
  return ok(await post('confirm-discount-gift',{...body,giftChallenge:preview.giftChallenge,acceptGift:true})).giftConsent;
 };
 const proof=await approve(b);
 ok(await f.call('/pos/promotions/'+f.registerId,f.mgr,'PUT',{...PROGRAM,revision:1,giftQty:11}));
 const changed={...b,promotionRevision:2,giftConsent:proof};
 ok(await post('checkout',changed),409);
 ok(await post('qr',changed),409);
 changed.giftConsent=await approve(changed);
 const fail=await post('checkout',changed);
 assert.equal(fail.data.code,'POS_STOCK_SHORT');
 assert.ok(fail.status>=400);
 assert.equal((await f.db.select().from(customerPayments)).length,0);
 assert.equal(ok(await post('preview',changed)).promotion.applied,true);
 const only={...changed,promotionOptOutReason:'Chỉ áp dụng CK'};
 assert.equal(ok(await post('checkout',only),201).lines.length,1);
});

test('Manager recovers the exact paid QR with staff gift consent once, never a missing or altered decision',async()=>{
 const f=await promotionFixture();
 const post=(path:string,b:object,actor=f.emp)=>f.call('/pos/'+path,actor,'POST',b);
 const b=f.body({giftInvoice:crypto.randomUUID(),rows:[{sku:'00123',qty:10,discountType:'percent',discountValue:5}]});
 const preview=ok(await post('preview',b));
 const giftConsent=ok(await post('confirm-discount-gift',{...b,giftChallenge:preview.giftChallenge,acceptGift:true})).giftConsent;
 const approved={...b,giftConsent};
 const qr=ok(await post('qr',approved));
 assert.equal(ok(await post('qr',approved)).id,qr.id);
 ok(await post('qr',{...approved,promotionOptOutReason:'Không nhận quà'}),409);
 const [request]=await f.db.select().from(posPaymentRequests).where(eq(posPaymentRequests.id,qr.id));
 const cart=JSON.parse(request!.cart);
 const path='/pos/qr-recovery?'+new URLSearchParams({reference:cart.reservedOrderNo,shiftId:f.shift.id});
 ok(await f.call(path,f.mgr),409);
 await f.sepayPay(qr);
 ok(await f.call(path,f.emp),403);
 const recovery=ok(await f.call(path,f.mgr));
 assert.equal(recovery.amount,1026000);
 const submit=(actor=f.mgr)=>post('checkout',{qrRecovery:recovery,confirmed:true},actor);
 ok(await submit(f.emp),403);
 for(const delta of [-1,1]){
  await f.db.update(bank).set({amount:recovery.amount+delta}).where(eq(bank.id,recovery.id));
  ok(await f.call(path,f.mgr),409);ok(await submit(),409);
 }
 await f.db.update(bank).set({amount:recovery.amount}).where(eq(bank.id,recovery.id));
 ok(await post('checkout',{...approved,method:'transfer',confirmed:true,paymentRequestId:qr.id,promotionOptOutReason:'Không nhận quà'}),409);
 ok(await post('checkout',{...approved,method:'transfer',confirmed:true,paymentRequestId:qr.id,rows:[{sku:'00123',qty:10,discountValue:4}]}),409);
 ok(await post('checkout',approved,f.mgr),409);
 const [paid]=await f.db.select().from(posPaymentRequests).where(eq(posPaymentRequests.id,qr.id));
 const original=JSON.parse(paid!.cart);
 assert.equal(original.giftConsent,giftConsent);
 for(const change of [{giftSnapshot:undefined},{giftSnapshot:'{}'},{giftConsent:undefined},{giftInvoice:crypto.randomUUID()},{giftConsent:crypto.randomUUID()},{promotionOptOutReason:'Thay đổi lựa chọn'}]){
  await f.db.update(posPaymentRequests).set({cart:JSON.stringify({...original,...change})}).where(eq(posPaymentRequests.id,qr.id));
  ok(await f.call(path,f.mgr),409);ok(await submit(),409);
 }
 await f.db.update(posPaymentRequests).set({cart:paid!.cart}).where(eq(posPaymentRequests.id,qr.id));
 assert.equal((await f.db.select().from(customerPayments)).length,0);
 const results=await Promise.all([submit(),submit()]);
 const sale=ok(results[0],201);
 assert.equal(results.filter(r=>ok(r,201).replayed).length,1);
 assert.equal(sale.orderNo,cart.reservedOrderNo);
 assert.equal(sale.total,1026000);
 assert.equal(sale.lines.filter((l:any)=>l.isPromotionGift).length,1);
 assert.equal(ok(await submit(),201).replayed,true);
 assert.equal((await f.db.select().from(salesOrders)).length,1);
 assert.equal((await f.db.select().from(customerPayments)).length,1);
 assert.equal((await f.db.select().from(stockMoves).where(eq(stockMoves.refId,sale.id))).length,2);
});

for(const closed of [false,true])for(const change of [{},{giftQty:2},{enabled:false}]){
 test('paid gift snapshot '+(closed?'new':'original')+' shift '+JSON.stringify(change),async()=>{
  const f=await promotionFixture();
  const post=(path:string,b:object,actor=f.mgr)=>f.call('/pos/'+path,actor,'POST',b);
  const b=f.body({giftInvoice:crypto.randomUUID(),rows:[{sku:'00123',qty:10,discountType:'percent',discountValue:5}]});
  const {giftChallenge}=ok(await post('preview',b,f.emp));
  const {giftConsent}=ok(await post('confirm-discount-gift',{...b,giftChallenge,acceptGift:true},f.emp));
  const qr=ok(await post('qr',{...b,giftConsent},f.emp));
  await f.sepayPay(qr);
  ok(await f.call('/pos/promotions/'+f.registerId,f.mgr,'PUT',{...PROGRAM,revision:1,...change}));
  const [row]=await f.db.select().from(posPaymentRequests).where(eq(posPaymentRequests.id,qr.id));
  const qrOrderNo=JSON.parse(row!.cart).reservedOrderNo;
  let payload;
  if(closed){
   await f.db.update(posShifts).set({closedAt:new Date().toISOString(),countedCash:0,cashDifference:0,reportSnapshot:'{}'}).where(eq(posShifts.id,f.shift.id));
   const shiftId=(await f.open(f.mgr)).id;
   const list=ok(await f.call('/pos/sepay-deposit-candidates?'+new URLSearchParams({shiftId,registerId:f.registerId,amount:String(qr.amount),qrReview:'1'}),f.mgr));
   assert.equal(list.candidates.length,0);
   assert.equal(list.qrHints[0].orderNo,qrOrderNo);
   const body={...b,shiftId,method:'transfer',confirmed:true,promotionRevision:2};
   ok(await post('qr-selection-preview',{...body,qrOrderNo,rows:[{sku:'00123',qty:9}]}),409);
   const p=ok(await post('qr-selection-preview',{...body,qrOrderNo}));
   assert.equal(p.confirmedGifts[0].qty,1);
   const pick={id:p.id,providerId:p.providerId,confirmed:true,reason:'Confirmed handover and no prior receipt'};
   ok(await post('checkout',{...body,sepayDeposit:pick}),409);
   ok(await post('checkout',{...body,sepayDeposit:{...pick,qrOrderNo,handoverChecked:true}}),409);
   payload={...body,sepayDeposit:{...pick,qrOrderNo,handoverChecked:true,giftReview:p.giftReview}};
  }else{
   const qrRecovery=ok(await f.call('/pos/qr-recovery?'+new URLSearchParams({reference:qrOrderNo,shiftId:f.shift.id}),f.mgr));
   assert.equal(qrRecovery.confirmedGifts[0].qty,1);
   payload={qrRecovery,confirmed:true};
  }
  const submit=()=>post('checkout',payload);
  await f.db.update(stockBalances).set({qty:0}).where(eq(stockBalances.sku,GIFT));
  assert.match(ok(await submit(),409).error,/Không thu lại/);
  await f.db.update(stockBalances).set({qty:10}).where(eq(stockBalances.sku,GIFT));
  await f.db.update(products).set({active:false}).where(eq(products.sku,GIFT));
  assert.match(ok(await submit(),409).error,/Không thu lại/);
  assert.equal((await f.db.select().from(customerPayments)).length,0);
  assert.equal((await f.db.select().from(salesOrders)).length,0);
  await f.db.update(products).set({active:true}).where(eq(products.sku,GIFT));
  const results=await Promise.all([submit(),submit()]);
  assert.equal(results.filter(r=>ok(r,201).replayed).length,1);
  const sale=results[0]!.data;
  assert.equal(sale.total,1026000);
  assert.equal(sale.orderNo,qrOrderNo);
  assert.deepEqual(sale.lines.filter((l:any)=>l.isPromotionGift).map((l:any)=>[l.sku,l.qty]),[[GIFT,1]]);
  assert.equal(ok(await submit(),201).replayed,true);
  assert.equal((await f.db.select().from(salesOrders)).length,1);
  assert.equal((await f.db.select().from(customerPayments)).length,1);
  assert.equal((await f.db.select().from(stockMoves).where(eq(stockMoves.refId,sale.id))).length,2);
 });
}

for(const cod of [false,true])for(const change of [{},{giftQty:2},{enabled:false}]){
 test('paid deposit gift '+(cod?'COD':'counter')+' '+JSON.stringify(change),async()=>{
  const f=await promotionFixture();
  const post=(path:string,b:object,actor=f.emp)=>f.call('/pos/'+path,actor,'POST',b);
  const b=f.body({note:'Giữ hàng tại quầy',giftInvoice:crypto.randomUUID(),rows:[{sku:'00123',qty:10,discountType:'percent',discountValue:5}]});
  const {giftChallenge}=ok(await post('preview',b));
  const {giftConsent}=ok(await post('confirm-discount-gift',{...b,giftChallenge,acceptGift:true}));
  const amount=change.giftQty?1026000:50000;
  const qr=ok(await post('qr',{...b,giftConsent,depositAmount:amount}));
  const delivery={address:'123 Test',receiverName:'Khách',receiverPhone:'0901234567',plannedDate:'2026-11-25',deliveryMethod:'nhat_tin'};
  const body={...b,giftConsent,key:crypto.randomUUID(),method:'transfer',confirmed:true,paymentRequestId:qr.id,
    ...(cod?{fulfillmentMode:'cod',delivery,depositAmount:amount}:{counterDeposit:true,initialAmount:amount})};
  const submit=(extra={})=>post('checkout',{...body,...extra});
  assert.ok((await submit()).status>=400);
  await f.sepayPay({...qr,amount:amount+1},409);
  assert.ok((await submit()).status>=400);
  await f.sepayPay(qr);
  ok(await f.call('/pos/promotions/'+f.registerId,f.mgr,'PUT',{...PROGRAM,revision:1,...change}));
  const retry=ok(await post('qr',{...b,giftConsent,depositAmount:amount}));
  assert.equal(retry.id,qr.id);
  assert.equal((await f.db.select().from(posPaymentRequests)).length,1);
  const review={...b,depositQrId:qr.id,depositQrAmount:amount,promotionRevision:2};
  const pinned=ok(await post('preview',review));
  assert.equal(pinned.giftConsent,giftConsent);
  assert.equal(pinned.promotion.revision,1);
  assert.equal(pinned.promotion.gifts[0].qty,1);
  for(const extra of [{giftConsent:crypto.randomUUID()},{giftInvoice:crypto.randomUUID()},
    {rows:[{sku:'00123',qty:9,discountValue:5}]},{note:'Khác'},{customerId:''},
    {registerId:'other'}, {shiftId:'other'}, {paymentRequestId:crypto.randomUUID()},
    cod?{depositAmount:amount-1}:{initialAmount:amount-1}]){
    assert.ok((await submit(extra)).status>=400,JSON.stringify(extra));
  }
  assert.ok((await post('checkout',body,f.other)).status>=400);
  const [event]=await f.db.select().from(bank);
  await f.db.update(bank).set({amount:amount-1}).where(eq(bank.id,event!.id));
  ok(await submit(),409);
  await f.db.update(bank).set({amount}).where(eq(bank.id,event!.id));
  await f.db.update(stockBalances).set({qty:0}).where(eq(stockBalances.sku,GIFT));
  assert.match(ok(await submit(),409).error,/Không thu lại/);
  assert.equal((await f.db.select().from(customerPayments)).length,0);
  assert.equal((await f.db.select().from(salesOrders)).length,0);
  await f.db.update(stockBalances).set({qty:10}).where(eq(stockBalances.sku,GIFT));
  const results=await Promise.all([submit(),submit()]);
  assert.equal(results.filter(r=>ok(r,201).replayed).length,1);
  const sale=results[0]!.data;
  assert.equal(sale.total,1026000);
  assert.equal(sale.orderNo,qr.orderNo);
  assert.deepEqual(sale.lines.filter((l:any)=>l.isPromotionGift).map((l:any)=>[l.sku,l.qty]),[[GIFT,1]]);
  assert.equal(ok(await submit(),201).replayed,true);
  ok(await submit({key:crypto.randomUUID()}),409);
  await f.sepayPay(qr);
  const orders=await f.db.select().from(salesOrders);
  assert.equal(orders.length,1);
  assert.equal(orders[0]!.posPaymentRequestId,qr.id);
  if(cod)assert.equal((await f.db.select().from(deliveries))[0]!.codAmount,1026000-amount);
  else assert.equal(sale.remaining,1026000-amount);
  assert.deepEqual((await f.db.select().from(customerPayments)).map(p=>p.amount),[amount]);
 });
}

test('pending deposit cannot pin a gift after disabling the program; hidden display and closed shift cannot authorize collection',async()=>{
 const f=await promotionFixture();
 const post=(path:string,b:object)=>f.call('/pos/'+path,f.emp,'POST',b);
 const b=f.body({giftInvoice:crypto.randomUUID(),rows:[{sku:'00123',qty:10,discountType:'percent',discountValue:5}]});
 const {giftChallenge}=ok(await post('preview',b));
 const {giftConsent}=ok(await post('confirm-discount-gift',{...b,giftChallenge,acceptGift:true}));
 const qr=ok(await post('qr',{...b,giftConsent,depositAmount:50000}));
 ok(await post('qr/'+qr.id+'/hide-display',{}));
 ok(await f.call('/pos/promotions/'+f.registerId,f.mgr,'PUT',{...PROGRAM,revision:1,enabled:false}));
 const review={...b,giftConsent,depositQrId:qr.id,depositQrAmount:50000};
 const checkout={...b,giftConsent,key:crypto.randomUUID(),method:'transfer',confirmed:true,paymentRequestId:qr.id,counterDeposit:true,initialAmount:50000};
 assert.equal(ok(await post('preview',review)).promotion.applied,false);
 ok(await post('checkout',checkout),409);
 await f.sepayPay(qr);
 assert.equal(ok(await post('preview',review)).promotion.applied,true);
 const [request]=await f.db.select().from(posPaymentRequests);
 const original=JSON.parse(request!.cart);
 for(const change of [{giftSnapshot:'{}'},{giftConsent:null},{depositDestinationVerified:false},{sepayCredit:null}]){
  await f.db.update(posPaymentRequests).set({cart:JSON.stringify({...original,...change})}).where(eq(posPaymentRequests.id,qr.id));
  ok(await post('checkout',checkout),409);
 }
 await f.db.update(posPaymentRequests).set({cart:request!.cart}).where(eq(posPaymentRequests.id,qr.id));
 await f.db.update(posShifts).set({closedAt:new Date().toISOString(),countedCash:0,cashDifference:0,reportSnapshot:'{}'}).where(eq(posShifts.id,f.shift.id));
 ok(await post('checkout',checkout),409);
 assert.equal((await f.db.select().from(customerPayments)).length,0);
 assert.equal((await f.db.select().from(salesOrders)).length,0);
});
