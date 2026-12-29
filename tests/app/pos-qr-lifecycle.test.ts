import test from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setupSepay} from '../helpers/sepay-fixture.ts';
import {posPaymentRequests as requests,posRegisters as registers} from '../../src/modules/sales/pos-schema.ts';
import {salesOrders,customerPayments as receipts} from '../../src/modules/sales/schema.ts';
import {sepayTransactions as bank} from '../../src/modules/integrations/schema.ts';
import {warehouses} from '../../src/modules/catalog/schema.ts';

async function issue(){
 const f=await setupSepay(),shift=await f.open();
 const body=f.cart(shift.id,{method:'transfer',confirmed:true});
 const make=()=>f.call('/pos/qr',f.mgr,'POST',{...body,key:crypto.randomUUID()});
 return {...f,body,make};
}
test('Hide-display and replace basket preserve original QR identity without auto-sale',async()=>{
 const f=await issue(),q=await f.make();
 assert.equal(q.status,200);
 const hide=await f.call('/pos/qr/'+q.data.id+'/hide-display',f.emp,'POST',{});
 assert.equal(hide.status,200,JSON.stringify(hide.data));
 const other=await f.call('/pos/qr',f.emp,'POST',{...f.body,key:crypto.randomUUID(),rows:[{sku:'00123',qty:1}]});
 assert.equal(other.status,200);
 await f.sepayPay(q.data);
 await f.sepayPay(q.data);
 const all=await f.db.select().from(requests);
 assert.deepEqual(all.filter(x=>x.confirmedAt).map(x=>x.id),[q.data.id]);
 assert.ok(JSON.parse(all.find(x=>x.id===q.data.id)!.cart).qrDisplayRevokedAt);
 assert.equal((await f.db.select().from(salesOrders)).length,0);
 assert.equal((await f.db.select().from(receipts)).length,0);
 assert.equal((await f.db.select().from(bank))[0]!.status,'unmatched');
});
test('Register without a shop issues only a generic POS_ number; an authoritative warehouse sets the shop',async()=>{
 const f=await issue();
 await f.db.update(registers).set({name:'Quầy chung'}).where(eq(registers.id,f.registerId));
 // No LOCK/ML store is guessed; the verified bank destination is still required.
 const generic=await f.make();assert.equal(generic.status,200,JSON.stringify(generic.data));assert.match(generic.data.orderNo,/^POS_\d{3}_\d{8}$/);
 await f.db.delete(requests);
 await f.db.update(warehouses).set({name:'Kho Minh Long'}).where(eq(warehouses.id,'pos-wh'));
 const q=await f.make();assert.equal(q.status,200);assert.match(q.data.orderNo,/^POS_ML_001_/);
 await f.sepayPay(q.data);
 assert.equal((await f.call('/pos/checkout',f.mgr,'POST',{...f.body,paymentRequestId:q.data.id})).status,201);
});
test('Issuance rejects unknown receiving bank, holder and contradictory entity before issuing any QR',async()=>{
 const f=await issue();
 const [reg]=await f.db.select().from(registers).where(eq(registers.id,f.registerId));
 for(const bad of [{bankCode:'UNKNOWN'},{bankCode:'VCB',bankAccountName:'UNKNOWN'},{bankAccountName:'BACH NGAN',bankAccount:'12-3456'}]){
   await f.db.update(registers).set(bad).where(eq(registers.id,f.registerId));
   assert.equal((await f.make()).status,409);
 }
 await f.db.update(registers).set({bankAccount:'123456'}).where(eq(registers.id,f.registerId));
 await f.db.insert(registers).values({...reg!,id:'second',name:'Quầy khác',bankAccount:'123 456',bankAccountName:'VIGIFTS'});
 assert.equal((await f.make()).status,409);
 assert.equal((await f.db.select().from(requests)).length,0);
});
async function historical(cod:boolean){
 const f=await issue(),amount=50000;
 const q=await f.call('/pos/qr',f.emp,'POST',{...f.body,depositAmount:amount});
 assert.equal(q.status,200);await f.sepayPay(q.data);
 const extra=cod?{fulfillmentMode:'cod',delivery:{deliveryMethod:'anh_chinh',address:'Địa chỉ thử'},depositAmount:amount}:{counterDeposit:true,initialAmount:amount};
 const sale=await f.call('/pos/checkout',f.emp,'POST',{...f.body,...extra,paymentRequestId:q.data.id});
 assert.equal(sale.status,201,JSON.stringify(sale.data));
 const [credit]=await f.db.select().from(bank),[qr]=await f.db.select().from(requests);
 const cart=JSON.parse(qr!.cart);delete cart.sepayCredit;
 await f.db.update(requests).set({cart:JSON.stringify(cart)});
 await f.db.update(bank).set({status:'unmatched',paymentId:null,orderId:null,matchedOrderAt:null});
 const before=await f.db.select().from(receipts),payment=before[0]!;
 const confirm=()=>f.confirm(credit!.id,f.choice(sale.data.id,{existingPaymentId:payment.id}));
 const preview=()=>f.call('/sepay/orders/'+sale.data.id+'?transactionId='+credit!.id,f.mgr);
 const allocate=()=>f.call('/sepay/transactions/'+credit!.id+'/allocations',f.mgr,'POST',{
   clientKey:crypto.randomUUID(),expectedRevision:0,lines:[{targetId:sale.data.id,amount,existingPaymentId:payment.id}]});
 return {f,confirm,preview,allocate,amount,before,payment,sale,credit:credit!,qr:qr!};
}
for(const mode of ['COD','counter','allocation','race'])test('Explicit match of historical QR deposit preserves receipt '+mode,async()=>{
 const cod=mode==='COD';
 const {f,confirm,amount,before,payment,sale,credit}=await historical(cod);
 assert.equal((await f.confirm(credit!.id,f.choice(sale.data.id))).status,409);
 await f.db.insert(receipts).values({...payment,id:'duplicate',requestKey:'another'});
 assert.equal((await confirm()).status,409);
 await f.db.delete(receipts).where(eq(receipts.id,'duplicate'));
 const preview=await f.call('/sepay/orders/'+sale.data.id+'?transactionId='+credit!.id,f.mgr);
 assert.equal(preview.status,200,JSON.stringify(preview.data));
 assert.equal(preview.data.canCreate,false);
 assert.deepEqual(preview.data.existingReceipts.map((p:{id:string})=>p.id),[payment.id]);
 const key=crypto.randomUUID();
 const allocate=()=>f.call('/sepay/transactions/'+credit!.id+'/allocations',f.mgr,'POST',{
   clientKey:key,expectedRevision:0,lines:[{targetId:sale.data.id,amount,existingPaymentId:payment.id}]});
 if(mode==='allocation'||mode==='race'){
   const results=mode==='race'?await Promise.all([allocate(),confirm()]):[await allocate()];
   assert.equal(results.filter(x=>x.status===200).length,1,JSON.stringify(results));
   if(results[0]!.status===200)assert.equal((await allocate()).status,200);
   assert.deepEqual(await f.db.select().from(receipts),before);
   return;
 }
 const result=await confirm();
 assert.equal(result.status,200,JSON.stringify(result.data));
 assert.equal((await confirm()).status,200);
 assert.equal((await f.db.select().from(bank))[0]!.paymentId,payment.id);
 assert.deepEqual(await f.db.select().from(receipts),before);
});

