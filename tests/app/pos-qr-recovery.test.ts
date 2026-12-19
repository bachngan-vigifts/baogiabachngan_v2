import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setup} from '../helpers/pos-fixture.ts';
import {sepayTransactions as bank} from '../../src/modules/integrations/schema.ts';
import {posPaymentRequests as qr,posShifts,posRegisters} from '../../src/modules/sales/pos-schema.ts';
import {salesOrders,customerPayments} from '../../src/modules/sales/schema.ts';
import {stockBalances} from '../../src/modules/inventory/schema.ts';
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
  content:'MBVCB.100000.REFTEST.Thanh toan don '+reference.replaceAll('_','')+'.CT tu 111111 KHACH TEST tai ACB GD 999',status:'unmatched' as const,receivedAt:stamp(-3300),payload:JSON.stringify({source:'sepay_api',accountNumber:'123456',sepayApi:{bank_brand_name:'Vietcombank',account_number:'123456'}})};
 await f.db.insert(bank).values(credit);
 const path='/pos/qr-recovery?'+new URLSearchParams({reference,shiftId:shift.id});
 const recovery={id,shiftId:shift.id,orderNo:reference,qrId:original!.id};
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
 await f.db.update(bank).set({accountNumber:'12\t3456',payload:JSON.stringify({source:'sepay_api',accountNumber:'123456',sepayApi:{bank_brand_name:'VCB',account_number:'123\u00a0456'}})});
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

test('new basket sees original QR as review only, including previous shift',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-18T10:10:00Z')});
 const f=await fixture();
 const url='/pos/sepay-deposit-candidates?'+new URLSearchParams({shiftId:f.shift.id,registerId:f.registerId,amount:String(f.credit.amount)});
 assert.deepEqual((await f.call(url,f.mgr)).data,{candidates:[]});
 const read=async()=> (await f.call(url+'&qrReview=1',f.mgr)).data;
 assert.deepEqual(await read(),{candidates:[],qrHints:[{orderNo:f.reference,reason:'review'}]});
 await f.db.update(bank).set({payload:'{}'});
 assert.deepEqual(await read(),{candidates:[]});
 await f.db.update(bank).set({payload:f.credit.payload,transactionAt:f.stamp(-2600)});
 assert.deepEqual(await read(),{candidates:[],qrHints:[{orderNo:f.reference,reason:'outside-window'}]});
 await f.db.update(bank).set({transactionAt:f.credit.transactionAt});
 await f.db.update(posShifts).set({businessDate:'2026-12-17'});
 assert.deepEqual(await read(),{candidates:[],qrHints:[{orderNo:f.reference,reason:'other-shift'}]});
 assert.equal((await f.call(f.path,f.mgr)).status,409);
 assert.equal((await f.db.select().from(salesOrders)).length,0);
 assert.equal((await f.db.select().from(customerPayments)).length,0);
});
