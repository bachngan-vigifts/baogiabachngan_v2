import {confirmedFixture} from "../helpers/pos-confirmed-fixture.ts";
import {sql} from 'drizzle-orm';
import {auditLogs} from '../../src/core/db/schema.ts';
import {webStoreOrders} from '../../src/modules/sales/pos-schema.ts';
import {sepayWebRefunds} from '../../src/modules/sales/sepay-refund-schema.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setup} from '../helpers/pos-fixture.ts';
import {sepayTransactions as bank} from '../../src/modules/integrations/schema.ts';
import {posPaymentRequests as qr,posShifts,posRegisters} from '../../src/modules/sales/pos-schema.ts';
import {salesOrders,customerPayments} from '../../src/modules/sales/schema.ts';
import {stockMoves,stockBalances} from '../../src/modules/inventory/schema.ts';
import {sepayReconciliationStates as states} from '../../src/modules/sales/sepay-allocation-schema.ts';

async function fixture(){
 const f=await setup(),shift=await f.open(),now=Date.now();
 const stamp=(seconds:number)=>new Date(now+seconds*1000).toISOString();
 const cart=f.cart(shift.id,{method:'transfer'});
 const made=await f.call('/pos/qr',f.emp,'POST',cart);
 assert.equal(made.status,200,JSON.stringify(made.data));
 const [original]=await f.db.select().from(qr);
 const date=shift.businessDate.split('-').reverse().join('');
 const reference='POS_LOCK_008_'+date;
 for(let i=0;i<4;i++){
  const reservedOrderNo='POS_LOCK_'+String(i+8).padStart(3,'0')+'_'+date;
  const data={cart:JSON.stringify({...JSON.parse(original!.cart),reservedOrderNo}),createdAt:stamp(-3600+950*i),expiresAt:stamp(-2700+950*i)};
  if(i===0)await f.db.update(qr).set(data);
  else await f.db.insert(qr).values({...original!,...data,id:crypto.randomUUID(),requestKey:crypto.randomUUID()});
 }
 const id=crypto.randomUUID(),credit={id,providerId:id,transferType:'in',accountNumber:'123456',amount:original!.amount,transactionAt:stamp(-3580),
  content:'MBVCB.100000.REFTEST.Thanh toan don '+reference.replaceAll('_','')+'.CT tu 111111 KHACH TEST tai ACB GD 999',status:'unmatched' as const,receivedAt:stamp(-3300),payload:JSON.stringify({source:'sepay_api',transactionDate:stamp(-3580),accountNumber:'123456',sepayApi:{transaction_date:stamp(-3580),bank_brand_name:'Vietcombank',account_number:'123456'}})};
 await f.db.insert(bank).values(credit);
 const path='/pos/qr-recovery?'+new URLSearchParams({reference,shiftId:shift.id});
 const recovery={id,providerId:credit.providerId,shiftId:shift.id,orderNo:reference,qrId:original!.id};
 const submit=(cookie=f.mgr,r=recovery)=>f.call('/pos/checkout',cookie,'POST',{qrRecovery:r,confirmed:true});
 return {...f,credit,reference,shift,path,recovery,submit,stamp};
}
test('late POS checkout recovers only the bank-referenced original among four QR reservations',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-18T10:10:00Z')});
 const f=await fixture();
 assert.equal((await f.call(f.path,f.emp)).status,403);
 assert.equal((await f.submit(f.emp)).status,403);
 const preview=await f.call(f.path,f.mgr);
 assert.equal(preview.status,200,JSON.stringify(preview.data));
 assert.equal(preview.data.qrId,f.recovery.qrId);
 assert.equal((await f.db.select().from(salesOrders)).length,0);
 const sibling=(await f.db.select().from(qr)).find(r=>r.id!==f.recovery.qrId)!;
 assert.equal((await f.submit(f.mgr,{...f.recovery,qrId:sibling.id,orderNo:JSON.parse(sibling.cart).reservedOrderNo})).status,409);
 await f.db.update(posRegisters).set({bankAccount:' 123 456 '});
 await f.db.update(bank).set({accountNumber:'12\t3456',payload:JSON.stringify({source:'sepay_api',transactionDate:f.credit.transactionAt,accountNumber:'123456',sepayApi:{transaction_date:f.credit.transactionAt,bank_brand_name:'VCB',account_number:'123\u00a0456'}})});
 assert.equal((await f.call(f.path,f.mgr)).data.account,'3456');
 const results=await Promise.all([f.submit(),f.submit()]);
 for(const r of results){assert.equal(r.status,201,JSON.stringify(r.data));assert.equal(r.data.orderNo,f.reference);}
 await f.sepayPay(f.credit);
 assert.equal((await f.submit()).data.replayed,true);
 assert.equal(results.filter(r=>r.data.replayed).length,1);
 assert.equal((await f.db.select().from(salesOrders)).length,1);
 const payments=await f.db.select().from(customerPayments);
 assert.equal(payments.length,1);
 assert.equal((await f.db.select().from(bank))[0]!.paymentId,payments[0]!.id);
 assert.deepEqual((await f.db.select().from(qr)).filter(r=>r.confirmedAt).map(r=>r.id),[f.recovery.qrId]);
 assert.equal((await f.db.select().from(stockBalances))[0]!.qty,8);
});
test('revalidate QR credit, stock and shift at commit even after successful preview',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-18T10:10:00Z')});
 const f=await fixture();
 assert.equal((await f.call(f.path,f.mgr)).status,200);
 const [register]=await f.db.select().from(posRegisters);
 await f.db.insert(posRegisters).values({...register!,id:'second-bank',name:'Other bank',bankCode:'ACB'});
 assert.equal((await f.call(f.path,f.mgr)).status,200);
 const bankPayload=(name?:string)=>JSON.stringify({source:'sepay_api',sepayApi:{bank_brand_name:name,account_number:'123456'}});
 for(const patch of [{accountNumber:'0123456'},{accountNumber:'123-456'},
  ...['0123456','123-456','',123456,undefined].map(accountNumber=>({payload:JSON.stringify({accountNumber,gateway:'VCB'})})),
  {payload:bankPayload('ACB')},{payload:bankPayload()},{payload:'{}'},
  {payload:JSON.stringify({gateway:'VCB',accountNumber:'123456',bank_code:'ACB'})},
  {content:f.credit.content+' HKT12345'},{content:f.credit.content+' 12/18122026/HĐKT-TEST'},{content:f.credit.content+' HDKT-12345'},
  {content:f.credit.content.replace('POSLOCK','XPOSLOCK')},{content:f.credit.content.replace('.CT','XYZ.CT')},
  {content:f.credit.content+' WEB_12345'}, {accountNumber:'654321'},{amount:1},{content:'no reference'},{content:f.credit.content+' POSML00801012026'},
  {transactionAt:f.stamp(-100)},{status:'matched' as const},{transferType:'out'}]){
  await f.db.update(bank).set({...f.credit,...patch});
  assert.equal((await f.submit()).status,409,JSON.stringify(patch));
 }
 await f.db.update(bank).set(f.credit);
 await f.db.update(posRegisters).set({bankAccountName:'VIGIFTS'}).where(eq(posRegisters.id,'second-bank'));
 assert.equal((await f.call(f.path,f.mgr)).status,200,'different bank is independent');
 await f.db.update(posRegisters).set({bankCode:'VCB',bankAccount:'123 456'}).where(eq(posRegisters.id,'second-bank'));
 const blocked=await f.call(f.path,f.mgr);
 assert.equal(blocked.status,409);
 assert.doesNotMatch(JSON.stringify(blocked.data),/VIGIFTS|second-bank|123 456/i);
 assert.equal((await f.submit()).status,409);
 await f.db.update(posRegisters).set({bankAccountName:'BACH NGAN'});
 assert.equal((await f.call(f.path,f.mgr)).status,200);
 assert.equal((await f.db.select().from(stockBalances))[0]!.qty,10);
 const duplicateId=crypto.randomUUID();
 await f.db.insert(bank).values({...f.credit,id:duplicateId,providerId:duplicateId});
 assert.equal((await f.submit()).status,409);
 await f.db.delete(bank).where(eq(bank.id,duplicateId));
 await f.db.insert(states).values({transactionId:f.credit.id,revision:1});
 assert.equal((await f.submit()).status,409);
 await f.db.delete(states);
 await f.db.update(stockBalances).set({qty:0});
 assert.equal((await f.submit()).status,409);
 await f.db.update(stockBalances).set({qty:10});
 await f.db.update(posShifts).set({closedAt:f.stamp(1),countedCash:0,cashDifference:0,reportSnapshot:'{}'}).where(eq(posShifts.id,f.shift.id));
 assert.equal((await f.submit()).status,409);
 assert.equal((await f.db.select().from(salesOrders)).length,0);
 assert.equal((await f.db.select().from(customerPayments)).length,0);
 assert.equal((await f.db.select().from(bank))[0]!.status,'unmatched');
 assert.ok((await f.db.select().from(qr)).every(r=>!r.confirmedAt));
});