const at=(seconds:number)=>new Date(Date.parse('2026-12-18T10:00:00Z')+seconds*1000).toISOString();
for(const route of ['confirm','allocate'] as const){
 for(const reason of ['missing','conflict','other']){
  test('QR time '+route+' blocks '+reason,async t=>{
   t.mock.timers.enable({apis:['Date'],now:Date.parse(at(1200))});
   const h=await historical(route==='allocate'),{f,credit}=h;
   const invalid=reason==='missing'?[{start:''},{end:''}]:reason==='conflict'?[{raw:at(301)}]:
    [{start:'2026-02-30T10:00:00Z'},{end:'invalid'},{start:at(901)},{end:at(0)},
     {start:at(0).slice(0,-1)},{end:at(900).slice(0,-1)},{when:at(-0.001)},{when:at(900.001)},
     {when:''},{when:at(300).slice(0,-1)},{raw:''},{raw:undefined},{raw:'2026-12-18T17:05:00'},
     {raw:'2026-12-18T10:05:00-00:00'},{extra:{transaction_time:at(299)}},{extra:{sepayApi:{transaction_date:at(299)}}},{extra:{source:'sepay_api'}},
     {extra:{source:'sepay_api',sepayApi:{bank_brand_name:'VCB',account_number:'123456',transaction_date:at(301)}}}];
   for(const v of invalid as {start?:string;end?:string;when?:string;raw?:string;extra?:object}[]){
     const when=v.when??at(300);
     await f.db.update(requests).set({createdAt:v.start??at(0),expiresAt:v.end??at(900)});
     await f.db.update(bank).set({transactionAt:when,payload:JSON.stringify({...JSON.parse(credit.payload),
       transactionDate:'raw' in v?v.raw:when,...v.extra})});
     const read=await h.preview(),write=await h[route]();
     assert.equal(write.status,409,JSON.stringify({v,status:write.status,data:write.data}));
     assert.equal(read.status,409,JSON.stringify(v));
     assert.equal((await f.db.select().from(bank))[0]!.paymentId,null);
     assert.deepEqual(await f.db.select().from(receipts),h.before);
   }
  });
 }
 for(const edge of ['start','end','ICT','offset']){
  test('QR time '+route+' accepts '+edge,async t=>{
    t.mock.timers.enable({apis:['Date'],now:Date.parse(at(1200))});
    const h=await historical(route==='allocate'),{f,credit}=h;
    const when=edge==='start'?at(0):edge==='end'?at(900):at(300);
    const raw=edge==='ICT'?'2026-12-18 17:05:00':when;
    await f.db.update(requests).set({createdAt:at(0),expiresAt:at(900)});
    await f.db.update(bank).set({transactionAt:edge==='offset'?'2026-12-18T17:05:00+07:00':when,
      payload:JSON.stringify({...JSON.parse(credit.payload),transactionDate:raw})});
    assert.equal((await h.preview()).status,200);
    const result=await h[route]();
    assert.equal(result.status,200,JSON.stringify(result.data));
    assert.deepEqual(await f.db.select().from(receipts),h.before);
  });
 }
}

test('Repeated and mixed QR references cannot link the original deposit via either route',async()=>{
 const {f,credit,preview,confirm,allocate,before}=await historical(false);
 for(const content of [credit.content+' '+credit.content,credit.content+' POSML99830112026',credit.content+' WEB12345']){
  await f.db.update(bank).set({content,payload:JSON.stringify({...JSON.parse(credit.payload),content})});
  for(const run of [preview,confirm,allocate])assert.equal((await run()).status,409);
  assert.deepEqual(await f.db.select().from(receipts),before);
  assert.equal((await f.db.select().from(bank))[0]!.paymentId,null);
 }
});
