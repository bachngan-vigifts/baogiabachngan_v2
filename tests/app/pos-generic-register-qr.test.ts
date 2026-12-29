import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setup} from '../helpers/pos-fixture.ts';
import {warehouses} from '../../src/modules/catalog/schema.ts';
import {sepayTransactions as bank} from '../../src/modules/integrations/schema.ts';
import {posPaymentRequests,posRegisters} from '../../src/modules/sales/pos-schema.ts';
import {customerPayments,salesOrders} from '../../src/modules/sales/schema.ts';
import {onlyIssuedReference} from '../../src/modules/sales/api/pos-qr-recovery.ts';
import {POS_ISSUED_ORDER_NO,posOrderNoPrefix} from '../../src/modules/sales/domain/pos-qr-reference.ts';

const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
// SePay wire format: Vietnam local time without a zone.
const ict=(ms=Date.now())=>new Date(ms+7*3600_000).toISOString().slice(0,19).replace('T',' ');
let seq=70000;
const sentAt=new Map<number,string>(); // SePay retries resend the same payload, including its time.

// Same shape as production: a register that belongs to no LOCK/ML store.
async function saleAdmin(){
 const f=await setup();
 await f.db.update(warehouses).set({name:'KHO VIGIFTS'}).where(eq(warehouses.id,'pos-wh'));
 await f.db.update(posRegisters).set({name:'Sale Admin'}).where(eq(posRegisters.id,f.registerId));
 const shift=await f.open(f.mgr);
 const hook=async(content:string,amount:number,opt:{gateway?:string;id?:number}={})=>{
  const id=opt.id??++seq;
  if(!sentAt.has(id))sentAt.set(id,ict());
  const r=await f.router.handle(new Request('https://trial.test/api/staff/integrations/sepay/pos-payment',{method:'POST',
   headers:{authorization:'Apikey test-sepay-key','content-type':'application/json'},
   body:JSON.stringify({id,gateway:opt.gateway??'Vietcombank',transactionDate:sentAt.get(id),accountNumber:'123456',code:null,
    content:`MBVCB.${id}.555666.${content}.CT tu 0011223344 NGUYEN VAN A`,transferType:'in',transferAmount:amount,
    accumulated:1,subAccount:null,referenceCode:`FT${id}`,description:''})}),f.env);
  return {status:r.status,text:await r.text(),id};
 };
 return {...f,shift,hook};
}

test('mã QR chung POS_: nhận đúng mã đã cấp, không lẫn với mã có cửa hàng',()=>{
 assert.ok(POS_ISSUED_ORDER_NO.test('POS_001_22122026'));
 assert.ok(POS_ISSUED_ORDER_NO.test('POS_LOCK_001_22122026'));
 assert.ok(!POS_ISSUED_ORDER_NO.test('POS_VIG_001_22122026'));
 assert.equal(posOrderNoPrefix('POS_001_22122026'),'POS');
 assert.equal(posOrderNoPrefix('POS_ML_012_22122026'),'POS_ML');
 assert.ok(onlyIssuedReference('MBVCB.1.Thanh toan don POS00122122026.CT tu 001','POS_001_22122026'));
 assert.ok(onlyIssuedReference('Thanh toan don POS_001_22122026','POS_001_22122026'));
 assert.ok(!onlyIssuedReference('Thanh toan don POSLOCK00122122026','POS_001_22122026'),'store number is not the generic one');
 assert.ok(!onlyIssuedReference('Thanh toan don POS00122122026','POS_LOCK_001_22122026'),'generic number is not the store one');
 assert.ok(!onlyIssuedReference('Thanh toan don POS00122122026 va POS00222122026','POS_001_22122026'),'two POS references need review');
});

test('Sale Admin: tạo QR số chung, SePay báo tiền về, chốt đơn ghi một phiếu thu gắn SePay',async()=>{
 const f=await saleAdmin(),body=f.cart(f.shift.id,{method:'transfer'});
 const qr=await f.call('/pos/qr',f.mgr,'POST',body);
 assert.equal(qr.status,200,JSON.stringify(qr.data));
 const [request]=await f.db.select().from(posPaymentRequests);
 const orderNo=JSON.parse(request!.cart).reservedOrderNo as string;
 assert.match(orderNo,/^POS_\d{3}_\d{8}$/);
 await sleep(1100);
 const h=await f.hook(qr.data.content.replaceAll('_',''),qr.data.amount);
 assert.equal(h.status,200,h.text);
 assert.equal((await f.call('/pos/qr/'+qr.data.id+'/status',f.mgr)).data.paid,true);
 const done=await f.call('/pos/checkout',f.mgr,'POST',{...body,key:crypto.randomUUID(),confirmed:true,paymentRequestId:qr.data.id});
 assert.equal(done.status,201,JSON.stringify(done.data));
 assert.equal(done.data.orderNo,orderNo);
 const receipts=await f.db.select().from(customerPayments);
 assert.equal(receipts.length,1);
 const [row]=await f.db.select().from(bank);
 assert.equal(row!.paymentId,receipts[0]!.id);
 assert.equal(row!.status,'matched');
 assert.equal((await f.hook(qr.data.content.replaceAll('_',''),qr.data.amount,{id:h.id})).status,200,'retry');
 assert.equal((await f.db.select().from(customerPayments)).length,1);
 assert.equal((await f.db.select().from(salesOrders)).length,1);
});

test('Sale Admin: sai ngân hàng, sai số tiền hoặc nhắc thêm mã POS khác đều không ghi nhận',async()=>{
 const f=await saleAdmin(),body=f.cart(f.shift.id,{method:'transfer'});
 const qr=await f.call('/pos/qr',f.mgr,'POST',body);assert.equal(qr.status,200);
 await sleep(1100);
 const memo=qr.data.content.replaceAll('_','');
 assert.equal((await f.hook(memo,qr.data.amount,{gateway:'ACB'})).status,409);
 assert.equal((await f.hook(memo,qr.data.amount-1000)).status,409);
 assert.equal((await f.hook(memo+' POSLOCK00122122026',qr.data.amount)).status,409);
 assert.equal((await f.call('/pos/qr/'+qr.data.id+'/status',f.mgr)).data.paid,false);
 assert.equal((await f.db.select().from(customerPayments)).length,0);
});

test('Sale Admin: vẫn chặn tạo QR khi ngân hàng hoặc pháp nhân của quầy không hợp lệ',async()=>{
 const f=await saleAdmin(),body=f.cart(f.shift.id,{method:'transfer'});
 await f.db.update(posRegisters).set({bankAccountName:'NGUYEN VAN A'}).where(eq(posRegisters.id,f.registerId));
 assert.equal((await f.call('/pos/qr',f.mgr,'POST',body)).status,409);
 await f.db.update(posRegisters).set({bankAccountName:'BACH NGAN',bankCode:'XYZ'}).where(eq(posRegisters.id,f.registerId));
 assert.equal((await f.call('/pos/qr',f.mgr,'POST',{...body,key:crypto.randomUUID()})).status,409);
});
