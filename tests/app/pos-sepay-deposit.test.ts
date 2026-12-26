import { productPrices } from '../../src/modules/catalog/schema.ts';
import { positionPermissions } from '../../src/modules/staff/schema.ts';
import { posRegisters } from '../../src/modules/sales/pos-schema.ts';
import { stockBalances } from '../../src/modules/inventory/schema.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { setup } from '../helpers/pos-fixture.ts';
import { sepayTransactions } from '../../src/modules/integrations/schema.ts';
import { posPaymentRequests } from '../../src/modules/sales/pos-schema.ts';
import { salesOrders, customerPayments, deliveries } from '../../src/modules/sales/schema.ts';
import { sepayReconciliationStates } from '../../src/modules/sales/sepay-allocation-schema.ts';

test('COD selects a scoped existing bank credit and records exactly one deposit', async () => {
  const f=await setup(), shift=await f.open(), amount=50000;
  const transactionAt=new Date(Date.now()-86400000).toISOString();
  const add=async (extra:Partial<typeof sepayTransactions.$inferInsert>={})=>{
    const id=crypto.randomUUID();
    await f.db.insert(sepayTransactions).values({id,providerId:id,transferType:'in',amount,accountNumber:'123456',transactionAt,content:'Khach gui tien coc',payload:JSON.stringify({transactionDate:transactionAt,gateway:'VCB',accountNumber:'123456'}),receivedAt:transactionAt,status:'unmatched',...extra});
    return id;
  };
  const bank=await add();
  const blocked=await Promise.all([
    add({payload:'{}'}),add({payload:JSON.stringify({gateway:'ACB',accountNumber:'123456'})}),
    add({accountNumber:'654321'}), add({amount:amount-1}), add({content:'CTCP DICH VU GIAO HANG NHANH-3376043'}),
    add({content:'Thanh toán đơn POS_LOCK_001_22102026'}), add({status:'matched'}),add({transferType:'out'}),
    add({transactionAt:new Date(Date.now()-15*86400000).toISOString()}),add(),
  ]);
  await f.db.insert(sepayReconciliationStates).values({transactionId:blocked.at(-1)!,revision:0});
  const path='/pos/sepay-deposit-candidates?purpose=cod&'+new URLSearchParams({shiftId:shift.id,registerId:f.registerId,amount:String(amount)});
  assert.equal((await f.call(path,f.emp)).status,403);
  assert.equal((await f.call(path.replace(f.registerId,'bad'),f.mgr)).status,400);
  const result=await f.call(path,f.mgr);
  assert.equal(result.status,200,JSON.stringify(result.data));
  assert.deepEqual(result.data.candidates,[{id:bank,amount,transactionAt,content:'Khach gui tien coc',accountLast4:'3456'}]);
  assert.equal((await f.db.select().from(salesOrders)).length,0);
  assert.equal((await f.db.select().from(customerPayments)).length,0);
  const selection={id:bank,reason:'Đã kiểm tra tiền cọc của đúng khách',confirmed:true};
  const checkout=f.cart(shift.id,{fulfillmentMode:'cod',method:'transfer',depositAmount:amount,delivery:{deliveryMethod:'anh_chinh',address:'Địa chỉ kiểm thử'},sepayDeposit:selection});
  assert.equal((await f.call('/pos/checkout',f.emp,'POST',checkout)).status,403);
  assert.equal((await f.call('/pos/checkout',f.mgr,'POST',{...checkout,confirmed:true})).status,400);
  assert.equal((await f.call('/pos/checkout',f.mgr,'POST',{...checkout,paymentRequestId:'another-qr'})).status,400);
  for(const id of blocked)assert.equal((await f.call('/pos/checkout',f.mgr,'POST',{...checkout,sepayDeposit:{...selection,id}})).status,409);
  assert.equal((await f.db.select().from(customerPayments)).length,0);
  const [desk]=await f.db.select().from(posRegisters).where(eq(posRegisters.id,f.registerId));
  await f.db.insert(posRegisters).values({...desk!,id:'conflicting',name:'Other desk',bankAccount:'123 456',bankAccountName:'VIGIFTS',active:false});
  assert.deepEqual((await f.call(path,f.mgr)).data.candidates,[]);
  assert.equal((await f.call('/pos/checkout',f.mgr,'POST',{...checkout,purpose:'legacy'})).status,409);
  await f.db.update(posRegisters).set({bankAccount:'009876'}).where(eq(posRegisters.id,'conflicting'));
  await f.db.update(posRegisters).set({bankCode:'ACB'}).where(eq(posRegisters.id,f.registerId));
  assert.equal((await f.call('/pos/checkout',f.mgr,'POST',checkout)).status,409);
  await f.db.update(posRegisters).set({bankCode:'VCB'}).where(eq(posRegisters.id,f.registerId));
  assert.equal((await f.db.select().from(salesOrders)).length,0);
  assert.equal((await f.db.select().from(stockBalances))[0]!.qty,10);
  const raced=await Promise.all([f.call('/pos/checkout',f.mgr,'POST',checkout),f.call('/pos/checkout',f.mgr,'POST',{...checkout,key:crypto.randomUUID()})]);
  assert.deepEqual(raced.map(r=>r.status).sort(),[201,409],JSON.stringify(raced.map(r=>r.data)));
  const done=raced[0]!.status===201?raced[0]!:raced[1]!;
  const goodPayload=raced[0]!.status===201?checkout:{...checkout,key:(await f.db.select().from(salesOrders))[0]!.checkoutKey};
  assert.equal((await f.call('/pos/checkout',f.mgr,'POST',goodPayload)).data.id,done.data.id);
  const [[pay],[event],[ship]]=await Promise.all([f.db.select().from(customerPayments),f.db.select().from(sepayTransactions).where(eq(sepayTransactions.id,bank)),f.db.select().from(deliveries)]);
  assert.equal(pay!.amount,amount);
  assert.equal(pay!.paymentSource,'pos_cod_deposit');
  assert.equal(pay!.paidAt,new Date(Date.parse(transactionAt)+7*3600000).toISOString().slice(0,10));
  assert.ok(Date.parse(pay!.createdAt)>Date.parse(transactionAt));
  assert.equal(event!.paymentId,pay!.id);
  assert.equal(event!.status,'matched');
  assert.equal(ship!.codAmount,done.data.total-amount);
  assert.equal((await f.db.select().from(customerPayments)).length,1);
  assert.deepEqual((await f.call(path,f.mgr)).data.candidates,[]);
});

