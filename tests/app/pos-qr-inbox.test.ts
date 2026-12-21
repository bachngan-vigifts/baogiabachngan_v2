import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { setup } from '../helpers/pos-fixture.ts';
import { sepayTransactions } from '../../src/modules/integrations/schema.ts';
import { posPaymentRequests } from '../../src/modules/sales/pos-schema.ts';
import { customerPayments, salesOrders } from '../../src/modules/sales/schema.ts';
import { confirmPulledQrCredit } from '../../src/modules/sales/api/pos-qr-credit.ts';

async function scenario(deposit = false) {
  const f = await setup(), shift = await f.open();
  const body = f.cart(shift.id, deposit ? {depositAmount: 58320} : {method: 'transfer'});
  const {data: qr, status} = await f.call('/pos/qr', f.emp, 'POST', body);
  assert.equal(status, 200, JSON.stringify(qr));
  await f.db.update(posPaymentRequests).set({createdAt: new Date(Date.now()-10000).toISOString()})
    .where(eq(posPaymentRequests.id, qr.id));
  const transactionDate = new Date(Date.now()+7*3600000).toISOString().slice(0,19).replace('T',' ');
  const payload = {id: 12345678, gateway: 'VCB', transactionDate, transferType: 'in',
    transferAmount: qr.amount, accountNumber: '123456', content: 'Thanh toan don '+qr.content.replaceAll('_','')};
  const send = (overrides = {}, authorization = 'Apikey test-sepay-key') =>
    f.router.handle(new Request('https://trial.test/api/staff/integrations/sepay/payment', {
      method: 'POST', headers: {authorization, 'content-type':'application/json'},
      body: JSON.stringify({...payload,...overrides})
    }), f.env);
  const paid = async () => (await f.call('/pos/qr/'+qr.id+'/status', f.emp)).data.paid;
  return {f, body, qr, send, paid, payload};
}

for (const deposit of [false,true]) test('Webhook chung xác nhận ngay QR '+(deposit?'cọc':'quầy')+' và không thu trùng', async () => {
  const s=await scenario(deposit);
  const {f, body, qr, send, paid} = s;
  assert.equal(await paid(), false);
  const responses = await Promise.all([send(), send()]);
  assert.deepEqual(responses.map(r => r.status), [200, 200]);
  assert.equal(await paid(), true);
  assert.equal((await send()).status, 200);
  const events = await f.db.select().from(sepayTransactions);
  assert.equal(events.length, 1);
  assert.equal(await confirmPulledQrCredit(f.db, events[0]!.id), null);
  assert.equal((await f.db.select().from(customerPayments)).length, 0);
  const delivery = {address:'123 Test',receiverName:'Khách',receiverPhone:'0901234567',plannedDate:'2026-11-25',deliveryMethod:'nhat_tin'};
  const checkout = {...body, key:crypto.randomUUID(), method:'transfer',
    ...(deposit ? {fulfillmentMode:'cod', delivery} : {confirmed:true}), paymentRequestId:qr.id};
  const sale = await f.call('/pos/checkout', f.emp, 'POST', checkout);
  assert.equal(sale.status, 201, JSON.stringify(sale.data));
  assert.equal((await send()).status, 200);
  const booked=await f.db.select().from(sepayTransactions);
  assert.equal((await send({transferAmount:qr.amount+1})).status,409);
  await pull(s);
  assert.deepEqual(await f.db.select().from(sepayTransactions),booked);
  assert.equal((await f.call('/pos/checkout',f.emp,'POST',checkout)).data.id,sale.data.id);
  const receipts = await f.db.select().from(customerPayments);
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0]!.amount, qr.amount);
  assert.equal((await f.db.select().from(sepayTransactions))[0]!.paymentId, receipts[0]!.id);
});

