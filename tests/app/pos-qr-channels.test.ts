import {eq} from 'drizzle-orm';
import {sepayPaymentAllocations as allocations} from '../../src/modules/sales/sepay-allocation-schema.ts';
import {posPaymentRequests} from '../../src/modules/sales/pos-schema.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {setupSepay} from '../helpers/sepay-fixture.ts';
import {sepayTransactions as bank} from '../../src/modules/integrations/schema.ts';
import {webStoreOrders as web} from '../../src/modules/sales/pos-schema.ts';
import {customerPayments as payments} from '../../src/modules/sales/schema.ts';

async function scenario(gateway:string,seed=true){
 const f=await setupSepay(),shift=await f.open(),body=f.cart(shift.id,{method:'transfer',confirmed:true});
 const qr=(await f.call('/pos/qr',f.emp,'POST',{...body,key:crypto.randomUUID()})).data;
 const stamp=new Date().toISOString();
 const payload={id:'123456789',gateway,transactionDate:stamp,transferType:'in',transferAmount:qr.amount,accountNumber:'123456',content:qr.content};
 if(seed)await f.db.insert(bank).values({id:'credit',providerId:payload.id,transferType:'in',accountNumber:'123456',amount:qr.amount,transactionAt:stamp,content:qr.content,status:'unmatched',receivedAt:stamp,payload:JSON.stringify(payload)});
 await f.db.insert(web).values({id:'target',source:'lock',externalId:'target',orderNo:'WEB_TARGET',registerId:f.registerId,status:'on-hold',total:qr.amount,currency:'VND',paymentMethod:'SePay',orderedAt:stamp,updatedAt:stamp});
 const hook=()=>f.router.handle(new Request('https://trial.test/api/staff/integrations/sepay/pos-payment',{method:'POST',headers:{authorization:'Apikey test-sepay-key','content-type':'application/json'},body:JSON.stringify(payload)}),f.env);
 const checkout=()=>f.call('/pos/checkout',f.emp,'POST',{...body,paymentRequestId:qr.id});
 const allocate=()=>f.call('/sepay/transactions/credit/allocations',f.mgr,'POST',{clientKey:crypto.randomUUID(),expectedRevision:0,lines:[{targetId:'web:target',amount:qr.amount,paymentReviewed:true}]});
 return {...f,hook,checkout,allocate,payload};
}
for(const order of ['pos-first','web-first','race','wrong-bank','hook-first']){
 test('QR channels '+order,async()=>{
 const s=await scenario(order==='wrong-bank'?'ACB':'VCB',order!=='hook-first');
 const first=order==='web-first'?await s.allocate():null;
 const hook=await s.hook();
 const [sale,webResult]=order==='race'?await Promise.all([s.checkout(),s.allocate()]):[await s.checkout(),first??(order==='hook-first'?null:await s.allocate())];
 const [row]=await s.db.select().from(bank), receipts=await s.db.select().from(payments);
 assert.equal((await s.db.select().from(allocations)).length,0);
 if(order==='wrong-bank'){assert.equal(hook.status,409);assert.equal(sale.status,409);assert.equal(webResult?.status,409);assert.equal(receipts.length,0);return;}
 assert.equal(hook.status,200);assert.equal(sale.status,201);if(webResult)assert.equal(webResult.status,409);
 assert.equal(receipts.length,1);assert.equal(row?.paymentId,receipts[0]!.id);assert.equal(row?.status,'matched');
 });
}