test('COD refuses to create a second receipt when a manual candidate or open QR already exists', async () => {
  const f=await setup(), shift=await f.open(), amount=60000, id=crypto.randomUUID(), now=new Date(Date.now()-5000).toISOString();
  await f.db.insert(sepayTransactions).values({id,providerId:id,transferType:'in',amount,accountNumber:'123456',transactionAt:now,content:'Khach gui tien',payload:JSON.stringify({transactionDate:now,gateway:'VCB',accountNumber:'123456'}),receivedAt:now,status:'unmatched'});
  const cart=f.cart(shift.id,{fulfillmentMode:'cod',method:'transfer',depositAmount:amount,delivery:{deliveryMethod:'anh_chinh',address:'Địa chỉ thử'}});
  const qr=await f.call('/pos/qr',f.emp,'POST',cart);assert.equal(qr.status,200,JSON.stringify(qr.data));
  const selection={id,reason:'Đã kiểm tra khoản chuyển gốc',confirmed:true};
  assert.equal((await f.call('/pos/checkout',f.mgr,'POST',{...cart,sepayDeposit:selection})).status,409);
  assert.equal((await f.call('/pos/checkout',f.emp,'POST',{...cart,confirmed:true,paymentRequestId:qr.data.id})).status,409,'không tự xác nhận khi SePay chưa báo');
  await f.sepayPay(qr.data);
  assert.equal((await f.call('/pos/checkout',f.emp,'POST',{...cart,confirmed:true,paymentRequestId:qr.data.id})).status,201);
  // Simulate an older COD receipt that predates the durable bank link.
  const [existing]=await f.db.select().from(customerPayments);
  assert.ok(existing);
  await f.db.delete(sepayTransactions).where(eq(sepayTransactions.paymentId,existing.id));
  const rejected=await f.call('/pos/checkout',f.mgr,'POST',{...cart,key:crypto.randomUUID(),sepayDeposit:selection});
  assert.equal(rejected.status,409,JSON.stringify(rejected.data));
  assert.equal((await f.db.select().from(customerPayments)).length,1);
  assert.equal((await f.db.select().from(sepayTransactions).where(eq(sepayTransactions.id,id)))[0]!.paymentId,null);
});