test('QR gốc chưa thành đơn: khoản đã chuyển hiện trong danh sách chọn (kèm mã QR), không hiện trùng ở mục đối chiếu; thiếu bằng chứng ngân hàng thì không hiện',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-18T10:10:00Z')});
 const f=await fixture();
 const url='/pos/sepay-deposit-candidates?'+new URLSearchParams({shiftId:f.shift.id,registerId:f.registerId,amount:String(f.credit.amount)});
 const picked=(d:any)=>d.candidates.map((c:any)=>[c.id,c.sourceQrOrderNo]);
 assert.deepEqual(picked((await f.call(url,f.mgr)).data),[[f.credit.id,f.reference]]);
 const read=async()=> (await f.call(url+'&qrReview=1',f.mgr)).data;
 assert.deepEqual(await read(),{candidates:(await read()).candidates});
 assert.deepEqual(picked(await read()),[[f.credit.id,f.reference]]);
 await f.db.update(bank).set({payload:'{}'});
 assert.deepEqual(await read(),{candidates:[]});
 await f.db.update(bank).set({payload:f.credit.payload,transactionAt:f.stamp(-2600)});
 assert.deepEqual(picked(await read()),[],'giờ giao dịch lệch bằng chứng ngân hàng: không cho chọn');
 await f.db.update(bank).set({transactionAt:f.credit.transactionAt});
 await f.db.update(posShifts).set({businessDate:'2026-12-17'});
 assert.deepEqual(picked(await read()),[[f.credit.id,f.reference]],'QR ca trước vẫn chọn được');
 assert.equal((await f.call(f.path,f.mgr)).status,409);
 assert.equal((await f.db.select().from(salesOrders)).length,0);
 assert.equal((await f.db.select().from(customerPayments)).length,0);
});