test('Webhook không xác thực hoặc tiền ra không vào sổ', async () => {
  const {f, send, paid} = await scenario();
  assert.equal((await send({}, 'Apikey wrong')).status, 401);
  assert.equal((await send({transferType:'out'})).status, 400);
  assert.equal(await paid(), false);
  assert.equal((await f.db.select().from(sepayTransactions)).length, 0);
});
for (const bad of [{gateway:'ACB'}, {accountNumber:'123450'}, {transferAmount:1}, {transactionDate:'2020-01-01 00:00:00'}]) {
  test('Webhook không xác nhận QR khi sai '+Object.keys(bad)[0], async () => {
    const {send, paid} = await scenario();
    assert.equal((await send(bad)).status, 200);
    assert.equal(await paid(), false);
  });
}

test('Mã POS lẫn mã đơn web phải chờ đối soát', async () => {
  const {f, send, paid, qr} = await scenario();
  assert.equal((await send({content:qr.content+' DH21661'})).status, 200);
  assert.equal(await paid(), false);
  assert.equal((await f.db.select().from(sepayTransactions))[0]!.status, 'review');
});

type Fixture = Awaited<ReturnType<typeof scenario>>;
function apiRow({payload:p}: Fixture, bank = 'Vietcombank') {
  return {id:p.id, account_number:p.accountNumber, bank_brand_name:bank,
    transaction_date:p.transactionDate, transaction_content:p.content, amount_in:p.transferAmount, amount_out:0};
}
async function seed(s: Fixture, bank?: string) {
  const {payload:p, f} = s;
  const at = new Date(p.transactionDate.replace(' ','T')+'+07:00').toISOString();
  await f.db.insert(sepayTransactions).values({id:crypto.randomUUID(),providerId:String(p.id),
    transferType:'in',amount:p.transferAmount,accountNumber:p.accountNumber,transactionAt:at,
    content:p.content,receivedAt:at,status:'review',reason:'Đã tải từ API SePay; chờ đối soát, chưa ghi thu.',
    payload:JSON.stringify({...p,gateway:undefined,source:'sepay_api',sepayApi:apiRow(s,bank)})});
}
async function pull(s: Fixture, bank?:string, overrides={}) {
  const {f} = s;
  const res = await f.router.handle(new Request('https://trial.test/api/staff/sepay/pull-today',{
    method:'POST', headers:{origin:'https://trial.test',cookie:f.mgr,'content-type':'application/json'},body:'{}'
  }),{...f.env,nowSec:()=>Date.parse(s.payload.transactionDate.replace(' ','T')+'+07:00')/1000,
    sepayApiToken:'TEST_TOKEN_LOCAL_ONLY',sepayApiFetch:async input=>Response.json(
      new URL(String(input)).pathname.endsWith('/count') ? {status:200,count_transactions:1} :
        {status:200,transactions:[{...apiRow(s,bank),...overrides}]})});
  assert.equal(res.status,200,await res.text());
}