test('bán tại quầy chuyển khoản không qua QR: chọn giao dịch SePay đã về, ghi thu đúng một lần và gắn giao dịch', async () => {
  const f=await setup(), shift=await f.open(), amount=194400, id=crypto.randomUUID(), at=new Date(Date.now()-60000).toISOString();
  await f.db.insert(sepayTransactions).values({id,providerId:id,transferType:'in',amount,accountNumber:'123456',transactionAt:at,content:'Khach chuyen tien mua ly',payload:JSON.stringify({transactionDate:at,gateway:'VCB',accountNumber:'123456'}),receivedAt:at,status:'unmatched'});
  const selection={id,reason:'Khách chuyển khoản tự gõ số tài khoản',confirmed:true};
  const cart=f.cart(shift.id,{method:'transfer',confirmed:true,sepayDeposit:selection});
  assert.equal((await f.call('/pos/checkout',f.emp,'POST',cart)).status,403,'cần quyền đối soát SePay');
  assert.equal((await f.call('/pos/checkout',f.mgr,'POST',{...cart,sepayDeposit:{...selection,reason:'ngắn'}})).status,400);
  const sale=await f.call('/pos/checkout',f.mgr,'POST',cart);
  assert.equal(sale.status,201,JSON.stringify(sale.data));
  const [p]=await f.db.select().from(customerPayments).where(eq(customerPayments.orderId,sale.data.id));
  assert.deepEqual([p!.amount,p!.method],[amount,'transfer']);
  const [tx]=await f.db.select().from(sepayTransactions).where(eq(sepayTransactions.id,id));
  assert.deepEqual([tx!.status,tx!.orderId,tx!.paymentId],['matched',sale.data.id,p!.id]);
  assert.equal((await f.call('/pos/checkout',f.mgr,'POST',cart)).data.replayed,true);
  assert.equal((await f.call('/pos/checkout',f.mgr,'POST',{...cart,key:crypto.randomUUID()})).status,409,'giao dịch đã gắn không dùng lại');
  assert.equal((await f.db.select().from(customerPayments)).length,1);
});

