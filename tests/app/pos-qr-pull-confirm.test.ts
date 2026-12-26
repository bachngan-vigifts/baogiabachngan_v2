import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { setup } from '../helpers/pos-fixture.ts';
import { sepayTransactions } from '../../src/modules/integrations/schema.ts';
import { posPaymentRequests, posShifts } from '../../src/modules/sales/pos-schema.ts';
import { customerPayments } from '../../src/modules/sales/schema.ts';
import { confirmPulledQrCredit } from '../../src/modules/sales/api/pos-qr-credit.ts';

/** Giao dịch tải từ API SePay (không qua webhook), giống dữ liệu production. */
async function pulled(f: Awaited<ReturnType<typeof setup>>, amount: number, content: string, ms = Date.now() - 1000) {
  const id = String(Math.floor(Math.random() * 1e9)), t = new Date(Math.floor(ms / 1000) * 1000), at = t.toISOString().replace('.000Z', '.000Z');
  const ict = new Date(t.getTime() + 7 * 3600_000).toISOString().slice(0, 19).replace('T', ' ');
  const payload = { id, transferType: 'in', transferAmount: amount, accountNumber: '123456', content, transactionDate: ict, source: 'sepay_api',
    sepayApi: { id, bank_brand_name: 'VCB', account_number: '123456', transaction_date: ict, amount_out: '0.00', amount_in: amount + '.00', transaction_content: content } };
  const row = crypto.randomUUID();
  await f.db.insert(sepayTransactions).values({ id: row, providerId: id, transferType: 'in', amount, accountNumber: '123456', transactionAt: at, content,
    payload: JSON.stringify(payload), receivedAt: at, status: 'review', reason: 'Đã tải từ API SePay; chờ đối soát, chưa ghi thu.' });
  return row;
}

test('SePay tải về theo lịch có đúng mã QR POS: tự xác nhận QR, quầy chốt đơn và gắn giao dịch, không cần tích tay', async () => {
  const f = await setup(), shift = await f.open(), body = f.cart(shift.id, { method: 'transfer' });
  const qr = await f.call('/pos/qr', f.emp, 'POST', body); assert.equal(qr.status, 200, JSON.stringify(qr.data));
  await f.db.update(posPaymentRequests).set({ createdAt: new Date(Date.now() - 10000).toISOString() }).where(eq(posPaymentRequests.id, qr.data.id));
  const wrong = await pulled(f, qr.data.amount - 1, 'Thanh toan don ' + qr.data.content);
  assert.equal(await confirmPulledQrCredit(f.db, wrong), null, 'sai số tiền: không xác nhận');
  await f.db.delete(sepayTransactions).where(eq(sepayTransactions.id, wrong));
  const id = await pulled(f, qr.data.amount, 'MBVCB.123.Thanh toan don ' + qr.data.content.replace(/_/g, '') + '.CT tu 0111');
  assert.equal(await confirmPulledQrCredit(f.db, id), qr.data.id);
  assert.equal(await confirmPulledQrCredit(f.db, id), null, 'chạy lại không xác nhận hai lần');
  const status = await f.call('/pos/qr/' + qr.data.id + '/status', f.emp); assert.equal(status.data.paid, true);
  const sale = await f.call('/pos/checkout', f.emp, 'POST', { ...body, key: crypto.randomUUID(), confirmed: true, paymentRequestId: qr.data.id });
  assert.equal(sale.status, 201, JSON.stringify(sale.data));
  const [tx] = await f.db.select().from(sepayTransactions).where(eq(sepayTransactions.id, id));
  const [p] = await f.db.select().from(customerPayments).where(eq(customerPayments.orderId, sale.data.id));
  assert.deepEqual([tx!.orderId, tx!.paymentId, p!.amount], [sale.data.id, p!.id, qr.data.amount]);
});