test('QR đã xác nhận tiền nhưng ca đã đóng trước khi ra đơn: khoản đó chọn được ở ca mới; ca còn mở hoặc khác giao dịch thì không',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-18T10:10:00Z')});
 const f=await fixture();
 let shiftId=f.shift.id;
 const picked=async()=>{const r=await f.call('/pos/sepay-deposit-candidates?'+new URLSearchParams({shiftId,registerId:f.registerId,amount:String(f.credit.amount)}),f.mgr);assert.equal(r.status,200,JSON.stringify(r.data));return r.data.candidates.map((c:any)=>[c.id,c.sourceQrOrderNo]);};
 const [row]=await f.db.select().from(qr).where(eq(qr.id,f.recovery.qrId));
 const bind=(id:string)=>f.db.update(qr).set({confirmedAt:f.stamp(-3500),cart:JSON.stringify({...JSON.parse(row!.cart),sepayCredit:{id,providerId:f.credit.providerId}})}).where(eq(qr.id,f.recovery.qrId));
 await bind(f.credit.id);
 assert.deepEqual(await picked(),[],'ca còn mở: để luồng ra đơn tự gắn QR đã trả');
 await f.db.update(posShifts).set({closedAt:f.stamp(-60),reportSnapshot:'{}',countedCash:0,cashDifference:0}).where(eq(posShifts.id,f.shift.id));
 shiftId=(await f.open()).id;
 assert.deepEqual(await picked(),[[f.credit.id,f.reference]],'ca đã đóng: khoản đã xác nhận vào QR chọn được');
 await bind(crypto.randomUUID());
 assert.deepEqual(await picked(),[],'QR gắn giao dịch khác: không nhận khoản này');
});
test('manager explicitly selects a still-unmatched QR from a closed shift only for its original basket',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-18T12:10:00Z')});
 const f=await fixture();
 const closedAt=f.stamp(0);
 await f.db.update(posShifts).set({closedAt,countedCash:0,cashDifference:0,reportSnapshot:'{}'}).where(eq(posShifts.id,f.shift.id));
 t.mock.timers.tick(86400000);
 const current=await f.open(f.mgr);
 const body=f.cart(current.id,{method:'transfer',confirmed:true});
 const qrOrderNo=f.reference;
 const pick={id:f.credit.id,providerId:f.credit.providerId,confirmed:true,qrOrderNo,handoverChecked:true,reason:'Confirmed handover and no previous receipt'};
 const preview=(who=f.mgr,extra={})=>f.call('/pos/qr-selection-preview',who,'POST',{...body,qrOrderNo,...extra});
 const submit=(extra={})=>f.call('/pos/checkout',f.mgr,'POST',{...body,sepayDeposit:pick,...extra});
 assert.equal((await preview(f.emp)).status,403);
 assert.equal((await preview(f.mgr,{rows:[{sku:'00123',qty:1}]})).status,409);
 const read=await preview();
 assert.equal(read.status,200,JSON.stringify(read.data));
 assert.equal(read.data.id,f.credit.id);
 assert.equal((await submit({sepayDeposit:{...pick,handoverChecked:false}})).status,403);
 assert.equal((await submit({rows:[{sku:'00123',qty:1}]})).status,409);
 await f.db.update(bank).set({status:'review'});
 assert.equal((await submit()).status,409);
 await f.db.update(bank).set({status:'unmatched'});
 assert.equal((await f.db.select().from(salesOrders)).length,0);
 assert.equal((await f.db.select().from(customerPayments)).length,0);
 const results=await Promise.all([submit(),submit()]);
 for(const r of results)assert.equal(r.status,201,JSON.stringify(r.data));
 assert.equal(results.filter(r=>r.data.replayed).length,1);
 assert.equal((await submit({key:crypto.randomUUID()})).status,409);
 assert.equal((await f.db.select().from(stockMoves).where(eq(stockMoves.refNo,qrOrderNo))).length,1);
 const orders=await f.db.select().from(salesOrders),receipts=await f.db.select().from(customerPayments);
 assert.equal(orders.length,1);
 assert.equal(orders[0]!.orderNo,qrOrderNo);
 assert.equal(orders[0]!.shiftId,current.id);
 assert.equal(orders[0]!.orderDate,'2026-12-19');
 assert.equal(receipts.length,1);
 assert.equal(receipts[0]!.paidAt,'2026-12-18');
 assert.equal(receipts[0]!.shiftId,current.id);
 assert.equal((await f.db.select().from(bank))[0]!.paymentId,receipts[0]!.id);
 const [old]=await f.db.select().from(posShifts).where(eq(posShifts.id,f.shift.id));
 assert.equal(old!.closedAt,closedAt);
 assert.equal(old!.reportSnapshot,'{}');
 await f.sepayPay(f.credit);
 const [entry]=await f.db.select().from(auditLogs).where(eq(auditLogs.action,'pos.qr-linked'));
 const trace=JSON.parse(entry!.data);
 assert.equal(trace.bankAt,f.credit.transactionAt);
 assert.equal(trace.originalShiftId,f.shift.id);
 assert.equal(trace.shiftId,current.id);
 assert.equal(trace.providerId,f.credit.providerId);
 assert.equal((await f.db.select().from(qr).where(eq(qr.id,f.recovery.qrId)))[0]!.confirmedAt,null);
});