test('Bán thường links only the selected advance to a partial or full counter deposit, once',async()=>{
 const f=await setup(),shift=await f.open();
 for(const amount of [50000,194400]){
  const id=crypto.randomUUID(),transactionAt=new Date(Date.now()-86400000).toISOString();
  const payload=JSON.stringify({transactionDate:transactionAt,gateway:'Vietcombank',accountNumber:'123456'});
  await f.db.insert(sepayTransactions).values({id,providerId:id,transferType:'in',amount,accountNumber:'123456',
    transactionAt,content:'Khach gui truoc',payload,receivedAt:transactionAt,status:'unmatched'});
  const path='/pos/counter-deposit/sepay-candidates?'+new URLSearchParams({shiftId:shift.id,registerId:f.registerId,amount:String(amount)});
  const list=await f.call(path,f.mgr);
  assert.deepEqual(list.data.candidates.map((c:any)=>c.id),[id]);
  const sepayDeposit={id,confirmed:true,reason:'Khách đã chuyển trước khi đặt hàng'};
  const body=f.cart(shift.id,{counterDeposit:true,initialAmount:amount,method:'transfer',confirmed:true,sepayDeposit});
  const checkout=(b:Record<string,unknown>=body,cookie=f.mgr)=>f.call('/pos/checkout',cookie,'POST',b);
  assert.equal((await checkout(body,f.emp)).status,403);
  assert.equal((await checkout({...body,paymentRequestId:'qr'})).status,400);
  assert.equal((await checkout({...body,initialAmount:amount-1})).status,409);
  if(amount===50000){
   assert.equal((await f.call(path,f.emp)).status,403);
   const [reg]=await f.db.select().from(posRegisters).where(eq(posRegisters.id,f.registerId));
   const other=eq(posRegisters.id,'other');
   await f.db.insert(posRegisters).values({...reg!,id:'other',name:'Other desk',bankAccount:'123 456',bankAccountName:'VIGIFTS',active:false});
   assert.equal((await f.call(path.replace(f.registerId,'other'),f.mgr)).status,400);
   for(const patch of [{bankAccountName:'VIGIFTS'},{bankAccountName:'UNKNOWN'},{bankAccountName:'BACH NGAN',bankCode:''}]){
    await f.db.update(posRegisters).set(patch).where(other);
    assert.deepEqual((await f.call(path,f.mgr)).data,{candidates:[]});
    assert.deepEqual((await f.call(path+'&purpose=legacy',f.mgr)).data,{candidates:[]});
    const denied=await checkout();
    assert.equal(denied.status,409);
    assert.doesNotMatch(JSON.stringify(denied.data),/VIGIFTS|Other desk|123 456|UNKNOWN/i);
   }
   assert.equal((await f.db.select().from(salesOrders)).length,0);
   assert.equal((await f.db.select().from(customerPayments)).length,0);
   assert.equal((await f.db.select().from(stockBalances))[0]!.qty,10);
   assert.equal((await f.db.select().from(sepayTransactions))[0]!.status,'unmatched');
   for(const patch of [{bankCode:'VCB',bankAccountName:'BACH NGAN'},{bankCode:'ACB',bankAccountName:'VIGIFTS'}]){
    await f.db.update(posRegisters).set(patch).where(other);
    assert.equal((await f.call(path,f.mgr)).data.candidates[0].id,id);
   }
  }
  for(const invalid of ['{}',...['0123456','123-456','',123456,undefined].map(accountNumber=>JSON.stringify({accountNumber,gateway:'VCB'})),JSON.stringify({gateway:'ACB',accountNumber:'123456'})]){
   await f.db.update(sepayTransactions).set({payload:invalid}).where(eq(sepayTransactions.id,id));
   if(invalid==='{}'){
    const legacy=path.replace('/counter-deposit/sepay-candidates','/sepay-deposit-candidates');
    const old=(await f.call(legacy,f.mgr)).data.candidates[0];
    assert.equal(old,undefined);
    assert.equal((await checkout({...body,purpose:'legacy',sepayDeposit:{...sepayDeposit,id,purpose:'legacy'}})).status,409);
    assert.equal((await checkout({...body,fulfillmentMode:'cod',depositAmount:amount})).status,400);
    assert.equal((await f.db.select().from(sepayTransactions).where(eq(sepayTransactions.id,id)))[0]!.paymentId,null);
   }
   assert.deepEqual((await f.call(path,f.mgr)).data.candidates,[]);
   assert.equal((await checkout()).status,409);
  }
  await f.db.update(posRegisters).set({bankAccount:' 123 456 '}).where(eq(posRegisters.id,f.registerId));
  await f.db.update(sepayTransactions).set({accountNumber:'123\t456',payload:JSON.stringify({transactionDate:transactionAt,gateway:'VCB',accountNumber:'12\u00a03456'})}).where(eq(sepayTransactions.id,id));
  assert.equal((await f.call(path,f.mgr)).data.candidates[0].accountLast4,'3456');
  const sale=await checkout();
  assert.equal(sale.status,201,JSON.stringify(sale.data));
  assert.equal(sale.data.remaining,194400-amount);
  assert.equal((await checkout()).data.replayed,true);
  assert.equal((await checkout({...body,rows:[{...body.rows[0],qty:3}]})).status,409);
  assert.equal((await checkout({...body,key:crypto.randomUUID()})).status,409);
  const payments=await f.db.select().from(customerPayments).where(eq(customerPayments.orderId,sale.data.id));
  assert.equal(payments.length,1);assert.equal(payments[0]!.amount,amount);
  assert.equal(payments[0]!.paymentSource,'pos_deposit');
  assert.equal(payments[0]!.paidAt,new Date(Date.parse(transactionAt)+7*3600000).toISOString().slice(0,10));
  assert.ok(Date.parse(payments[0]!.createdAt)>Date.parse(transactionAt));
  const [event]=await f.db.select().from(sepayTransactions).where(eq(sepayTransactions.id,id));
  assert.equal(event!.paymentId,payments[0]!.id);assert.equal(event!.orderId,sale.data.id);
  assert.deepEqual((await f.call(path,f.mgr)).data.candidates,[]);
 }
});