for(const deposit of [false,true]) {
  const kind=deposit?'cọc':'quầy';
  for(const [label, fields] of Object.entries({bank:{gateway:'ACB'},
    alias:{account_number:'999999'}, account:{accountNumber:'999999'}, conflicting:{bankCode:'ACB'}})) {
    test('QR '+kind+' chặn callback khác giao dịch đã lưu '+label,async()=>{
      const s=await scenario(deposit);
      await seed(s);
      assert.equal((await s.send(fields)).status,200);
      assert.equal(await s.paid(),false);
      await pull(s);
      await s.send();
      assert.equal(await s.paid(),false);
      assert.equal((await s.f.db.select().from(customerPayments)).length,0);
    });
  }
  for(const via of ['webhook','pull','seed','incomplete-retry'])test('QR '+kind+' bổ sung ngân hàng qua '+via,async()=>{
    const s=await scenario(deposit);
    if(via==='seed')await seed(s,'');
    else if(via==='incomplete-retry')await seed(s);
    if(via!=='seed')assert.equal((await s.send({gateway:undefined})).status,200);
    const before=await s.f.call('/pos/qr/'+s.qr.id+'/status',s.f.emp);
    assert.equal(before.data.paid,false);
    assert.ok(!before.data.requiresReconciliation);
    if(via==='pull')await pull(s);
    else assert.equal((await s.send()).status,200);
    assert.equal(await s.paid(),true);
    await pull(s);
    assert.equal((await s.f.db.select().from(sepayTransactions)).length,1);
    assert.equal((await s.f.db.select().from(customerPayments)).length,0);
  });
  for(const via of ['bank','amount','content','pull-amount','pull-content'])
  test('QR '+kind+' chặn chốt sau mâu thuẫn '+via,async()=>{
    const s=await scenario(deposit);
    const {f,body,qr,send,paid}=s;
    assert.equal((await send()).status,200);
    assert.equal(await paid(),true);
    const other='Thanh toan POS_LOCK_777_01122026';
    if(via==='bank')await pull(s,'ACB');
    else if(via.startsWith('pull'))await pull(s,'VCB',via==='pull-content'?{transaction_content:other}:{amount_in:qr.amount+1});
    else assert.equal((await send(via==='amount'?{transferAmount:qr.amount+1}:{content:other})).status,200);
    await pull(s);
    await send();
    assert.equal(await paid(),false);
    const status=await f.call('/pos/qr/'+qr.id+'/status',f.emp);
    assert.equal(status.data.requiresReconciliation,true);
    const sale=await f.call('/pos/checkout',f.emp,'POST',{...body,key:crypto.randomUUID(),method:'transfer',
      ...(deposit?{fulfillmentMode:'cod',delivery:{address:'123 Test',receiverName:'Khách',receiverPhone:'0901234567',plannedDate:'2026-11-25',deliveryMethod:'nhat_tin'}}:{confirmed:true}),
      paymentRequestId:qr.id});
    assert.equal(sale.status,409,JSON.stringify(sale.data));
    assert.equal((await f.db.select().from(salesOrders)).length,0);
    assert.equal((await f.db.select().from(customerPayments)).length,0);
  });
  test('QR '+kind+' ngân hàng lưu sai, callback đúng',async()=>{
    const s=await scenario(deposit);
    await seed(s,'ACB');
    await s.send();
    assert.equal(await s.paid(),false);
  });
  for(const gateway of ['VCB','ACB']) test('QR '+kind+' đồng thời webhook và tải '+gateway,async()=>{
    const s=await scenario(deposit);
    const [res]=await Promise.all([s.send({gateway}),pull(s)]);
    assert.equal(res.status,200);
    assert.equal(await s.paid(),gateway==='VCB');
    assert.equal((await s.f.db.select().from(sepayTransactions)).length,1);
    assert.equal((await s.f.db.select().from(customerPayments)).length,0);
  });
}

for(const deposit of [false,true])test('PG: chốt QR '+(deposit?'cọc':'quầy')+' đồng thời với webhook mâu thuẫn', {skip:!process.env.TEST_PG_URL},async()=>{
  const s=await scenario(deposit);
  const {f,qr,body,send}=s;
  assert.equal((await send()).status,200);
  const delivery={address:'123 Test',receiverName:'Khách',receiverPhone:'0901234567',plannedDate:'2026-11-25',deliveryMethod:'nhat_tin'};
  const request={...body,key:crypto.randomUUID(),method:'transfer',paymentRequestId:qr.id,
    ...(deposit?{fulfillmentMode:'cod',delivery}:{confirmed:true})};
  const checkout=()=>f.call('/pos/checkout',f.emp,'POST',request);
  const [sale,hook]=await Promise.all([checkout(),send({transferAmount:qr.amount+1})]);
  assert.ok([201,409].includes(sale.status),JSON.stringify(sale.data));
  const committed=sale.status===201;
  assert.equal(hook.status,committed?409:200);
  await pull(s);
  const retry=await checkout();
  const orders=await f.db.select().from(salesOrders);
  const receipts=await f.db.select().from(customerPayments);
  const [event]=await f.db.select().from(sepayTransactions);
  assert.equal(orders.length,committed?1:0);
  assert.equal(receipts.length,orders.length);
  if(committed){
    assert.equal(retry.data.id,sale.data.id);
    assert.equal(event!.orderId,sale.data.id);
    assert.equal(event!.paymentId,receipts[0]!.id);
    assert.equal(receipts[0]!.amount,qr.amount);
  }else{
    assert.equal(retry.status,409);
    assert.equal(event!.status,'review');
    assert.equal(event!.paymentId,null);
  }
});