test('select a QR in the current shift only after matching the original cart and rechecking the bank',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-18T12:10:00Z')});
 const f=await fixture();
 await f.db.update(qr).set({expiresAt:f.stamp(-1)}).where(eq(qr.shiftId,f.shift.id));
 const body=f.cart(f.shift.id,{method:'transfer',confirmed:true});
 const pick={id:f.credit.id,providerId:f.credit.providerId,confirmed:true,qrOrderNo:f.reference,handoverChecked:true,reason:'Checked original basket and receipt'};
 const submit=(extra={})=>f.call('/pos/checkout',f.mgr,'POST',{...body,sepayDeposit:pick,...extra});
 assert.equal((await submit({note:'Different basket'})).status,409);
 assert.equal((await submit({sepayDeposit:{...pick,id:'other'}})).status,409);
 await f.db.insert(states).values({transactionId:f.credit.id});
 assert.equal((await submit()).status,409);
 await f.db.delete(states);
 assert.equal((await f.db.select().from(customerPayments)).length,0);
 assert.equal((await submit()).status,201);
 assert.equal((await f.db.select().from(customerPayments)).length,1);
 assert.equal((await f.db.select().from(salesOrders))[0]!.orderNo,f.reference);
});


type F=Awaited<ReturnType<typeof fixture>>;
function claim(f:F){
 const body=f.cart(f.shift.id,{method:'transfer',confirmed:true});
 const pick={id:f.credit.id,providerId:f.credit.providerId,confirmed:true,qrOrderNo:f.reference,
  handoverChecked:true,reason:'Checked original basket and receipt'};
 return {
  preview:()=>f.call('/pos/qr-selection-preview',f.mgr,'POST',{...body,qrOrderNo:f.reference}),
  submit:(extra={})=>f.call('/pos/checkout',f.mgr,'POST',{...body,sepayDeposit:{...pick,...extra}}),
  normal:()=>f.call('/pos/checkout',f.emp,'POST',{...body,paymentRequestId:f.recovery.qrId}),
 };
}
async function noSale(f:F){
 assert.equal((await f.db.select().from(salesOrders).where(eq(salesOrders.orderNo,f.reference))).length,0);
 assert.equal((await f.db.select().from(stockMoves).where(eq(stockMoves.refNo,f.reference))).length,0);
 assert.equal((await f.db.select().from(stockBalances))[0]!.qty,10);
 const [event]=await f.db.select().from(bank).where(eq(bank.id,f.credit.id));
 assert.equal(event!.status,'unmatched');
 assert.equal(event!.paymentId,null);
}
async function manualOrder(f:F){
 const id=crypto.randomUUID();
 await f.db.insert(salesOrders).values({id,orderNo:'OTHER',quoteType:'HRC',customerName:'Test',
   ownerId:'emp',createdBy:'emp',orderDate:'2026-12-16',status:'confirmed',total:990000,subtotal:990000,
   createdAt:f.stamp(-100000),updatedAt:f.stamp(-100000)});
 return id;
}
async function refundFixture(f:F){
 const webOrderId='web',debitId='debit';
 await f.client.exec('UPDATE refund_evidence_rollout SET active=true WHERE version=1');
 await f.db.insert(webStoreOrders).values({id:webOrderId,source:'minhlong',externalId:'fixture',orderNo:'FIXTURE',
   registerId:f.registerId,status:'cancelled',total:f.credit.amount,orderedAt:f.stamp(-7200),updatedAt:f.stamp(-4000)});
 await f.db.insert(bank).values({...f.credit,id:debitId,providerId:debitId,transferType:'out',
   transactionAt:f.stamp(-1200),amount:1000,content:'Hoàn tiền đơn FIXTURE',status:'review'});
 const link={id:crypto.randomUUID(),receiptId:f.credit.id,debitId,webOrderId,amount:1000,reason:'Fixture refund',createdBy:'mgr',createdAt:f.stamp(-500)};
 const refund=()=>f.call('/sepay/transactions/'+f.credit.id+'/web-refunds',f.mgr,'POST',{
    providerId:debitId,webOrderId,linkId:link.id,amount:link.amount,reason:link.reason,confirmed:true});
 return {link,refund};
}
test('explicit provider reference on a manual receipt without shift blocks all QR paths',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-18T12:10:00Z')});
 const f=await fixture(),p=claim(f);
 assert.equal((await p.preview()).status,200);
 const orderId=await manualOrder(f);
 await f.db.insert(customerPayments).values({id:'prior-receipt',orderId,amount:1000,method:'transfer',paidAt:'2026-12-16',
   reference:'SEPAY:'+f.credit.providerId,createdBy:'emp',createdAt:f.stamp(-7000)});
 await f.sepayPay(f.credit,409);
 for(const r of [await p.preview(),await p.submit(),await f.submit(),await p.normal()])assert.equal(r.status,409,JSON.stringify(r.data));
 await noSale(f);
 assert.equal((await f.db.select().from(customerPayments)).length,1);
});
test('blank, missing or changed provider cannot redeem an earlier preview',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-18T12:10:00Z')});
 const f=await fixture(),p=claim(f);
 assert.equal((await p.preview()).data.providerId,f.credit.providerId);
 for(const providerId of ['',undefined,'  '])assert.equal((await p.submit({providerId})).status,403);
 for(const providerId of ['','   ','swapped']){
   await f.db.update(bank).set({providerId});
   if(!providerId.trim())assert.equal((await p.preview()).status,409);
   assert.equal((await p.submit()).status,409);
   assert.equal((await f.submit()).status,409);
 }
 await noSale(f);
});
test('webhook first leaves a pending QR, manager confirms once, webhook timestamp is preserved',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-18T12:10:00Z')});
 const f=await fixture(),p=claim(f);
 await f.sepayPay(f.credit);
 const [before]=await f.db.select().from(qr).where(eq(qr.id,f.recovery.qrId));
 assert.ok(before!.confirmedAt);
 t.mock.timers.tick(10000);
 assert.equal((await p.preview()).status,200);
 await noSale(f);
 const result=await p.submit();
 assert.equal(result.status,201,JSON.stringify(result.data));
 assert.equal((await p.submit()).data.replayed,true);
 assert.equal((await f.submit()).status,409);
 assert.equal((await f.db.select().from(qr).where(eq(qr.id,f.recovery.qrId)))[0]!.confirmedAt,before!.confirmedAt);
 assert.equal((await f.db.select().from(customerPayments)).length,1);
 assert.equal((await f.db.select().from(stockMoves).where(eq(stockMoves.refNo,f.reference))).length,1);
 assert.equal((await f.db.select().from(auditLogs).where(eq(auditLogs.action,'sepay.confirm'))).length,1);
});
test('active refund wins despite stale unmatched status, including verified QR',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-18T12:10:00Z')});
 const f=await fixture(),p=claim(f),{link}=await refundFixture(f);
 assert.equal((await p.preview()).status,200);
 await f.db.insert(sepayWebRefunds).values(link);
 await f.sepayPay(f.credit,409);
 for(const r of [await p.preview(),await p.submit(),await f.submit(),await p.normal()])assert.equal(r.status,409,JSON.stringify(r.data));
 await noSale(f);
 assert.equal((await f.db.select().from(customerPayments)).length,0);
});
test('PG: concurrent refund under the bank row lock invalidates both previews', {skip:!process.env.TEST_PG_URL},async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-18T12:10:00Z')});
 const f=await fixture(),p=claim(f),{link}=await refundFixture(f);
 assert.equal((await p.preview()).status,200);
 assert.equal((await f.call(f.path,f.mgr)).status,200);
 let jobs!:Promise<any[]>;
 await f.db.transaction(async tx=>{
   await tx.select().from(bank).where(eq(bank.id,f.credit.id)).for('update');
   jobs=Promise.all([p.submit(),f.submit(),f.sepayPay(f.credit,409)]);
   await tx.insert(sepayWebRefunds).values(link);
   await tx.execute(sql`select pg_sleep(0.35)`);
 });
 const [selection,recovery]=await jobs;
 assert.equal(selection.status,409);
 assert.equal(recovery.status,409);
 await noSale(f);
 assert.equal((await f.db.select().from(customerPayments)).length,0);
});
test('PG: simultaneous webhook, selection, recovery, manual reference and refund API never double collect',{skip:!process.env.TEST_PG_URL},async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-18T12:10:00Z')});
 const f=await fixture(),p=claim(f),{refund}=await refundFixture(f),orderId=await manualOrder(f);
 const [a,b,,manual,other]=await Promise.all([p.submit(),f.submit(),f.sepayPay(f.credit),
   f.call('/payments',f.mgr,'POST',{orderId,amount:1000,method:'other', note: 'Bù trừ công nợ theo biên bản',reference:'SEPAY:'+f.credit.providerId}),refund()]);
 assert.deepEqual([a.status,b.status].sort(),[201,409]);
 assert.equal(manual.status,409,JSON.stringify(manual.data));
 assert.equal(other.status,409,JSON.stringify(other.data));
 assert.equal((await f.db.select().from(sepayWebRefunds)).length,0);
 assert.equal((await f.db.select().from(customerPayments)).length,1);
 assert.equal((await f.db.select().from(stockMoves).where(eq(stockMoves.refNo,f.reference))).length,1);
 assert.equal((await f.db.select().from(auditLogs).where(eq(auditLogs.action,'sepay.confirm'))).length,1);
});
test('PG: provider changed during bank lock wait cannot redeem a cached preview',{skip:!process.env.TEST_PG_URL},async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-18T12:10:00Z')});
 const f=await fixture(),p=claim(f);
 assert.equal((await p.preview()).status,200);
 let jobs!:Promise<any[]>;
 await f.db.transaction(async tx=>{
   await tx.update(bank).set({providerId:'different-provider'}).where(eq(bank.id,f.credit.id));
   jobs=Promise.all([p.submit(),f.submit()]);
   await tx.execute(sql`select pg_sleep(0.35)`);
 });
 for(const r of await jobs)assert.equal(r.status,409);
 await noSale(f);
});