test('COD: QR cọc đã hết hạn chưa nhận tiền vẫn chọn được giao dịch SePay khách chuyển không theo QR; QR còn hạn thì chặn', async () => {
  const f=await setup(), shift=await f.open(), amount=60000, id=crypto.randomUUID(), at=new Date(Date.now()-5000).toISOString();
  await f.db.insert(sepayTransactions).values({id,providerId:id,transferType:'in',amount,accountNumber:'123456',transactionAt:at,content:'Khach chuyen coc',payload:JSON.stringify({transactionDate:at,gateway:'VCB',accountNumber:'123456'}),receivedAt:at,status:'unmatched'});
  const cart=f.cart(shift.id,{fulfillmentMode:'cod',method:'transfer',depositAmount:amount,delivery:{deliveryMethod:'anh_chinh',address:'Địa chỉ thử'}});
  const qr=await f.call('/pos/qr',f.emp,'POST',cart);assert.equal(qr.status,200,JSON.stringify(qr.data));
  const selection={id,reason:'Khách tự chuyển không quét QR',confirmed:true};
  assert.equal((await f.call('/pos/checkout',f.mgr,'POST',{...cart,sepayDeposit:selection})).status,409,'QR còn hạn: chặn');
  await f.db.update(posPaymentRequests).set({expiresAt:'2020-01-01T00:00:00.000Z'}).where(eq(posPaymentRequests.id,qr.data.id));
  const sale=await f.call('/pos/checkout',f.mgr,'POST',{...cart,key:crypto.randomUUID(),sepayDeposit:selection});
  assert.equal(sale.status,201,JSON.stringify(sale.data));
  const [tx]=await f.db.select().from(sepayTransactions).where(eq(sepayTransactions.id,id));
  assert.deepEqual([tx!.status,tx!.orderId],['matched',sale.data.id]);
  assert.equal((await f.db.select().from(customerPayments)).length,1);
});