test('không tự xác nhận khi ca tạo QR đã kết hoặc tiền chuyển sau khi QR hết hạn', async () => {
  const f = await setup(), shift = await f.open(), body = f.cart(shift.id, { method: 'transfer' });
  const qr = await f.call('/pos/qr', f.emp, 'POST', body); assert.equal(qr.status, 200);
  await f.db.update(posPaymentRequests).set({ expiresAt: new Date(Date.now() - 60000).toISOString() }).where(eq(posPaymentRequests.id, qr.data.id));
  const late = await pulled(f, qr.data.amount, 'Thanh toan don ' + qr.data.content);
  assert.equal(await confirmPulledQrCredit(f.db, late), null, 'chuyển sau hạn QR');
  const f2 = await setup(), s2 = await f2.open(), b2 = f2.cart(s2.id, { method: 'transfer' });
  const q2 = await f2.call('/pos/qr', f2.emp, 'POST', b2); assert.equal(q2.status, 200);
  await f2.db.update(posPaymentRequests).set({ createdAt: new Date(Date.now() - 10000).toISOString() }).where(eq(posPaymentRequests.id, q2.data.id));
  const credit = await pulled(f2, q2.data.amount, 'Thanh toan don ' + q2.data.content);
  const closed = await f2.call('/pos/shifts/' + s2.id + '/close', f2.emp, 'POST', { countedCash: 500000 }); assert.equal(closed.status, 200, JSON.stringify(closed.data));
  assert.ok((await f2.db.select().from(posShifts).where(eq(posShifts.id, s2.id)))[0]!.closedAt);
  assert.equal(await confirmPulledQrCredit(f2.db, credit), null, 'ca đã kết: để quản lý phục hồi');
  const [q] = await f2.db.select().from(posPaymentRequests).where(eq(posPaymentRequests.id, q2.data.id));
  assert.equal(q!.confirmedAt, null);
});

test('khoản khách chuyển theo QR cũ chưa thành đơn: hiện trong Chọn khoản thu SePay và lập đơn mới gắn đúng giao dịch; đã lập lại đơn cùng khách thì không hiện', async () => {
  const f = await setup(), shift = await f.open(), body = f.cart(shift.id, { method: 'transfer' });
  const qr = await f.call('/pos/qr', f.emp, 'POST', body); assert.equal(qr.status, 200);
  await f.db.update(posPaymentRequests).set({ createdAt: new Date(Date.now() - 3600_000).toISOString(), expiresAt: new Date(Date.now() - 3000_000).toISOString() }).where(eq(posPaymentRequests.id, qr.data.id));
  const credit = await pulled(f, qr.data.amount, 'Thanh toan don ' + qr.data.content.replace(/_/g, ''), Date.now() - 3500_000);
  const path = '/pos/sepay-deposit-candidates?' + new URLSearchParams({ shiftId: shift.id, registerId: f.registerId, amount: String(qr.data.amount), qrReview: '1' });
  const list = await f.call(path, f.mgr); assert.equal(list.status, 200, JSON.stringify(list.data));
  const entry = list.data.candidates.find((c: any) => c.id === credit);
  assert.ok(entry, JSON.stringify(list.data)); assert.equal(entry.sourceQrOrderNo, qr.data.orderNo); assert.equal(entry.qrOrderNo, undefined, 'không lẫn với luồng QR cần Manager');
  assert.ok(!(list.data.qrHints || []).some((h: any) => h.orderNo === qr.data.orderNo), 'không hiện trùng ở mục cần đối chiếu');
  const sale = await f.call('/pos/checkout', f.mgr, 'POST', { ...body, key: crypto.randomUUID(), confirmed: true, sepayDeposit: { id: credit, reason: 'Khách chuyển theo QR cũ bị kẹt', confirmed: true } });
  assert.equal(sale.status, 201, JSON.stringify(sale.data));
  const [tx] = await f.db.select().from(sepayTransactions).where(eq(sepayTransactions.id, credit));
  assert.equal(tx!.orderId, sale.data.id);
  assert.equal((await f.call(path, f.mgr)).data.candidates.length, 0, 'đã dùng thì không hiện lại');
});