test('QR timing is rechecked after webhook at both previews, recovery, selection and normal checkout',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-18T12:10:00Z')});
 const f=await fixture(),p=claim(f);
 await f.sepayPay(f.credit);
 const target=eq(qr.id,f.recovery.qrId);
 const [before]=await f.db.select().from(qr).where(target);
 const blocked=async()=>{
  for(const run of [p.preview,()=>p.submit(),()=>f.call(f.path,f.mgr),()=>f.submit(),p.normal]){
   const response=await run();
   assert.equal(response.status,409,String(run)+' '+JSON.stringify(response.data));
  }
  await noSale(f);
  assert.equal((await f.db.select().from(customerPayments)).length,0);
  assert.equal((await f.db.select().from(qr).where(target))[0]!.confirmedAt,before!.confirmedAt);
 };
 await f.db.update(qr).set({createdAt:''}).where(target);
 await blocked();
 await f.db.update(qr).set({createdAt:before!.createdAt}).where(target);
 await f.db.update(bank).set({payload:JSON.stringify({...JSON.parse(f.credit.payload),transactionDate:f.stamp(-3579)})}).where(eq(bank.id,f.credit.id));
 await blocked();
 await f.db.update(bank).set({payload:f.credit.payload}).where(eq(bank.id,f.credit.id));
 assert.equal((await p.submit()).status,201);
 assert.equal((await p.submit()).data.replayed,true);
 assert.equal((await f.db.select().from(customerPayments)).length,1);
});