test('same shift COD restores confirmed 451640 QR with shipping 33000, no generic credit or double receipt',async()=>{
 const f=await setup(),shift=await f.open();
 await f.db.update(productPrices).set({price:418640}).where(eq(productPrices.policyId,'retail-vat'));
 const b=f.cart(shift.id,{method:'transfer',confirmed:true,fulfillmentMode:'cod',depositAmount:451640,shippingFee:33000,
 rows:[{sku:'00123',qty:1,discountType:'percent',discountValue:0}],delivery:{deliveryMethod:'anh_chinh',address:'Địa chỉ kiểm thử'}});
 const qr=await f.call('/pos/qr',f.emp,'POST',b);assert.equal(qr.status,200,JSON.stringify(qr.data));
 assert.equal(qr.data.amount,451640);
 const preview=(extra={},who=f.emp)=>f.call('/pos/confirmed-deposit-qr-preview',who,'POST',{...b,...extra});
 assert.equal((await preview()).status,403);
 await f.db.insert(positionPermissions).values(['page.sepay','sepay.reconcile-incoming'].map(permission=>({positionId:'sales-lock',permission}))).onConflictDoNothing();
 assert.equal((await preview()).data.qr,null);
 await f.sepayPay(qr.data);
 const p=await preview();assert.equal(p.status,200,JSON.stringify(p.data));assert.equal(p.data.qr.id,qr.data.id);
 assert.equal(p.data.qr.amount,451640);
 const list=await f.call('/pos/sepay-deposit-candidates?purpose=cod&'+new URLSearchParams({shiftId:shift.id,registerId:f.registerId,amount:'451640'}),f.emp);
 assert.deepEqual(list.data.candidates,[]);
 for(const extra of [{shippingFee:33001},{depositAmount:451639},{rows:[{sku:'00123',qty:2}]},{customerId:'wrong'}]){
   const r=await preview(extra);assert.ok(r.status>=400||r.data.qr===null,JSON.stringify(r.data));
 }
 assert.equal((await f.db.select().from(salesOrders)).length,0);
 assert.equal((await f.db.select().from(customerPayments)).length,0);
 const checkout={...b,paymentRequestId:p.data.qr.id};
 const pair=await Promise.all([f.call('/pos/checkout',f.emp,'POST',checkout),f.call('/pos/checkout',f.emp,'POST',{...checkout,key:crypto.randomUUID()})]);
 assert.deepEqual(pair.map(x=>x.status).sort(),[201,409],JSON.stringify(pair.map(x=>x.data)));
 const [sale]=await f.db.select().from(salesOrders),[pay]=await f.db.select().from(customerPayments),[credit]=await f.db.select().from(sepayTransactions);
 assert.equal(sale!.orderNo,qr.data.orderNo);assert.equal(pay!.amount,451640);assert.equal(pay!.paymentSource,'pos_cod_deposit');assert.equal(credit!.paymentId,pay!.id);
 assert.equal((await f.db.select().from(customerPayments)).length,1);assert.equal((await preview()).data.qr,null);
});
test('confirmed partial advance lookup is original shift only and cannot use a changed bank record',async()=>{
 const f=await setup(),shift=await f.open(),b=f.cart(shift.id,{method:'transfer',confirmed:true,counterDeposit:true,initialAmount:50000,depositAmount:50000});
 const qr=await f.call('/pos/qr',f.emp,'POST',b);assert.equal(qr.status,200,JSON.stringify(qr.data));await f.sepayPay(qr.data);
 const preview=(extra={})=>f.call('/pos/confirmed-deposit-qr-preview',f.mgr,'POST',{...b,...extra});
 assert.equal((await preview()).data.qr.id,qr.data.id);
 const [event]=await f.db.select().from(sepayTransactions);await f.db.update(sepayTransactions).set({amount:50001}).where(eq(sepayTransactions.id,event!.id));
 assert.equal((await preview()).status,409);await f.db.update(sepayTransactions).set({amount:50000}).where(eq(sepayTransactions.id,event!.id));
 assert.equal((await preview()).data.qr.id,qr.data.id);
 const counter:Record<string,unknown>={...b};delete counter.depositAmount;const saved=await f.call('/pos/checkout',f.emp,'POST',{...counter,paymentRequestId:qr.data.id});assert.equal(saved.status,201,JSON.stringify(saved.data));assert.equal((await f.db.select().from(customerPayments)).length,1);
});