for(const order of ['pos-first','web-first','race','wrong-bank','no-bank']){
 test('PG: deposit and Web share one credit '+order,async()=>{
   const f=await scenario(order==='wrong-bank'?'ACB':'VCB');
   const [q]=await f.db.select().from(posPaymentRequests);
   const body=f.cart(q!.shiftId,{counterDeposit:true,initialAmount:50000,method:'transfer',confirmed:true,
     sepayDeposit:{id:'credit',confirmed:true,reason:'Đã kiểm tra đúng tiền chuyển trước'}});
   await f.db.update(bank).set({amount:50000,content:'Khach gui truoc',payload:JSON.stringify({...f.payload,transferAmount:50000,content:'Khach gui truoc',gateway:order==='no-bank'?undefined:f.payload.gateway})});
   const pay=()=>f.call('/pos/checkout',f.mgr,'POST',body);
   const split=()=>f.call('/sepay/transactions/credit/allocations',f.mgr,'POST',{clientKey:crypto.randomUUID(),expectedRevision:0,lines:[{targetId:'web:target',amount:25000,paymentReviewed:true}]});
   const [a,b]=order==='race'?await Promise.all([pay(),split()]):order==='web-first'?[await split(),await pay()].reverse():[await pay(),await split()];
   const n=(await f.db.select().from(payments)).length,m=(await f.db.select().from(allocations)).length;
   if(order.endsWith('bank')){assert.deepEqual([a!.status,b!.status,n,m],[409,409,0,0]);return;}
   assert.equal(n+m,1,JSON.stringify([a!.data,b!.data]));
   assert.deepEqual([a!.status,b!.status],n?[201,409]:[409,200]);
   if(order!=='race')assert.equal(n,order==='pos-first'?1:0);
 });
}
test('callback reservation cannot be switched to another provider or bank; repeated inbox stays pending until checkout',async()=>{
 const f=await scenario('VCB',false);
 const inbox=()=>f.router.handle(new Request('https://trial.test/api/staff/integrations/sepay/payment',{method:'POST',headers:{authorization:'Apikey test-sepay-key','content-type':'application/json'},body:JSON.stringify(f.payload)}),f.env);
 const [a,b]=await Promise.all([f.hook(),inbox()]);
 assert.deepEqual([a.status,b.status],[200,200]);
 const [e]=await f.db.select().from(bank);
 assert.equal(e!.status,'unmatched');assert.equal(e!.paymentId,null);
 assert.equal((await f.db.select().from(payments)).length,0);
 assert.equal((await f.confirm(e!.id,f.choice('web:target'))).status,409);
 f.payload.id='other';assert.equal((await f.hook()).status,409);
 f.payload.id=e!.providerId;f.payload.gateway='ACB';assert.equal((await f.hook()).status,409);
 assert.equal((await f.db.select().from(bank)).length,1);
 await f.db.update(bank).set({providerId:'swapped'}).where(eq(bank.id,e!.id));
 assert.equal((await f.checkout()).status,409);
 await f.db.update(bank).set({providerId:e!.providerId});
 assert.equal((await f.checkout()).status,201);
 f.payload.gateway='VCB';assert.equal((await inbox()).status,200);assert.equal((await f.hook()).status,200);
 assert.equal((await f.db.select().from(payments)).length,1);
});

test('Pull before callback leaves a pending QR; conflicting credit blocks checkout',async()=>{
 const f=await scenario('VCB');
 await f.db.update(bank).set({status:'review',reason:'Đã tải từ API SePay; chờ đối soát, chưa ghi thu.',
   payload:JSON.stringify({source:'sepay_api',transactionDate:f.payload.transactionDate,id:f.payload.id,accountNumber:'123456',
     sepayApi:{transaction_date:f.payload.transactionDate,id:f.payload.id,bank_brand_name:'Vietcombank',account_number:'123456'}})});
 assert.equal((await f.hook()).status,200);
 const [event]=await f.db.select().from(bank);
 assert.equal(event!.status,'review');assert.equal(event!.orderId,null);
 await f.db.insert(bank).values({...event!,id:'another',providerId:'another'});
 assert.equal((await f.checkout()).status,409);
 assert.equal((await f.db.select().from(payments)).length,0);
});
test('Missing callback evidence or another bank with a shared number cannot confirm the QR',async()=>{
 const f=await scenario('VCB',false);
 const original={...f.payload};
 for(const patch of [{id:''},{gateway:''},{gateway:'ACB'},{accountNumber:'0123456'},{transactionDate:''}]){
   Object.assign(f.payload,original,patch);
   assert.ok([400,409].includes((await f.hook()).status));
 }
 assert.equal((await f.db.select().from(bank)).length,0);
 assert.equal((await f.db.select().from(posPaymentRequests))[0]!.confirmedAt,null);
});
test('A manual confirmation cannot consume a different provider from the selected payload',async()=>{
 const f=await scenario('VCB');
 const other=await f.incoming('Chuyen tien mua hang',f.payload.transferAmount);
 await f.db.update(bank).set({payload:other.payload}).where(eq(bank.id,'credit'));
 assert.equal((await f.confirm('credit',f.choice('web:target'))).status,409);
 assert.equal((await f.db.select().from(bank)).filter(r=>r.status==='matched').length,0);
});

test('Stored POS reference with legacy raw time cannot be redirected to CRM or Web',async()=>{
 const s=await scenario('VCB');
 const order=await s.order('HIST_CRM',{total:s.payload.transferAmount});
 const local=new Date(Date.parse(s.payload.transactionDate)+7*3600000).toISOString().slice(0,-1);
 await s.db.update(bank).set({payload:JSON.stringify({...s.payload,transactionDate:local})});
 for(const targetId of [order.id,'web:target']){
  assert.equal((await s.confirm('credit',s.choice(targetId))).status,409);
  const result=await s.call('/sepay/transactions/credit/allocations',s.mgr,'POST',{
    clientKey:crypto.randomUUID(),expectedRevision:0,lines:[{targetId,amount:s.payload.transferAmount,paymentReviewed:true}]});
  assert.equal(result.status,409);
 }
 assert.equal((await s.db.select().from(allocations)).length,0);
 assert.equal((await s.db.select().from(payments)).length,0);
 assert.equal((await s.db.select().from(bank))[0]!.paymentId,null);
});