test('staff can resume confirmed QR only in the original shift for exact 999600 basket and fees',async()=>{
 const f=await confirmedFixture(),{issued,body}=f;
 const preview=(extra={})=>f.call('/pos/confirmed-qr-preview',f.emp,'POST',{...body,qrOrderNo:issued.orderNo,...extra});
 const submit=(extra={})=>f.call('/pos/checkout',f.emp,'POST',{...body,paymentRequestId:issued.id,confirmedQrOrderNo:issued.orderNo,...extra});
 assert.equal((await preview()).status,403);
 assert.equal((await submit()).status,403);
 await f.grant();
 assert.equal((await preview()).status,409);
 await f.sepayPay(issued);
 const list=await f.call('/pos/sepay-deposit-candidates?'+new URLSearchParams({shiftId:f.shift.id,registerId:f.registerId,amount:'999600',qrReview:'1'}),f.emp);
 assert.equal(list.data.qrHints[0].reason,'confirmed');
 assert.equal(list.data.candidates.length,0);
 const p=await preview();
 assert.equal(p.status,200,JSON.stringify(p.data));
 assert.equal(p.data.qrId,issued.id);
 assert.equal(p.data.amount,999600);
 assert.equal((await f.call('/pos/qr-selection-preview',f.emp,'POST',{...body,qrOrderNo:issued.orderNo})).status,403);
 for(const extra of [{customerId:'unknown'},{registerId:'wrong'},{shiftId:'wrong'},{serviceFees:[{name:'phí khác',quantity:3,unitPrice:20000}]},{serviceFees:[]}]){
  assert.ok((await preview(extra)).status>=400);assert.ok((await submit(extra)).status>=400);
 }
 for(const extra of [{paymentRequestId:'wrong'},{confirmedQrOrderNo:'other'},{method:'cash'},{counterDeposit:true,initialAmount:999600}])assert.ok((await submit(extra)).status>=400);
 const [event]=await f.db.select().from(bank);
 await f.db.update(bank).set({amount:999599}).where(eq(bank.id,event!.id));
 assert.equal((await submit()).status,409);
 await f.db.update(bank).set({amount:999600}).where(eq(bank.id,event!.id));
 assert.equal((await f.db.select().from(customerPayments)).length,0);
 const otherKey=crypto.randomUUID();
 const pair=await Promise.all([submit(),submit({key:otherKey})]);
 assert.equal((await submit({key:pair[0]!.status===201?body.key:otherKey})).data.replayed,true);
 assert.deepEqual(pair.map(r=>r.status).sort(),[201,409],JSON.stringify(pair.map(r=>r.data.error)));
 assert.equal((await preview()).status,409);
 const [sale]=await f.db.select().from(salesOrders);
 assert.equal(sale!.orderNo,issued.orderNo);
 assert.equal((await f.db.select().from(customerPayments)).length,1);
 assert.equal((await f.db.select().from(stockMoves).where(eq(stockMoves.refId,sale!.id))).length,1);
 assert.equal((await f.db.select().from(bank))[0]!.orderId,sale!.id);
});
test('confirmed staff QR does not cross closed shifts',async()=>{
 const f=await confirmedFixture();
 await f.grant();await f.sepayPay(f.issued);
 await f.db.update(posShifts).set({closedAt:new Date().toISOString(),countedCash:0,cashDifference:0,reportSnapshot:'{}'}).where(eq(posShifts.id,f.shift.id));
 const current=await f.open();
 const b={...f.body,shiftId:current.id,qrOrderNo:f.issued.orderNo};
 assert.equal((await f.call('/pos/confirmed-qr-preview',f.emp,'POST',b)).status,409);
 assert.equal((await f.call('/pos/checkout',f.emp,'POST',{...b,paymentRequestId:f.issued.id,confirmedQrOrderNo:f.issued.orderNo})).status,409);
 assert.equal((await f.db.select().from(customerPayments)).length,0);
});
