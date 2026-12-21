import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { setup } from '../helpers/pos-fixture.ts';
import { sepayTransactions } from '../../src/modules/integrations/schema.ts';
import { posPaymentRequests } from '../../src/modules/sales/pos-schema.ts';
import { customerPayments } from '../../src/modules/sales/schema.ts';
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
  const {f, body, qr, send, paid} = await scenario(deposit);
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
  const sale = await f.call('/pos/checkout', f.emp, 'POST', {...body, key:crypto.randomUUID(), method:'transfer',
    ...(deposit ? {fulfillmentMode:'cod', delivery} : {confirmed:true}), paymentRequestId:qr.id});
  assert.equal(sale.status, 201, JSON.stringify(sale.data));
  assert.equal((await send()).status, 200);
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
async function pull(s: Fixture, bank?:string) {
  const {f} = s;
  const res = await f.router.handle(new Request('https://trial.test/api/staff/sepay/pull-today',{
    method:'POST', headers:{origin:'https://trial.test',cookie:f.mgr,'content-type':'application/json'},body:'{}'
  }),{...f.env,nowSec:()=>Date.parse(s.payload.transactionDate.replace(' ','T')+'+07:00')/1000,
    sepayApiToken:'TEST_TOKEN_LOCAL_ONLY',sepayApiFetch:async input=>Response.json(
      new URL(String(input)).pathname.endsWith('/count') ? {status:200,count_transactions:1} :
        {status:200,transactions:[apiRow(s,bank)]})});
  assert.equal(res.status,200,await res.text());
}

for(const deposit of [false,true]) {
  const kind=deposit?'cọc':'quầy';
  for(const [label, fields] of Object.entries({bank:{gateway:'ACB'}, missing:{gateway:undefined},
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
  test('QR '+kind+' chặn chốt nếu lần tải sau báo khác ngân hàng',async()=>{
    const s=await scenario(deposit);
    const {f,body,qr,send,paid}=s;
    assert.equal((await send()).status,200);
    assert.equal(await paid(),true);
    await pull(s,'ACB');
    assert.equal(await paid(),false);
    const status=await f.call('/pos/qr/'+qr.id+'/status',f.emp);
    assert.equal(status.data.requiresReconciliation,true);
    const sale=await f.call('/pos/checkout',f.emp,'POST',{...body,key:crypto.randomUUID(),method:'transfer',
      ...(deposit?{fulfillmentMode:'cod',delivery:{address:'123 Test',receiverName:'Khách',receiverPhone:'0901234567',plannedDate:'2026-11-25',deliveryMethod:'nhat_tin'}}:{confirmed:true}),
      paymentRequestId:qr.id});
    assert.equal(sale.status,409,JSON.stringify(sale.data));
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