test('khoản QR cũ mà nhân viên đã lập lại đơn cùng khách, cùng tổng tiền: không cho lập thêm đơn', async () => {
  const f = await setup(), shift = await f.open(), body = f.cart(shift.id, { method: 'transfer' });
  const qr = await f.call('/pos/qr', f.emp, 'POST', body); assert.equal(qr.status, 200);
  await f.db.update(posPaymentRequests).set({ createdAt: new Date(Date.now() - 3600_000).toISOString(), expiresAt: new Date(Date.now() - 3000_000).toISOString() }).where(eq(posPaymentRequests.id, qr.data.id));
  const credit = await pulled(f, qr.data.amount, 'Thanh toan don ' + qr.data.content, Date.now() - 3500_000);
  const again = await f.call('/pos/checkout', f.emp, 'POST', f.cart(shift.id)); assert.equal(again.status, 201, JSON.stringify(again.data));
  const path = '/pos/sepay-deposit-candidates?' + new URLSearchParams({ shiftId: shift.id, registerId: f.registerId, amount: String(qr.data.amount) });
  assert.ok(!(await f.call(path, f.mgr)).data.candidates.some((c: any) => c.id === credit));
  const sale = await f.call('/pos/checkout', f.mgr, 'POST', { ...body, key: crypto.randomUUID(), confirmed: true, sepayDeposit: { id: credit, reason: 'Thử lập thêm đơn trùng', confirmed: true } });
  assert.equal(sale.status, 409);
});

test('nháp mất mã QR đã nhận tiền: bấm tạo QR lại trả về chính QR đã nhận (cọc COD và tại quầy), quầy hoàn tất không thu lại', async () => {
  const f = await setup(), shift = await f.open();
  const delivery = { deliveryMethod: 'anh_chinh', address: 'Địa chỉ thử', receiverName: 'Khách', receiverPhone: '0900000000' };
  const cod = f.cart(shift.id, { fulfillmentMode: 'cod', method: 'transfer', depositAmount: 194400, delivery });
  const first = await f.call('/pos/qr', f.emp, 'POST', { ...cod, key: crypto.randomUUID() }); assert.equal(first.status, 200, JSON.stringify(first.data));
  await f.sepayPay(first.data);
  const again = await f.call('/pos/qr', f.emp, 'POST', { ...cod, key: crypto.randomUUID() });
  assert.equal(again.status, 200, JSON.stringify(again.data)); assert.equal(again.data.id, first.data.id, 'trả lại QR đã nhận');
  assert.equal((await f.call('/pos/qr/' + again.data.id + '/status', f.emp)).data.paid, true);
  const other = await f.call('/pos/qr', f.emp, 'POST', { ...cod, depositAmount: 100000, key: crypto.randomUUID() });
  assert.equal(other.status, 409, 'khác số cọc: không tạo mã mới');
  const sale = await f.call('/pos/checkout', f.emp, 'POST', { ...cod, key: crypto.randomUUID(), confirmed: true, paymentRequestId: again.data.id });
  assert.equal(sale.status, 201, JSON.stringify(sale.data));
  assert.equal((await f.db.select().from(customerPayments).where(eq(customerPayments.orderId, sale.data.id))).length, 1);

  const s2 = (await setup()), sh2 = await s2.open(), counter = s2.cart(sh2.id, { method: 'transfer' });
  const q1 = await s2.call('/pos/qr', s2.emp, 'POST', { ...counter, key: crypto.randomUUID() }); assert.equal(q1.status, 200);
  await s2.sepayPay(q1.data);
  const q2 = await s2.call('/pos/qr', s2.emp, 'POST', { ...counter, key: crypto.randomUUID() });
  assert.equal(q2.data.id, q1.data.id, 'tại quầy cũng trả lại QR đã nhận');
});

test('ngân hàng nối số tài khoản bằng dấu chấm ngay sau mã QR (…POSLOCK00226122026.159063909): vẫn nhận đúng mã, tự xác nhận QR', async () => {
  const f = await setup(), shift = await f.open(), body = f.cart(shift.id, { method: 'transfer' });
  const qr = await f.call('/pos/qr', f.emp, 'POST', body); assert.equal(qr.status, 200, JSON.stringify(qr.data));
  await f.db.update(posPaymentRequests).set({ createdAt: new Date(Date.now() - 10000).toISOString() }).where(eq(posPaymentRequests.id, qr.data.id));
  const code = qr.data.content.replace(/^.*?(POS\S+)$/, '$1').replace(/_/g, '');
  const id = await pulled(f, qr.data.amount, `MBVCB.17715329819.702644.Thanh toan don ${code}.123456 tai VCB-GD-DApi702644-261226-09:49:33`);
  assert.equal(await confirmPulledQrCredit(f.db, id), qr.data.id, JSON.stringify(code));
  const status = await f.call('/pos/qr/' + qr.data.id + '/status', f.emp); assert.equal(status.data.paid, true);
});
