import {approveFixtureOrder} from '../helpers/approval-cost-fixture.ts';
import {confirmWarehouseSupply} from '../helpers/confirmed-warehouse-supply.ts';
import { eq } from 'drizzle-orm';
import { salesContracts, salesOrders, deliveries, packingSlips } from '../../src/modules/sales/schema.ts';
import { vietnamDate } from '../../src/modules/sales/domain/sales.ts';
import { documentDate } from '../../src/core/document-number.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb } from '../helpers/postgres.ts';
import { seedStaff, PASSWORD } from '../helpers/staff-fixture.ts';
import { hashPassword } from '../../src/core/auth/password.ts';
import { createAppRouter } from '../../src/app/router.ts';
import { customers } from '../../src/modules/customers/schema.ts';
import { syncSapoDocs } from '../../src/modules/integrations/api/sapo-pull.ts';
import { contractNumber, legalCode, nextDocNo, orderLinesFromQuote, receivable, contractSchedules } from '../../src/modules/sales/domain/sales.ts';

const origin = 'https://trial.test';
async function setup() {
  const { db, d1 } = await createTestDb(); await seedStaff(d1);
  // Kế toán (chức vụ "accounting" = nhóm Kế toán).
  await d1.sqlite.prepare("INSERT INTO staff_members (id,email,name,phone,role,position_id,active,created_at) VALUES ('kt','kt@x.vn','Kế toán','0900','employee','accounting',1,'2026-01-01T00:00:00.000Z')").run();
  await d1.sqlite.prepare('INSERT INTO staff_credentials (member_id,password_hash,activation_hash,activation_expires,version) VALUES (?,?,NULL,NULL,0)').run('kt', await hashPassword(PASSWORD, 1000));
  const router = createAppRouter();
  const call = async (path: string, cookie = '', method = 'GET', body?: object) => {
    const res = await router.handle(new Request(origin + '/api/staff' + path, { method, headers: { origin, 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined }), { db, passwordIterations: 1000, sapoOrderPush: 'off' as const });
    return { status: res.status, data: await res.json() as any, cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' };
  };
  const login = async (email: string) => (await call('/login', '', 'POST', { email, password: PASSWORD })).cookie;
  return { db, call, emp: await login('emp@x.vn'), mgr: await login('mgr@x.vn'), ncc: await login('ncc@x.vn'), kt: await login('kt@x.vn') };
}

test('quy tắc: số chứng từ, pháp nhân, số HĐKT kiểu web cũ, dòng đơn từ báo giá, công nợ', () => {
  assert.equal(nextDocNo('DH', '2026-10-06', []), 'DH_001_06102026');
  assert.equal(nextDocNo('DH', '2026-10-06', ['DH_20261006_001', 'DH_20261006_007', 'DH_20261005_009']), 'DH_008_06102026');
  assert.equal(legalCode('Công ty Bách Ngân'), 'BN'); assert.equal(legalCode('vg'), 'VG'); assert.equal(legalCode('khác'), null);
  assert.equal(contractNumber('BN', 'kh-01', 3, new Date('2026-10-06T03:00:00Z')), '10-03/06102026/HĐKT/BN-KH01');
  // B2B: giá sau CK + phí in; HRC bỏ phí in; dòng trống/số lượng 0 bị bỏ.
  const lines = orderLinesFromQuote({ type: 'B2B', vat: 8, rows: [
    { name: 'Ly', sku: 'L1', unit: 'cái', qty: 10, price: 100000, discount: 10, discountType: 'percent', printFee: 5000, taxRate: 10 },
    { name: '', qty: 3, price: 1 }, { name: 'Hộp', qty: 0, price: 9 },
  ] } as any);
  assert.deepEqual(lines, [{ lineNo: 1, sku: 'L1', name: 'Ly', unit: 'cái', qty: 10, unitPrice: 95000, taxRate: 10, amount: 950000, listUnitPrice: 100000, discountType: 'percent', discountValue: 10, discountAmount: 100000 }]);
  // Phiếu thu trừ vào kỳ đến hạn sớm nhất; phần chưa thu của kỳ đã qua hạn là quá hạn.
  const r = receivable([{ amount: 300, dueDate: '2026-10-01' }, { amount: 700, dueDate: null }], [{ amount: 100 }], '2026-10-06');
  assert.deepEqual(r, { due: 1000, paid: 100, balance: 900, overdue: 200, nextDueDate: null, status: 'overdue', deposit: 0, depositPaid: 0, payState: 'overdue' });
  assert.deepEqual(contractSchedules(1000, 30, '2026-10-06').map(s => [s.kind, s.amount, s.dueDate]), [['deposit', 300, '2026-10-09'], ['balance', 700, null]]);
});

test('luồng bán hàng: báo giá → đơn đặt hàng → HĐKT → lịch giao → công nợ, đúng quyền', async t => {
  // Fixed delivery/payment fixtures end on 27/10. Keep Date stable; real async timers still run.
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-10-27T16:59:59.000Z') });
  const { db, call, emp, mgr, ncc } = await setup();
  await db.insert(customers).values({ id: '1001', name: 'Công ty Hoàng Long', contact: 'Chị Lan', phone: '0901', email: '', address: '1 Lê Lợi', search: '', taxCode: '0101234567', customerCode: 'HL01', sourceVersion: 0, syncedAt: '' });
  const doc = { type: 'B2B', quoteNo: 'B2B_BG20261006_001', customer: 'Công ty Hoàng Long', customerId: '1001', contact: 'Chị Lan', phone: '0901', customerAddress: '1 Lê Lợi', vat: 8,
    rows: [{ name: 'Bình giữ nhiệt', sku: 'LHC', unit: 'cái', qty: 100, price: 200000, discount: 10, printFee: 0, taxRate: 8 }, { name: 'Hộp quà', sku: 'HQ', unit: 'hộp', qty: 50, price: 100000, taxRate: 8 }] };
  const quote = await call('/quotes', emp, 'POST', doc); assert.equal(quote.status, 201);

  // Đơn đặt hàng từ báo giá: phải được Manager duyệt trước.
  assert.equal((await call('/orders', ncc, 'POST', { quoteId: quote.data.id })).status, 403);
  assert.equal((await call('/orders', emp, 'POST', { quoteId: quote.data.id })).data.code, 'QUOTE_NOT_APPROVED');
  assert.equal((await call('/quotes/' + quote.data.id + '/approve', mgr, 'POST', { revision: 1 })).status, 200);
  // HĐKT lập THẲNG từ báo giá (luồng độc lập với Đơn hàng): cấp số kiểu web cũ, kỳ phải thu = cọc 30% + phần còn lại.
  assert.equal((await call('/contracts', emp, 'POST', { quoteId: quote.data.id, legalEntity: 'xyz' })).status, 400);
  const k = await call('/contracts', emp, 'POST', { quoteId: quote.data.id, legalEntity: 'BN', deliveryAddress: '1 Lê Lợi', depositRate: 30, paymentDays: 15, signedDate: '2026-10-06' });
  assert.equal(k.status, 201, JSON.stringify(k.data)); assert.match(k.data.contractNo, /^\d{2}-01\/\d{8}\/HĐKT\/BN-HL01$/);
  const o = { data: { id: k.data.orderId as string } };
  assert.equal((await call('/contracts', emp, 'POST', { quoteId: quote.data.id, legalEntity: 'BN' })).data.code, 'ORDER_EXISTS');
  const dup = await call('/orders', emp, 'POST', { quoteId: quote.data.id });
  assert.equal(dup.data.code, 'ORDER_EXISTS'); assert.match(dup.data.error ?? dup.data.message ?? JSON.stringify(dup.data), /đã có HĐKT/, 'báo giá đã lập HĐKT thì không sinh đơn hàng');
  await approveFixtureOrder({db,call},`/orders/${o.data.id}/status`,mgr,'PUT',{ status: 'confirmed', verified: true, costWarningsReviewed: true }); // Manager duyệt HĐKT (tạo ra luôn là nháp)
  const ready=(await call('/orders/'+o.data.id,mgr)).data.contract;
  assert.equal((await call(`/contracts/${k.data.id}`, mgr, 'PUT', { status: 'signed', revision:ready.revision,quoteRevision:ready.quoteRevision,signedDate: '2026-10-06' })).status, 200);
  let d = (await call('/orders/' + o.data.id, emp)).data;
  // Bản in đơn đặt hàng: người phụ trách / người soạn kèm theo đơn.
  assert.ok(d.order.ownerName && d.order.createdByName !== undefined && d.order.createdByCustomer === false && typeof d.order.customerCode === 'string');
  assert.match(d.order.orderNo, /^DH_001_\d{8}$/);
  assert.equal(d.order.customerId, '1001'); assert.equal(d.order.quoteNo, 'B2B_BG20261006_001');
  assert.equal(d.order.subtotal, 23_000_000); assert.equal(d.order.tax, 1_840_000); assert.equal(d.order.total, 24_840_000);
  assert.equal(d.lines.length, 2); assert.equal(d.lines[0].unitPrice, 180000);
  assert.deepEqual([d.lines[0].listUnitPrice,d.lines[0].discountType,d.lines[0].discountValue,d.lines[0].discountAmount],[200000,'percent',10,2000000]);
  // HĐKT có kỳ cọc 30% đến hạn ngày ký (06/10, đã qua) → quá hạn cọc.
  assert.deepEqual(d.receivable, { due: 24_840_000, paid: 0, balance: 24_840_000, overdue: 7_452_000, nextDueDate: null, status: 'overdue', deposit: 7_452_000, depositPaid: 0, payState: 'overdue' });
  // Người khác (không phụ trách) không thấy; Manager thấy.
  const other = (await call('/login', '', 'POST', { email: 'new@x.vn', password: PASSWORD })).cookie; // chưa kích hoạt → không đăng nhập được
  assert.equal(other, '');
  assert.equal((await call('/orders/' + o.data.id, mgr)).status, 200);

  d = (await call('/orders/' + o.data.id, emp)).data;
  assert.equal(d.contract.status, 'signed');
  assert.deepEqual(d.schedules.map((s: any) => [s.kind, s.amount, s.dueDate]).sort(), [['balance', 17_388_000, null], ['deposit', 7_452_000, '2026-10-09']]); // cọc: ngày ký 06/10 + 3 ngày
  assert.equal((await call('/contracts', emp)).data.contracts[0].orderNo, d.order.orderNo);

  // Lịch giao: giao một phần, không vượt phần còn lại.
  const [ly, hop] = d.lines;
  assert.equal((await call('/deliveries', emp, 'POST', { orderId: o.data.id, plannedDate: '2026-10-10', lines: [{ orderLineId: ly.id, qty: 101 }] })).status, 400);
  const g1 = await call('/deliveries', emp, 'POST', { orderId: o.data.id, plannedDate: '2026-10-10', timeSlot: 'Sáng', lines: [{ orderLineId: ly.id, qty: 60 }] });
  assert.equal(g1.status, 201, JSON.stringify(g1.data));
  assert.equal((await call('/deliveries', emp, 'POST', { orderId: o.data.id, plannedDate: '2026-10-11', lines: [{ orderLineId: ly.id, qty: 41 }] })).status, 400, 'chuyến đang chờ cũng tính');
  const cal = (await call('/deliveries?from=2026-10-01&to=2026-10-31', emp)).data.deliveries;
  assert.equal(cal.length, 1); assert.match(cal[0].deliveryNo, /^GH_001_10102026$/); assert.equal(cal[0].receiverName, 'Chị Lan'); assert.equal(cal[0].address, '1 Lê Lợi');
  await confirmWarehouseSupply(db,call,mgr,o.data.id);
  assert.equal((await call('/deliveries/' + g1.data.id + '/status', emp, 'PUT', { status: 'delivered', carrier: 'Xe công ty', shippingFee: 50000, deliveredOn: '2026-10-10' })).status, 200);
  assert.equal((await call('/deliveries/' + g1.data.id + '/status', emp, 'PUT', { status: 'cancelled' })).status, 409);
  d = (await call('/orders/' + o.data.id, emp)).data;
  assert.equal(d.order.status, 'delivering'); assert.equal(d.lines[0].deliveredQty, 60);
  // Không chỉ định dòng = giao hết phần còn lại; giao xong thì kỳ còn lại có hạn = ngày giao + 15 ngày.
  const g2 = await call('/deliveries', emp, 'POST', { orderId: o.data.id, plannedDate: '2026-10-12' }); assert.equal(g2.status, 201);
  assert.deepEqual((await call('/orders/' + o.data.id, emp)).data.deliveries[1].lines.map((l: any) => l.qty).sort(), [40, 50]);
  // Lịch giao mới nhất trước; lọc trạng thái kết hợp khoảng ngày.
  const calendar = async (status = '', from = '2026-10-01') =>
    (await call('/deliveries?from=' + from + '&to=2026-10-31&status=' + status, emp)).data.deliveries;
  assert.deepEqual((await calendar()).map((x: any) => x.id), [g2.data.id, g1.data.id]);
  assert.deepEqual((await calendar('planned')).map((x: any) => x.id), [g2.data.id]);
  assert.deepEqual((await calendar('delivered')).map((x: any) => x.id), [g1.data.id]);
  assert.deepEqual(await calendar('delivered', '2026-10-11'), []);
  assert.equal((await call('/deliveries/' + g2.data.id + '/status', emp, 'PUT', { status: 'in_transit' })).status, 200);
  assert.deepEqual((await calendar('in_transit')).map((x: any) => x.id), [g2.data.id]);
  assert.deepEqual(await calendar('planned'), []);
  await call('/deliveries/' + g2.data.id + '/status', emp, 'PUT', { status: 'delivered', carrier: 'Xe công ty', shippingFee: 50000, deliveredOn: '2026-10-12' });
  d = (await call('/orders/' + o.data.id, emp)).data;
  assert.equal(d.order.status, 'delivered');
  assert.equal(d.schedules.find((s: any) => s.kind === 'balance').dueDate, '2026-10-27');
  assert.equal(hop.qty, 50);

  // Công nợ: thu cọc, không thu vượt, đơn đã thu thì không huỷ được.
  assert.equal((await call('/payments', mgr, 'POST', { orderId: o.data.id, amount: 0, method: 'other', note: 'Bù trừ công nợ theo biên bản' })).status, 400);
  // Chuyển khoản không ghi tay (kể cả không gửi hình thức – mặc định CK): chỉ vào sổ qua đối soát SePay.
  for (const body of [{ orderId: o.data.id, amount: 1000, method: 'transfer' }, { orderId: o.data.id, amount: 1000 }]) {
    const blocked = await call('/payments', emp, 'POST', body);
    assert.deepEqual([blocked.status, blocked.data.code], [409, 'TRANSFER_SEPAY_ONLY']);
  }
  const payKey = 'pay-key-0000000001', pay = { key: payKey, orderId: o.data.id, amount: 7_452_000, paidAt: '2026-10-06', method: 'other', note: 'Bù trừ công nợ theo biên bản', reference: 'UNC 123' };
  const paid1 = await call('/payments', mgr, 'POST', pay);
  assert.equal(paid1.status, 201);
  // Mất mạng bấm lại cùng hộp thoại (cùng mã): trả lại phiếu cũ, không ghi thu hai lần.
  assert.equal((await call('/payments', mgr, 'POST', pay)).data.id, paid1.data.id);
  assert.equal((await call('/payments', mgr, 'POST', { orderId: o.data.id, amount: 99_000_000, method: 'other', note: 'Bù trừ công nợ theo biên bản' })).status, 400);
  const debts = (await call('/receivables', emp)).data;
  assert.equal(debts.receivables.length, 1);
  assert.equal(debts.receivables[0].paid, 7_452_000); assert.equal(debts.receivables[0].balance, 17_388_000);
  assert.equal(debts.totals.balance, 17_388_000);
  // Danh sách đơn / HĐKT hiện trạng thái thanh toán + đặt cọc.
  const listed = (await call('/orders', emp)).data.orders.find((x: any) => x.id === o.data.id);
  assert.deepEqual([listed.debtCounts, listed.receivable.payState, listed.receivable.deposit, listed.receivable.depositPaid], [true, 'deposit_paid', 7_452_000, 7_452_000]);
  const kList = (await call('/contracts', emp)).data.contracts.find((x: any) => x.orderId === o.data.id);
  assert.deepEqual([kList.debtCounts, kList.receivable.payState, kList.receivable.balance], [true, 'deposit_paid', 17_388_000]);
  assert.equal((await call('/orders/' + o.data.id + '/status', emp, 'PUT', { status: 'cancelled' })).status, 403);
  assert.equal((await call('/orders/' + o.data.id + '/status', mgr, 'PUT', { status: 'cancelled' })).status, 409, 'Manager cũng không huỷ được đơn đã giao / thu tiền');
  assert.equal((await call('/orders?q=hoang long', emp)).data.orders[0].contract.contractNo, k.data.contractNo);
  assert.equal((await call('/orders', ncc)).status, 403);

  // At midnight in Vietnam, the unpaid balance becomes overdue on both lists.
  t.mock.timers.setTime(Date.parse('2026-10-27T17:00:00.000Z'));
  for (const [path, key, match] of [
    ['/orders', 'orders', (x: any) => x.id === o.data.id],
    ['/contracts', 'contracts', (x: any) => x.orderId === o.data.id],
  ] as const) {
    const result = await call(path, emp); assert.equal(result.status, 200);
    const row = result.data[key].find(match);
    assert.deepEqual([row.receivable.payState, row.receivable.overdue, row.receivable.depositPaid], ['overdue', 17_388_000, 7_452_000]);
  }
});

test('huỷ đơn chưa giao/chưa thu được; huỷ rồi tạo lại đơn từ cùng báo giá', async () => {
  const { db, call, emp, mgr } = await setup();
  const quote = await call('/quotes', emp, 'POST', { type: 'HRC', quoteNo: 'HRC_1', customer: 'Khách lẻ A', vat: 8, rows: [{ name: 'Nồi', qty: 2, price: 500000, printFee: 99 }] });
  await call('/quotes/' + quote.data.id + '/approve', mgr, 'POST', { revision: 1 });
  const o = await call('/orders', emp, 'POST', { quoteId: quote.data.id });
  await approveFixtureOrder({db,call},`/orders/${o.data.id}/status`,mgr,'PUT',{ status: 'confirmed', verified: true, costWarningsReviewed: true }); // Manager duyệt đơn (đơn tạo ra luôn là nháp)
  assert.equal((await call('/orders/' + o.data.id, emp)).data.lines[0].unitPrice, 500000, 'HRC không cộng phí in');
  assert.equal((await call('/contracts', emp, 'POST', { orderId: o.data.id, legalEntity: 'BN' })).status, 400, 'khách chưa có MST/mã KH');
  assert.equal((await call('/orders/' + o.data.id + '/status', emp, 'PUT', { status: 'cancelled' })).status, 403);
  assert.equal((await call('/orders/' + o.data.id + '/status', mgr, 'PUT', { status: 'cancelled' })).status, 200);
  assert.equal((await call('/receivables', emp)).data.receivables.length, 0);
  assert.equal((await call('/orders', emp, 'POST', { quoteId: quote.data.id })).status, 201);
});

test('lịch sử sản phẩm: bán, xuất kho giao hàng, chứng từ kho Sapo; lịch sử nhanh 20 dòng, xem thêm đủ phát sinh cũ; huỷ đơn thì bỏ', async () => {
  const { db, call, emp, mgr } = await setup();
  await db.insert(customers).values({ id: '1001', name: 'Công ty Hoàng Long', contact: '', phone: '', email: '', address: '1 Lê Lợi', search: '', taxCode: '', customerCode: '', sourceVersion: 0, syncedAt: '' });
  const order = async (i: number) => {
    const q = await call('/quotes', emp, 'POST', { type: 'B2B', quoteNo: `B2B_H${i}`, customer: 'Công ty Hoàng Long', customerId: '1001', vat: 8,
      rows: [{ name: 'Bộ trà', sku: 'ML-TRA', unit: 'bộ', qty: i, price: 100000 + i * 1000, taxRate: 8 }, { name: 'Không mã', qty: 1, price: 5 }] });
    await call('/quotes/' + q.data.id + '/approve', mgr, 'POST', { revision: 1 });
    const id = (await call('/orders', emp, 'POST', { quoteId: q.data.id })).data.id as string;
    await approveFixtureOrder({db,call},`/orders/${id}/status`,mgr,'PUT',{ status: 'confirmed', verified: true, costWarningsReviewed: true }); // Manager duyệt đơn (đơn tạo ra luôn là nháp)
    return id;
  };
  const first = await order(1);
  // Xuất kho giao hàng.
  const g = await call('/deliveries', emp, 'POST', { orderId: first, plannedDate: '2026-10-07' });
  await confirmWarehouseSupply(db,call,mgr,first);
  await call('/deliveries/' + g.data.id + '/status', emp, 'PUT', { status: 'delivered', carrier: 'Xe công ty', shippingFee: 50000, deliveredOn: '2026-10-07' });
  // Chứng từ kho Sapo: nhập hàng, cân bằng kho (chênh lệch có dấu), điều chuyển.
  await syncSapoDocs(db, 'purchase_order', [{ id: 9, code: 'PON0009', status: 'completed', supplier: { name: 'Minh Long I' }, created_on: '2026-10-01T02:00:00Z', line_items: [{ sku: 'ML-TRA', quantity: 50, price: 80000 }] }], new Map());
  await syncSapoDocs(db, 'stock_adjustment', [{ id: 3, code: 'KH0003', created_on: '2026-10-02T02:00:00Z', location_id: 1, line_items: [{ sku: 'ML-TRA', actual_quantity: 48, adjustment_quantity: -2 }] }], new Map([['1', 'Kho Cần Thơ']]));
  await syncSapoDocs(db, 'stock_transfer', [{ id: 4, code: 'TRN0004', created_on: '2026-10-03T02:00:00Z', source_location_id: 1, destination_location_id: 2, line_items: [{ sku: 'ML-TRA', quantity: 5 }] }], new Map([['1', 'Kho Cần Thơ'], ['2', 'Kho Vigifts']]));
  let h = (await call('/products/ML-TRA/history', emp)).data;
  const kinds = h.history.map((x: any) => x.kind);
  assert.deepEqual([...kinds].sort(), ['adjustment', 'delivery', 'purchase', 'sale', 'transfer']);
  const by = (k: string) => h.history.find((x: any) => x.kind === k);
  // Giá nhập (giá vốn) và tên nhà cung cấp: nhân viên KHÔNG thấy, chỉ Manager thấy.
  // Nhân viên ngoài trần đọc đơn mua (#801): ẩn cả số chứng từ nhập; vẫn thấy số lượng.
  assert.deepEqual([by('purchase').qty, by('purchase').partner, by('purchase').refCode, by('purchase').unitPrice], [50, '', '', null]);
  const mh = (await call('/products/ML-TRA/history', mgr)).data.history.find((x: any) => x.kind === 'purchase');
  assert.deepEqual([mh.partner, mh.refCode, mh.unitPrice], ['Minh Long I', 'PON0009', 80000]);
  assert.deepEqual([by('adjustment').qty, by('adjustment').location], [-2, 'Kho Cần Thơ']);
  assert.equal(by('transfer').location, 'Kho Cần Thơ → Kho Vigifts');
  assert.deepEqual([by('delivery').qty, by('delivery').partner, by('delivery').link], [1, 'Công ty Hoàng Long', '#/orders/' + first]);
  assert.deepEqual([by('sale').unitPrice, h.sales.last], [101000, 101000]);
  // Đồng bộ lại cùng phiếu Sapo (đổi trạng thái) → cập nhật, không nhân đôi.
  await syncSapoDocs(db, 'purchase_order', [{ id: 9, code: 'PON0009', status: 'cancelled', created_on: '2026-10-01T02:00:00Z', line_items: [{ sku: 'ML-TRA', quantity: 50 }] }], new Map());
  h = (await call('/products/ML-TRA/history', emp)).data;
  assert.deepEqual([h.history.filter((x: any) => x.kind === 'purchase').length, by('purchase') && h.history.find((x: any) => x.kind === 'purchase').status], [1, 'cancelled']);
  // Trả đủ đơn đã giao trước khi tạo thêm đơn cho cùng khách (không còn nợ quá hạn).
  const firstTotal = (await call(`/orders/${first}`, mgr)).data.order.total;
  assert.equal((await call('/payments', mgr, 'POST', {orderId:first,amount:firstTotal,method:'other', note: 'Bù trừ công nợ theo biên bản'})).status,201);
  // Nhiều đơn: lịch sử nhanh 20 dòng mới nhất, KHÔNG xoá phát sinh cũ – "Xem thêm" (before=) ra đủ; đơn huỷ bị bỏ khỏi lịch sử.
  const ids: string[] = [];
  for (let i = 2; i <= 20; i++) ids.push(await order(i));
  h = (await call('/products/ML-TRA/history', emp)).data;
  assert.equal(h.history.length, 20);
  assert.equal(h.history[0].unitPrice, 120000, 'mới nhất đứng đầu');
  assert.equal(h.history.some((x: any) => x.kind === 'purchase'), false, 'trang đầu chỉ 20 dòng mới nhất');
  assert.ok(h.nextCursor, 'còn phát sinh cũ hơn');
  const older = (await call('/products/ML-TRA/history?before=' + encodeURIComponent(h.nextCursor), emp)).data;
  assert.equal(older.history.some((x: any) => x.kind === 'purchase'), true, 'phát sinh cũ vẫn còn, xem được');
  assert.equal(older.sales, null, 'thống kê giá chỉ ở trang đầu');
  let all = [...h.history], cursor = h.nextCursor;
  while (cursor) { const page = (await call('/products/ML-TRA/history?before=' + encodeURIComponent(cursor), emp)).data; all.push(...page.history); cursor = page.nextCursor; }
  assert.equal(new Set(all.map((x: any) => x.kind + x.refCode + x.occurredAt)).size, all.length, 'không trùng dòng giữa các trang');
  assert.ok(all.length > 20);
  assert.equal((await call('/products/ML-TRA/history?before=khong-hop-le', emp)).status, 400);
  assert.equal((await call('/products/' + encodeURIComponent('Không mã') + '/history', emp)).data.history.length, 0);
  assert.equal((await call('/orders/' + ids.at(-1) + '/status', mgr, 'PUT', { status: 'cancelled' })).status, 200);
  h = (await call('/products/ML-TRA/history', emp)).data;
  assert.deepEqual([h.history.length, h.history[0].unitPrice], [20, 119000]);
  all = [...h.history]; cursor = h.nextCursor;
  while (cursor) { const page = (await call('/products/ML-TRA/history?before=' + encodeURIComponent(cursor), emp)).data; all.push(...page.history); cursor = page.nextCursor; }
  assert.equal(all.filter((x: any) => x.unitPrice === 120000).length, 0, 'đơn huỷ bỏ khỏi toàn bộ lịch sử');
});

test('xuất hoá đơn: giao xong tự yêu cầu / nhân viên bấm yêu cầu → việc cho nhóm Kế toán; kế toán nhập số hoá đơn thì việc xong', async () => {
  const { db, call, emp, mgr, kt } = await setup();
  const order = async (no: string) => {
    const q = await call('/quotes', emp, 'POST', { type: 'HRC', quoteNo: no, customer: 'Khách ' + no, vat: 8, rows: [{ name: 'Nồi', sku: 'N1', qty: 2, price: 500000 }] });
    await call('/quotes/' + q.data.id + '/approve', mgr, 'POST', { revision: 1 });
    const id = (await call('/orders', emp, 'POST', { quoteId: q.data.id })).data.id as string;
    await approveFixtureOrder({db,call},`/orders/${id}/status`,mgr,'PUT',{ status: 'confirmed', verified: true, costWarningsReviewed: true }); // Manager duyệt đơn (đơn tạo ra luôn là nháp)
    return id;
  };
  const a = await order('HRC_A'), b = await order('HRC_B');
  // Đơn A: giao xong → tự yêu cầu xuất hoá đơn.
  const g = await call('/deliveries', emp, 'POST', { orderId: a, plannedDate: '2026-10-07' });
  await confirmWarehouseSupply(db,call,mgr,a);
  await call('/deliveries/' + g.data.id + '/status', emp, 'PUT', { status: 'delivered', carrier: 'Xe công ty', shippingFee: 50000, deliveredOn: '2026-10-07' });
  let A = (await call('/orders/' + a, emp)).data.order;
  assert.deepEqual([A.invoiceStatus, A.invoiceRequestedBy], ['requested', null]);
  assert.equal(A.canIssueInvoice, true, 'nhân viên tự nhập số hoá đơn trên đơn của mình');
  // Đơn B: nhân viên phụ trách bấm yêu cầu (chưa giao).
  assert.equal((await call('/orders/' + b + '/invoice-request', emp, 'POST', { email: 'sai-email', note: 'x' })).status, 400);
  assert.equal((await call('/orders/' + b + '/invoice-request', emp, 'POST', { email: 'kt@khach.vn', mode: 'hack' })).status, 400);
  assert.equal((await call('/orders/' + b + '/invoice-request', emp, 'POST', { note: 'Khách cần hoá đơn trước khi giao', email: 'kt@khach.vn; sep@khach.vn', mode: 'draft' })).status, 200);
  let B = (await call('/orders/' + b, emp)).data.order;
  assert.deepEqual([B.invoiceStatus, B.invoiceRequestNote, B.invoiceRequestedByName, B.invoiceEmail, B.invoiceMode], ['requested', 'Khách cần hoá đơn trước khi giao', 'Tên emp', 'kt@khach.vn, sep@khach.vn', 'draft']);
  // Đã yêu cầu rồi: gửi lại = sửa email / cách xuất / ghi chú.
  assert.equal((await call('/orders/' + b + '/invoice-request', emp, 'POST', { note: 'Phát hành luôn', email: 'kt@khach.vn', mode: 'issue' })).data.updated, true);
  B = (await call('/orders/' + b, emp)).data.order;
  assert.deepEqual([B.invoiceEmail, B.invoiceMode, B.invoiceRequestNote], ['kt@khach.vn', 'issue', 'Phát hành luôn']);
  // Việc "Xuất hoá đơn" cho nhóm Kế toán: kế toán thấy, nhân viên sale không.
  let team = (await call('/tasks?view=mine&refresh=1', kt)).data.tasks.filter((t: any) => t.source === 'invoice');
  assert.equal(team.length, 2); assert.ok(team.every((t: any) => t.assigneePosition === 'accounting' && /^#\/orders\//.test(t.link)));
  // Kế toán xem được mọi đơn (dù không phụ trách); nhân viên phụ trách, Kế toán và Manager đều nhập được số hoá đơn.
  assert.equal((await call('/orders/' + a, kt)).status, 200);
  assert.equal((await call('/orders/' + a + '/invoice', kt, 'PUT', { invoiceNo: '' })).status, 400);
  assert.equal((await call('/orders/' + a + '/invoice', kt, 'PUT', { invoiceNo: '0000123', invoiceDate: '2026-10-08' })).status, 200);
  A = (await call('/orders/' + a, emp)).data.order;
  assert.deepEqual([A.invoiceStatus, A.invoiceNo, A.invoiceDate, A.invoiceIssuedByName], ['issued', '0000123', '2026-10-08', 'Kế toán']);
  assert.equal((await call('/orders/' + a + '/invoice-request', emp, 'POST', {})).data.code, 'INVOICE_ISSUED');
  team = (await call('/tasks?view=mine&refresh=1', kt)).data.tasks.filter((t: any) => t.source === 'invoice' && t.status !== 'done');
  assert.deepEqual(team.map((t: any) => t.sourceId), [b], 'việc của đơn đã có số hoá đơn tự hoàn thành');
  assert.deepEqual((await call('/orders?invoice=requested', kt)).data.orders.map((o: any) => o.id), [b]);
  // Nhân viên phụ trách tự nhập số hoá đơn đơn B → việc kế toán tự hoàn thành.
  assert.equal((await call('/orders/' + b + '/invoice', emp, 'PUT', { invoiceNo: '0000456', invoiceDate: '2026-10-09' })).status, 200);
  B = (await call('/orders/' + b, emp)).data.order;
  assert.deepEqual([B.invoiceStatus, B.invoiceNo, B.invoiceIssuedByName], ['issued', '0000456', 'Tên emp']);
  team = (await call('/tasks?view=mine&refresh=1', kt)).data.tasks.filter((t: any) => t.source === 'invoice' && t.status !== 'done');
  assert.deepEqual(team, []);
});

test('đơn hàng và HĐKT là 2 luồng: trang Đơn hàng (flow=order) bỏ đơn đã có HĐKT; ＋ tạo nhanh chọn báo giá đã duyệt chưa có đơn', async () => {
  const { db, call, emp, mgr } = await setup();
  await db.insert(customers).values({ id: '1001', name: 'Công ty Hoàng Long', contact: '', phone: '', email: '', address: '', search: '', taxCode: '0101234567', customerCode: 'HL01', sourceVersion: 0, syncedAt: '' });
  const quote = async (no: string, approve = true) => {
    const q = await call('/quotes', emp, 'POST', { type: 'B2B', quoteNo: no, customer: 'Công ty Hoàng Long', customerId: '1001', vat: 8, rows: [{ name: 'Ly', qty: 1, price: 100 }] });
    if (approve) await call('/quotes/' + q.data.id + '/approve', mgr, 'POST', { revision: 1 });
    return q.data.id as string;
  };
  const q1 = await quote('B2B_1'), q2 = await quote('B2B_2'); await quote('B2B_3', false);
  assert.deepEqual((await call('/order-quote-candidates', emp)).data.quotes.map((q: any) => q.quoteNo).sort(), ['B2B_1', 'B2B_2'], 'chỉ báo giá đã duyệt');
  // Báo giá 1 → đơn hàng; báo giá 2 → HĐKT thẳng (không qua đơn hàng).
  const o1 = (await call('/orders', emp, 'POST', { quoteId: q1 })).data.id;
  const k2 = await call('/contracts', emp, 'POST', { quoteId: q2, legalEntity: 'BN' }); assert.equal(k2.status, 201, JSON.stringify(k2.data));
  const o2 = k2.data.orderId;
  await approveFixtureOrder({db,call},`/orders/${o1}/status`,mgr,'PUT',{ status: 'confirmed', verified: true, costWarningsReviewed: true }); // Manager duyệt đơn (đơn tạo ra luôn là nháp)
  await approveFixtureOrder({db,call},`/orders/${o2}/status`,mgr,'PUT',{ status: 'confirmed', verified: true, costWarningsReviewed: true });
  assert.deepEqual((await call('/order-quote-candidates?q=b2b', emp)).data.quotes, [], 'báo giá đã có đơn / HĐKT thì không hiện');
  assert.deepEqual((await call('/orders?flow=order', emp)).data.orders.map((o: any) => o.id), [o1]);
  assert.equal((await call('/orders', emp)).data.orders.length, 2);
  const k = (await call('/contracts', emp)).data.contracts;
  assert.deepEqual([k.length, k[0].orderId, k[0].invoiceStatus], [1, o2, 'none']);
});

test('đơn / HĐKT sinh từ báo giá luôn là nháp chờ Manager duyệt; còn nháp thì sửa báo giá tự cập nhật đơn + HĐKT; đã duyệt thì chỉ Manager sửa và đồng bộ báo giá', async () => {
  const { db, call, emp, mgr } = await setup();
  await db.insert(customers).values({ id: '2001', name: 'Công ty An Phú', contact: 'Anh Phú', phone: '0902', email: '', address: 'Cần Thơ', search: '', taxCode: '0309999999', customerCode: 'AP01', sourceVersion: 0, syncedAt: '' });
  const doc = (qty: number, price: number) => ({ type: 'HRC', quoteNo: 'HRC_BG20261008_001', customer: 'Công ty An Phú', customerId: '2001', vat: 8,
    rows: [{ name: 'Bộ trà 0.8 L', sku: '01803808903', unit: 'Bộ', qty, price, taxRate: 8 }] });
  const q = await call('/quotes', mgr, 'POST', doc(140, 2_130_000)); assert.equal(q.status, 201);
  // Manager lập HĐKT cũng là nháp.
  const k = await call('/contracts', mgr, 'POST', { quoteId: q.data.id, legalEntity: 'BN', depositRate: 30, paymentDays: 15, signedDate: '2026-10-08' });
  assert.equal(k.status, 201, JSON.stringify(k.data));
  const o = { data: { id: k.data.orderId as string } };
  let d = (await call(`/orders/${o.data.id}`, mgr)).data;
  assert.equal(d.order.status, 'draft'); assert.equal(d.order.total, 322_056_000);
  assert.equal(d.contract.status, 'draft', 'đơn chưa duyệt: HĐKT giữ nháp dù gửi ngày ký');
  assert.equal((await call(`/contracts/${k.data.id}`, mgr, 'PUT', { status: 'signed' })).data.code, 'ORDER_NOT_APPROVED');
  assert.equal((await call('/deliveries', mgr, 'POST', { orderId: o.data.id, plannedDate: '2026-10-10' })).data.code, 'ORDER_NOT_APPROVED');

  // Còn nháp: khách đổi số lượng / giá → sửa báo giá → đơn + HĐKT + lịch thu cập nhật theo.
  const rev = (await call(`/quotes/${q.data.id}`, mgr)).data.revision;
  assert.equal((await call(`/quotes/${q.data.id}`, mgr, 'PUT', { revision: rev, data: doc(144, 1_704_000) })).status, 200);
  d = (await call(`/orders/${o.data.id}`, mgr)).data;
  assert.deepEqual(d.lines.map((l: any) => [l.qty, l.unitPrice]), [[144, 1_704_000]]);
  assert.equal(d.order.total, 265_006_080);
  assert.equal(d.contract.value, 265_006_080); assert.equal(d.contract.depositAmount, Math.round(265_006_080 * 0.3));
  assert.equal(d.schedules.reduce((s: number, x: any) => s + x.amount, 0), 265_006_080, 'lịch thu theo tổng mới');

  // Chỉ Manager duyệt.
  assert.equal((await approveFixtureOrder({db,call},`/orders/${o.data.id}/status`,emp,'PUT',{ status: 'confirmed', verified: true, costWarningsReviewed: true })).status, 404, 'nhân viên không phụ trách không thấy đơn');
  assert.equal((await approveFixtureOrder({db,call},`/orders/${o.data.id}/status`,mgr,'PUT',{ status: 'confirmed', verified: true, costWarningsReviewed: true })).status, 200);
  // Đã duyệt: Manager vẫn sửa báo giá và đồng bộ HĐKT; nhân viên bị chặn.
  const rev2 = (await call(`/quotes/${q.data.id}`, mgr)).data.revision;
  const locked = await call(`/quotes/${q.data.id}`, mgr, 'PUT', { revision: rev2, data: doc(150, 1_704_000) });
  assert.equal(locked.status, 200, JSON.stringify(locked.data));
  const updated = (await call(`/orders/${o.data.id}`, mgr)).data;
  assert.equal(updated.lines[0].qty, 150);
  assert.equal(updated.order.status, 'confirmed');
  assert.equal(updated.contract.value, updated.order.total);
  assert.equal(updated.schedules.reduce((sum: number, x: any) => sum + x.amount, 0), updated.order.total);
  assert.equal((await call(`/contracts/${k.data.id}`, mgr, 'PUT', { status: 'signed', revision:updated.contract.revision,quoteRevision:updated.contract.quoteRevision,signedDate: '2026-10-09' })).status, 200);
  const signed = (await call(`/quotes/${q.data.id}`, mgr)).data;
  const denied = await call(`/quotes/${q.data.id}`, mgr, 'PUT', {revision:signed.revision, data:doc(151, 1_704_000)});
  assert.equal(denied.data.code, 'CONTRACT_DOCUMENT_LOCKED');
  assert.equal((await call(`/quotes/${q.data.id}`, mgr)).data.revision, signed.revision);
  assert.equal((await call(`/orders/${o.data.id}`, mgr)).data.lines[0].qty, 150);
});



test('đơn hàng và HĐKT giữ đơn giá thập phân từ báo giá, tổng VNĐ khớp báo giá', async () => {
  const { db, call, emp, mgr } = await setup();
  for (const kind of ['order', 'contract']) {
    const doc = { type: 'VIGIFTS', quoteNo: `VG_DECIMAL_${kind}`, customer: 'Khách thử', customerTaxCode: '0101234567', vat: 8,
      rows: Array.from({ length: 3 }, (_, i) => ({ name: `Bình ${i}`, sku: `DEC${i}`, qty: 110, price: 581481, discount: 56, taxRate: 8 })) };
    const quote = await call('/quotes', emp, 'POST', doc); assert.equal(quote.status, 201, JSON.stringify(quote.data));
    assert.equal((await call(`/quotes/${quote.data.id}/approve`, mgr, 'POST', { revision: 1 })).status, 200);
    const made = await call(kind === 'order' ? '/orders' : '/contracts', emp, 'POST', { quoteId: quote.data.id, legalEntity: 'VG', depositRate: 30, paymentDays: 5 });
    assert.equal(made.status, 201, JSON.stringify(made.data));
    const detail = (await call('/orders/' + (kind === 'order' ? made.data.id : made.data.orderId), emp)).data;
    for (const line of detail.lines) {
      assert.ok(Math.abs(line.unitPrice - 255851.64) < 1e-8);
      assert.ok(Math.abs(line.amount - 28143680.4) < 1e-6);
    }
    assert.equal(detail.order.total, 91185524);
    assert.equal(detail.order.subtotal + detail.order.tax, detail.order.total);
    assert.equal(detail.schedules.reduce((s: number, p: any) => s + p.amount, 0), detail.order.total);
    if (kind === 'contract') assert.equal(detail.contract.value, detail.order.total);
  }
});


test('document allocation queries both formats and keeps parallel DH/GH/DG creation unique', async () => {
  const {db,call,emp,mgr}=await setup(), date='2026-10-22', now='2026-10-22T00:00:00Z';
  await db.insert(salesOrders).values(['DH_20261022_007','DH_009_22102026'].map((orderNo,i)=>({id:'seed'+i,orderNo,quoteType:'HRC' as const,customerName:'Seed',ownerId:'emp',createdBy:'emp',orderDate:date,createdAt:now,updatedAt:now})));
  const ids:string[]=[];
  for(const n of [1,2]) {
    const q=await call('/quotes',emp,'POST',{type:'HRC',quoteNo:'MANUAL-'+n,customer:'Khách',vat:8,rows:[{name:'Ly',unit:'cái',qty:20,price:100000}]});
    assert.equal(q.status,201,JSON.stringify(q.data));
    assert.equal((await call('/quotes/'+q.data.id+'/approve',mgr,'POST',{revision:1})).status,200); ids.push(q.data.id);
  }
  assert.equal((await call('/orders/next-no?quoteId='+ids[0]+'&orderDate='+date,emp)).data.orderNo,'DH_010_22102026');
  const created=await Promise.all(ids.map(quoteId=>call('/orders',emp,'POST',{quoteId,orderDate:date})));
  for(const r of created)assert.equal(r.status,201,JSON.stringify(r.data));
  const views=[];
  for(const r of created){
    assert.equal((await approveFixtureOrder({db,call},'/orders/'+r.data.id+'/status',mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true})).status,200);
    views.push((await call('/orders/'+r.data.id,emp)).data);
  }
  assert.deepEqual(views.map(v=>v.order.orderNo).sort(),['DH_010_22102026','DH_011_22102026']);
  await db.insert(deliveries).values(['GH_20261022_007','GH_009_22102026'].map((deliveryNo,i)=>({id:'dseed'+i,deliveryNo,orderId:'seed0',plannedDate:date,createdBy:'emp',createdAt:now,updatedAt:now})));
  const ds=await Promise.all(views.map(v=>call('/deliveries',emp,'POST',{orderId:v.order.id,plannedDate:date,lines:[{orderLineId:v.lines[0].id,qty:5}]})));
  for(const r of ds)assert.equal(r.status,201,JSON.stringify(r.data));
  const calendar=(await call('/deliveries?from='+date+'&to='+date,emp)).data.deliveries;
  assert.deepEqual(calendar.filter((r:any)=>!r.id.startsWith('dseed')).map((r:any)=>r.deliveryNo).sort(),['GH_010_22102026','GH_011_22102026']);
  const today=vietnamDate().iso, stamp=documentDate(today);
  await db.insert(packingSlips).values(['DG_'+today.replaceAll('-','')+'_007','DG_009_'+stamp].map((slipNo,i)=>({id:'pseed'+i,slipNo,orderId:'seed0',createdBy:'emp',createdAt:now,updatedAt:now})));
  const ps=await Promise.all(views.map(v=>call('/orders/'+v.order.id+'/packing',emp,'POST',{allocations:[{orderLineId:v.lines[0].id,qty:5,source:'warehouse'}]})));
  for(const r of ps)assert.equal(r.status,201,JSON.stringify(r.data));
  assert.deepEqual(ps.map(r=>r.data.slips[0].slipNo).sort(),['DG_010_'+stamp,'DG_011_'+stamp]);
});

test('đổi khách trên báo giá cập nhật Bên A trên hồ sơ HĐKT nháp', async()=>{
 const {db,call,mgr}=await setup();
 for(const id of ['buyer-a','buyer-b','buyer-c'])await db.insert(customers).values({id,name:id,contact:'',phone:'',email:'',address:'',search:'',customerCode:id,sourceVersion:0,syncedAt:''});
 const data=(id:string)=>({type:'B2B',quoteNo:'B2B_BUYER_SWITCH',customer:id,customerId:id,customerCode:id,customerAddress:'Trụ sở '+id,customerTaxCode:id==='buyer-a'?'0101234567':'0201234567',contact:'Đại diện '+id,notes:'- Địa điểm giao hàng: '+(id==='buyer-b'?'Trụ sở buyer-b':'Kho '+id)+'\n- Phương thức thanh toán: Tiền mặt tại quầy',vat:8,rows:[{name:'Ly',qty:1,price:100}]});
 const q=await call('/quotes',mgr,'POST',data('buyer-a'));assert.equal(q.status,201);
 const k=await call('/contracts',mgr,'POST',{quoteId:q.data.id,legalEntity:'BN',details:{details:{representativeName:'Người cũ',representativeTitle:'Chức vụ cũ'}}});assert.equal(k.status,201,JSON.stringify(k.data));
 const rev=(await call('/quotes/'+q.data.id,mgr)).data.revision;
 const renamed=await call('/quotes/'+q.data.id,mgr,'PUT',{revision:rev,data:{...data('buyer-a'),customer:'Tên giao dịch mới',contact:'Liên hệ mới'}});
 assert.equal(renamed.status,200);
 const same=(await call('/orders/'+k.data.orderId,mgr)).data;
 assert.equal(same.contract.deliveryAddress,'Kho buyer-a');
 assert.equal(same.contract.data.details.representativeName,'Người cũ');
 const revision=(await call('/quotes/'+q.data.id,mgr)).data.revision;
 const update=await call('/quotes/'+q.data.id,mgr,'PUT',{revision,data:data('buyer-b')});assert.equal(update.status,200,JSON.stringify(update.data));
 const detail=(await call('/orders/'+k.data.orderId,mgr)).data;
 const {contractDetails,legacyQuote}=await import('../../trial-ui/contract-ui.js' as string);
 assert.equal(detail.order.customerId,'buyer-b');
 assert.equal(detail.contract.customerId,'buyer-b');
 const model=legacyQuote(detail,[],{},null);
 assert.deepEqual([model.customer.name,model.customer.address,model.customer.tax_code,contractDetails(detail).representativeName,contractDetails(detail).representativeTitle],['buyer-b','Trụ sở buyer-b','0201234567','Đại diện buyer-b','']);
 const {readFileSync}=await import('node:fs'),{runInThisContext}=await import('node:vm'),{unzipSync,strFromU8}=await import('fflate');
 runInThisContext(readFileSync('trial-ui/fflate.min.js','utf8'));runInThisContext(readFileSync('trial-ui/contract-document.js','utf8'));
 const file=await (globalThis as any).ContractDocument.build({quote:model,contractNumber:'TEST',details:contractDetails(detail),templateBytes:readFileSync('trial-ui/mau-hop-dong-bach-ngan-hdkt.docx')});
 const xml=strFromU8(unzipSync(file)['word/document.xml']!);
 assert.equal(contractDetails(detail).deliveryAddress,'Trụ sở buyer-b');
 for(const value of ['Trụ sở buyer-b','0201234567','Đại diện buyer-b'])assert.ok(xml.includes(value),value);
 for(const value of ['buyer-a','Người cũ','Chức vụ cũ'])assert.ok(!xml.includes(value),value);
 assert.equal(contractDetails(detail).paymentMethod,'Tiền mặt tại quầy');
 const save=await call('/contracts/'+k.data.id,mgr,'PUT',{revision:detail.contract.revision,quoteRevision:detail.contract.quoteRevision,syncQuoteTerms:true,paymentMethod:'Chuyển khoản sau nghiệm thu'});
 assert.equal(save.status,200,JSON.stringify(save.data));
 const reopened=(await call('/orders/'+k.data.orderId,mgr)).data;
 assert.equal(contractDetails(reopened).paymentMethod,'Chuyển khoản sau nghiệm thu');
 assert.match((await call('/quotes/'+q.data.id,mgr)).data.data.notes,/Phương thức thanh toán: Chuyển khoản sau nghiệm thu/);
 const next=(await call('/quotes/'+q.data.id,mgr)).data;
 const sameBuilding={...data('buyer-c'),notes:next.data.notes};
 const confirm={buyerId:'buyer-c',address:'Trụ sở buyer-b'};
 assert.equal((await call('/quotes/'+q.data.id,mgr,'PUT',{revision:next.revision,data:sameBuilding,deliveryConfirmation:{...confirm,buyerId:'buyer-b'}})).status,400);
 assert.equal((await call('/quotes/'+q.data.id,mgr,'PUT',{revision:next.revision,data:sameBuilding,deliveryConfirmation:confirm})).status,200);
 const third=(await call('/orders/'+k.data.orderId,mgr)).data;
 assert.equal(third.contract.customerId,'buyer-c');
 assert.equal(contractDetails(third).deliveryAddress,'Trụ sở buyer-b');
 const atThird=(await call('/quotes/'+q.data.id,mgr)).data;
 const separateWarehouse={...data('buyer-a'),notes:'- Địa điểm giao hàng: Kho nhận hàng riêng'};
 assert.equal((await call('/quotes/'+q.data.id,mgr,'PUT',{revision:atThird.revision,data:separateWarehouse})).status,200);
 const warehouseDetail=(await call('/orders/'+k.data.orderId,mgr)).data;
 assert.equal(contractDetails(warehouseDetail).deliveryAddress,'Kho nhận hàng riêng');
 const latest=(await call('/quotes/'+q.data.id,mgr)).data;
 assert.equal((await call('/quotes/'+q.data.id,mgr,'PUT',{revision:rev,data:data('buyer-a')})).status,409);
 await db.update(salesContracts).set({status:'signed',signedDate:'2026-11-10'}).where(eq(salesContracts.id,k.data.id));
 const before=(await call('/orders/'+k.data.orderId,mgr)).data.contract;
 assert.equal((await call('/quotes/'+q.data.id,mgr,'PUT',{revision:latest.revision,data:data('buyer-b')})).status,409);
 assert.deepEqual((await call('/orders/'+k.data.orderId,mgr)).data.contract,before);
 assert.equal((await call('/quotes/'+q.data.id,mgr)).data.revision,latest.revision);
});

test('đổi khách trùng tên theo ID, kiểm quyền khách đích và xoá trường trống của khách cũ', async()=>{
  const {db,call,mgr}=await setup();
  for(const [id,isRetail] of [['original',false],['restricted',true]] as const)
    await db.insert(customers).values({id,name:'Cùng tên',isRetail,customerCode:id,contact:'',phone:'',email:'',address:'',search:'',sourceVersion:0,syncedAt:''});
  const original={type:'B2B',quoteNo:'B2B_ACCESS_SWITCH',vat:8,customer:'Cùng tên',customerId:'original',customerTaxCode:'0101234567',customerAddress:'Trụ sở cũ',notes:'- Địa điểm giao hàng: Kho A cũ',contact:'Người cũ',rows:[{name:'Ly',qty:1,price:100}]};
  const q=await call('/quotes',mgr,'POST',original);
  assert.equal(q.status,201,JSON.stringify(q.data));
  const k=await call('/contracts',mgr,'POST',{quoteId:q.data.id,legalEntity:'BN'});
  assert.equal(k.status,201,JSON.stringify(k.data));
  const revision=(await call('/quotes/'+q.data.id,mgr)).data.revision;
  const change={revision,data:{...original,customerId:'restricted',customerTaxCode:'0201234567',customerAddress:'',contact:''}};
  const {quotations}=await import('../../src/modules/quotes/schema.ts');
  const {syncDraftOrderFromQuote}=await import('../../src/modules/sales/api/routes.ts');
  const [quote]=await db.select().from(quotations).where(eq(quotations.id,q.data.id));
  await assert.rejects(db.transaction(tx=>syncDraftOrderFromQuote(tx,{...quote!,data:JSON.stringify(change.data)},{id:'emp',role:'employee'})),/ngoài phạm vi/);
  assert.equal((await call('/orders/'+k.data.orderId,mgr)).data.order.customerId,'original');
  assert.equal((await call('/quotes/'+q.data.id,mgr,'PUT',change)).status,200);
  const reopened=(await call('/orders/'+k.data.orderId,mgr)).data;
  const buyer=reopened.contract.data.buyerSnapshot;
  const {contractDetails,legacyQuote}=await import('../../trial-ui/contract-ui.js' as string);
  const details=contractDetails(reopened);
  assert.equal(details.deliveryAddress,'');
  const {readFileSync}=await import('node:fs'),{runInThisContext}=await import('node:vm'),{unzipSync,strFromU8}=await import('fflate');
  runInThisContext(readFileSync('trial-ui/fflate.min.js','utf8'));
  runInThisContext(readFileSync('trial-ui/contract-document.js','utf8'));
  const bytes=await (globalThis as any).ContractDocument.build({quote:legacyQuote(reopened,[],{},null),contractNumber:'TEST',details,templateBytes:readFileSync('trial-ui/mau-hop-dong-bach-ngan-hdkt.docx')});
  assert.doesNotMatch(strFromU8(unzipSync(bytes)['word/document.xml']!),/Kho A cũ|Trụ sở cũ/);
  assert.equal(reopened.order.address,'');
  assert.doesNotMatch((await call('/quotes/'+q.data.id,mgr)).data.data.notes,/Kho A cũ/);
  assert.deepEqual([buyer.id,buyer.taxCode,buyer.address,buyer.contact],['restricted','0201234567','','']);
});

test('điều khoản xác nhận lúc sinh HĐKT đi cùng đơn, hồ sơ, Word và lịch thu',async()=>{
  const {call,mgr,db}=await setup();
  const {contractDetails,legacyQuote}=await import('../../trial-ui/contract-ui.js' as string);
  const {readFileSync}=await import('node:fs'),{runInThisContext}=await import('node:vm'),{unzipSync,strFromU8}=await import('fflate');
  for(const f of ['fflate.min.js','contract-document.js'])runInThisContext(readFileSync('trial-ui/'+f,'utf8'));
  for(const entity of ['BN','VG']){
    const address=entity==='BN'?'':'Kho nguồn';
    const data={type:'B2B',quoteNo:'B2B_TERMS_'+entity,customer:'Buyer TEST',customerCode:'TEST',customerTaxCode:'1234567890',customerAddress:'Trụ sở A',notes:'- Địa điểm giao hàng: Kho nguồn\n- Phương thức thanh toán: Tiền mặt',vat:8,rows:[{name:'Ly',sku:'TEST',qty:4,price:20000}]};
    const quote=await call('/quotes',mgr,'POST',data);
    const method=entity==='VG'?'Chuyển khoản theo đợt':'Tiền mặt';
    const k=await call('/contracts',mgr,'POST',{quoteId:quote.data.id,legalEntity:entity,plannedSigningDate:'2027-02-10',depositRate:30,...(entity==='BN'?{deliveryAddress:''}:{}),...(entity==='VG'?{paymentMethod:method}:{})});
    assert.equal(k.status,201,JSON.stringify(k.data));
    const read=async()=>(await call('/orders/'+k.data.orderId,mgr)).data;
    const d=await read(),v=contractDetails(d);
    assert.deepEqual([d.order.address,d.contract.deliveryAddress,v.deliveryAddress,d.contract.paymentMethod,v.paymentMethod,v.signedDate,d.contract.signedDate],[address,address,address,method,method,'2027-02-10',null]);
    const bytes=await (globalThis as any).ContractDocument.build({quote:legacyQuote(d,[],{},null),details:v,contractNumber:k.data.contractNo,templateBytes:readFileSync('trial-ui/mau-hop-dong-'+(entity==='VG'?'vigifts':'bach-ngan')+'-hdkt.docx')});
    const xml=strFromU8(unzipSync(bytes)['word/document.xml']!).replace(/<[^>]+>/g,'');
    assert.equal(xml.includes('Kho nguồn'),Boolean(address));
    assert.equal(d.order.note.includes('Kho nguồn'),Boolean(address));
    const requestText=async(record:any)=>{
      const bytes=await (globalThis as any).ContractDocument.build({documentType:'TAM_UNG',quote:legacyQuote(record,[],{},null),details:contractDetails(record),contractNumber:k.data.contractNo,templateBytes:readFileSync('trial-ui/mau-hop-dong-'+(entity==='VG'?'vigifts':'bach-ngan')+'-tam-ung.docx')});
      return strFromU8(unzipSync(bytes)['word/document.xml']!).replace(/<[^>]+>/g,'');
    };
    assert.match(await requestText(d),/dự thảo chưa ký/);
    assert.doesNotMatch(await requestText(d),/ký ngày|Ngày lập đề nghị|Cần Thơ, ngày 10 tháng 02 năm 2027/);
    assert.equal((await call('/contracts/'+k.data.id,mgr,'PUT',{revision:d.contract.revision,details:{details:{advanceRequestDate:'2027-02-31'}}})).status,400);
    const badSign=await call('/contracts/'+k.data.id,mgr,'PUT',{signedDate:'2027-02-22',revision:d.contract.revision});
    assert.equal(badSign.status,409);
    const unchanged=await read();
    assert.deepEqual(unchanged.contract,d.contract);
    assert.deepEqual(unchanged.schedules,d.schedules);
    assert.equal(unchanged.order.revision,d.order.revision);
    assert.ok(xml.includes(method));
    const saved=await call('/contracts/'+k.data.id,mgr,'PUT',{revision:d.contract.revision,quoteRevision:d.contract.quoteRevision,syncQuoteTerms:true,details:{...d.contract.data,details:{...v,advanceRequestDate:'2027-02-15',representativeTitle:'Chức vụ TEST'}}});
    assert.equal(saved.status,200,JSON.stringify(saved.data));
    const updated=await read();
    assert.equal(updated.contract.signedDate,null);assert.deepEqual(updated.schedules,d.schedules);
    assert.equal(updated.schedules.find((s:any)=>s.kind==='deposit').dueDate,'2027-02-13');
    const source=(await call('/quotes/'+quote.data.id,mgr)).data;
    const amended=await call('/quotes/'+quote.data.id,mgr,'PUT',{revision:source.revision,data:{...source.data,contact:'Liên hệ mới'}});
    assert.equal(amended.status,200,JSON.stringify(amended.data));
    const amendedDoc=await read();
    assert.equal(amendedDoc.order.address,address);
    assert.equal(contractDetails(amendedDoc).paymentMethod,method);
    if(!address){
      const accepted=await approveFixtureOrder({db,call},'/orders/'+k.data.orderId+'/status',mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});
      assert.equal(accepted.status,200);
      const emptyTrip=await call('/deliveries',mgr,'POST',{orderId:k.data.orderId,plannedDate:'2027-02-20'});
      assert.equal(emptyTrip.status,409);
      assert.equal((await read()).deliveries.length,0);
    }
    const editBase=await read();
    const patch={revision:editBase.contract.revision,quoteRevision:editBase.contract.quoteRevision,syncQuoteTerms:true,deliveryAddress:'Kho C'};
    assert.equal((await call('/contracts/'+k.data.id,mgr,'PUT',patch)).status,200);
    assert.equal((await call('/contracts/'+k.data.id,mgr,'PUT',{...patch,deliveryAddress:'Kho D'})).status,409);
    assert.equal((await read()).order.address,'Kho C');
    if(address){const approval=await approveFixtureOrder({db,call},'/orders/'+k.data.orderId+'/status',mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});assert.equal(approval.status,200);}
    const approved=await read();
    const tripBody={orderId:k.data.orderId,plannedDate:'2027-02-21',lines:[{orderLineId:approved.lines[0].id,qty:1}]};
    for (const extra of [
      {address:'Theo thỏa thuận.',shippingFee:0},
      {address:'THEO - THOA THUAN…',carrier:'Xe công ty'},
      {address:'Theo thỏa thuận của hai bên.'},
      {address:'Theo thoả thuận'.normalize('NFD'),carrier:'Giao hộ khách tự lấy sau'},
      {address:'',carrier:'Khách ghé lấy',ghnOrderCode:'TEST123'},
      {address:'',carrier:'Lalamove - khách tự lấy'},
      {address:'',carrier:'Xe khách đến lấy hàng',shippingFee:0},
      {address:'',carrier:'Khách không tự lấy',shippingFee:0},
      {address:'',note:'Khách lên NM lấy',shippingFee:0}
    ]) assert.equal((await call('/deliveries',mgr,'POST',{...tripBody,...extra})).status,409);
    for (const carrier of ['Khách tự lấy','Khách ghé lấy','Khách lên NM lấy']) {
      const pickup=await call('/deliveries',mgr,'POST',{...tripBody,address:'',carrier,shippingFee:0});
      assert.equal(pickup.status,201,JSON.stringify(pickup.data));
      const pickupRow=(await read()).deliveries.find((row:any)=>row.id===pickup.data.id);
      assert.deepEqual([pickupRow.address,pickupRow.carrier,pickupRow.shippingFee],['',carrier,0]);
    }
    assert.equal((await call('/deliveries',mgr,'POST',{...tripBody,address:''})).status,409);
    const tripAddress = entity === 'VG' ? 'Kho nhận của chuyến VG' : 'Kho C';
    const trip=await call('/deliveries',mgr,'POST',{...tripBody,shippingFee:0,...(entity==='VG'?{address:tripAddress}:{})});
    assert.equal(trip.status,201,JSON.stringify(trip.data));
    // Emulate a carrier already handling this fixture trip; no carrier API is called.
    await db.update(deliveries).set({status:'in_transit'}).where(eq(deliveries.id,trip.data.id));
    const beforeEdit=await read();
    const race=await Promise.all(['Kho D','Kho E'].map(deliveryAddress=>call('/contracts/'+k.data.id,mgr,'PUT',{revision:beforeEdit.contract.revision,deliveryAddress})));
    assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
    const afterEdit=await read();
    assert.equal(afterEdit.deliveries.find((r:any)=>r.id===trip.data.id).address,tripAddress);
    for (const signedDate of [undefined, null, '', '2027-02-31']) {
      const refused = await call('/contracts/'+k.data.id,mgr,'PUT',{status:'signed',signedDate});
      assert.equal(refused.status,400);
      const unchanged = await read();
      assert.deepEqual(unchanged.contract,afterEdit.contract);
      assert.deepEqual(unchanged.schedules,afterEdit.schedules);
    }
    const sign = {status:'signed',signedDate:'2027-02-11'};
    assert.equal((await call('/contracts/'+k.data.id,mgr,'PUT',sign)).status,409);
    const confirmed = await call('/contracts/'+k.data.id,mgr,'PUT',{...sign,revision:afterEdit.contract.revision,quoteRevision:afterEdit.contract.quoteRevision});
    assert.equal(confirmed.status,200,JSON.stringify(confirmed.data));
    const signed=await read();assert.equal(signed.contract.signedDate,'2027-02-11');assert.equal(signed.schedules.find((s:any)=>s.kind==='deposit').dueDate,'2027-02-14');
    const printSigned=async(record:any)=> {
      const doc=await (globalThis as any).ContractDocument.build({quote:legacyQuote(record,[],{},null),details:contractDetails(record),contractNumber:k.data.contractNo,templateBytes:readFileSync('trial-ui/mau-hop-dong-'+(entity==='VG'?'vigifts':'bach-ngan')+'-hdkt.docx')});
      return strFromU8(unzipSync(doc)['word/document.xml']!);
    };
    assert.match(await requestText(updated),/Cần Thơ, ngày 15 tháng 02 năm 2027/);
    assert.match(await requestText(signed),/ký ngày\s+11(?:\/02\/| tháng 02 năm )2027/);
    assert.match(await requestText(signed),/Cần Thơ, ngày 15 tháng 02 năm 2027/);
    const signedXml=await printSigned(signed);
    assert.ok(signedXml.includes(signed.contract.deliveryAddress));
    assert.equal((await call('/contracts/'+k.data.id,mgr,'PUT',{revision:signed.contract.revision,deliveryAddress:'Sai kho'})).status,409);
    assert.equal(await printSigned(await read()),signedXml);
    const change={revision:signed.contract.revision,depositRate:40,paymentDays:7,returnDetail:true};
    const adjusted=await call('/contracts/'+k.data.id,mgr,'PUT',change);
    assert.equal(adjusted.status,200,JSON.stringify(adjusted.data));
    const next=await read();
    assert.equal(adjusted.data.detail.contract.revision,next.contract.revision);
    assert.equal(next.contract.depositRate,40);
    assert.equal(next.contract.paymentDays,7);
    assert.equal(next.contract.data.collectionChanges[0].before.depositRate,30);
    assert.equal(next.schedules.find((r:any)=>r.kind==='deposit').amount,Math.round(next.order.total*.4));
    assert.deepEqual(next.deliveries,signed.deliveries);
    assert.equal(await printSigned(next),signedXml);
    assert.equal(await requestText(next),await requestText(signed));
    assert.equal((await call('/contracts/'+k.data.id,mgr,'PUT',change)).status,409);
    assert.deepEqual((await read()).contract,next.contract);
    await confirmWarehouseSupply(db,call,mgr,k.data.orderId);
    for (const carrier of ['Khách tự lấy','Khách ghé lấy','Khách lên NM lấy']) {
      const row=signed.deliveries.find((r:any)=>r.carrier===carrier);
      const confirm=(name:string)=>call('/deliveries/'+row.id+'/status',mgr,'PUT',{status:'delivered',carrier:name,shippingFee:0});
      for(const invalid of ['Xe khách đến lấy hàng','Khách không tự lấy']) {
        const rejected=await confirm(invalid);
        assert.equal(rejected.data.code,'DELIVERY_COST_REQUIRED',JSON.stringify(rejected.data));
      }
      const delivered=await confirm(carrier);
      assert.equal(delivered.status,200,JSON.stringify(delivered.data));
      assert.equal((await confirm('Xe khách đến lấy hàng')).status,409);
    }
    // Historical drafts without the newer terms marker get the same signing guard.
    const legacy={...signed.contract.data};delete legacy.confirmedTermsVersion;delete legacy.plannedSigningDate;
    await db.update(salesContracts).set({status:'draft',signedDate:null,data:JSON.stringify(legacy)}).where(eq(salesContracts.id,k.data.id));
    const historical=await read();
    assert.equal((await call('/contracts/'+k.data.id,mgr,'PUT',{revision:historical.contract.revision,signedDate:'2027-02-22'})).status,409);
    const historicalAfter=await read();
    assert.deepEqual(historicalAfter.contract,historical.contract);
    assert.deepEqual(historicalAfter.schedules,historical.schedules);
  }
});

test('Lịch HĐKT BN/VG không cuộn ngày sai sang tháng sau',async()=>{
  const {call,mgr,db}=await setup();
  for(const entity of ['BN','VG']){
    const quote=await call('/quotes',mgr,'POST',{type:'B2B',quoteNo:'B2B_DATE_'+entity,customer:'Buyer TEST',customerCode:'TEST',customerTaxCode:'1234567890',customerAddress:'Trụ sở A',vat:8,rows:[{name:'Ly',sku:'TEST',qty:4,price:20000}]});
    const create=(plannedSigningDate:string)=>call('/contracts',mgr,'POST',{quoteId:quote.data.id,legalEntity:entity,plannedSigningDate,depositRate:30});
    const invalid=['2027-02-31','2027-02-29','2027-00-10','2027-13-10','2027-04-31','2027-02-00','0000-01-01','2100-02-29'];
    for(const date of invalid) assert.equal((await create(date)).status,400,entity+date);
    const k=await create('2028-02-29');
    assert.equal(k.status,201,JSON.stringify(k.data));
    const read=async()=>(await call('/orders/'+k.data.orderId,mgr)).data;
    const d=await read();
    const edit=(payload:object)=>call('/contracts/'+k.data.id,mgr,'PUT',{revision:d.contract.revision,...payload});
    assert.equal(d.contract.signedDate,null);
    assert.equal(d.schedules.find((s:any)=>s.kind==='deposit').dueDate,'2028-03-03');
    for(const date of invalid){
      assert.equal((await edit({plannedSigningDate:date})).status,400);
      assert.equal((await edit({details:{details:{signedDate:date}}})).status,400);
      assert.equal((await edit({status:'signed',signedDate:date})).status,409);
    }
    assert.deepEqual((await read()).contract,d.contract);
    assert.deepEqual((await read()).schedules,d.schedules);
    const legacy={...d.contract.data,plannedSigningDate:'2027-02-31'};
    await db.update(salesContracts).set({data:JSON.stringify(legacy)}).where(eq(salesContracts.id,k.data.id));
    for(const payload of [{markPackageIssued:true},{status:'signed',signedDate:'2028-03-01'},{depositRate:20}])
      assert.equal((await edit(payload)).status,409,JSON.stringify(payload));
    assert.deepEqual((await read()).contract,{...d.contract,data:legacy,calendarDate:null,dateConflict:false});
    assert.deepEqual((await read()).schedules,d.schedules);
    assert.equal((await edit({plannedSigningDate:'2028-04-30'})).status,200);
    assert.equal((await read()).schedules.find((s:any)=>s.kind==='deposit').dueDate,'2028-05-03');
  }
});

test('Lịch thu cũ BN/VG dùng ngày dự kiến đã lưu, không dùng ngày sửa hay ngày đề nghị',async()=>{
  const {call,mgr,emp,db}=await setup();
  const dates=[];
  for(const entity of ['BN','VG']){
    const quote=await call('/quotes',mgr,'POST',{type:'B2B',quoteNo:'B2B_OLD_'+entity,customer:'Buyer TEST',customerCode:'TEST',customerTaxCode:'1234567890',customerAddress:'Trụ sở A',vat:8,rows:[{name:'Ly',sku:'TEST',qty:4,price:20000}]});
    const k=await call('/contracts',mgr,'POST',{quoteId:quote.data.id,legalEntity:entity,plannedSigningDate:'2028-02-29',depositRate:30});
    assert.equal(k.status,201);
    const read=async()=>(await call('/orders/'+k.data.orderId,mgr)).data;
    const edit=async(payload:object)=>call('/contracts/'+k.data.id,mgr,'PUT',{revision:(await read()).contract.revision,...payload});
    const seed=async(data:object)=>db.update(salesContracts).set({data:JSON.stringify(data)}).where(eq(salesContracts.id,k.data.id));
    const due=async()=>(await read()).schedules.find((s:any)=>s.kind==='deposit').dueDate;
    const legacy={details:{signedDate:'2028-02-29',advanceRequestDate:'2028-02-18'}};
    await seed(legacy);
    assert.equal(await due(),'2028-03-03');
    assert.equal((await edit({depositRate:40})).status,200);
    dates.push(await due());
    const {contractDetails}=await import('../../trial-ui/contract-ui.js' as string);
    assert.equal(contractDetails(await read()).signedDate,'2028-02-29');
    const snapshot=(await read()).schedules;
    assert.equal((await edit({details:{details:{representativeTitle:'TEST'}}})).status,200);
    const after=await read();
    assert.equal(after.contract.signedDate,null);
    assert.equal(after.contract.data.details.signedDate,'2028-02-29');
    assert.equal(after.contract.data.details.advanceRequestDate,'2028-02-18');
    assert.equal(after.contract.data.plannedSigningDate,undefined);
    assert.deepEqual(after.schedules,snapshot);
    for(const bad of [{details:{advanceRequestDate:'2028-02-10'}},{details:{signedDate:'2027-02-29'}},{...legacy,plannedSigningDate:'2027-02-31'}]){
      await seed(bad);
      const before=await read();
      assert.equal(contractDetails(before).signedDate,'');
      for(const change of [{depositRate:45},{paymentDays:8},{markPackageIssued:true}]){
        const rejected=await edit(change);
        assert.equal(rejected.data.code,'plannedSigningDate' in bad?'CONTRACT_DATE_CONFLICT':'CONTRACT_DATE_REQUIRED',JSON.stringify(rejected.data));
      }
      assert.deepEqual((await read()).contract,before.contract);
      assert.deepEqual((await read()).schedules,snapshot);
    }
    await seed({...legacy,plannedSigningDate:'2028-03-02'});
    const conflicted=await read();
    assert.equal(conflicted.contract.dateConflict,true);
    assert.equal(contractDetails(conflicted).signedDate,'');
    for (const change of [{depositRate:45},{markPackageIssued:true},{plannedSigningDate:'2028-03-02'},
      {details:{details:{signedDate:'2028-03-02'}}},{status:'signed',signedDate:'2028-03-04'}]){
      assert.equal((await edit(change)).data.code,'CONTRACT_DATE_CONFLICT');
    }
    assert.deepEqual((await read()).contract,conflicted.contract);
    assert.equal((await edit({details:{details:{representativeTitle:'Kiểm tra'}}})).status,200);
    const pending=await read();
    assert.deepEqual(pending.schedules,snapshot);
    assert.equal(pending.contract.data.details.signedDate,'2028-02-29');
    assert.equal(pending.contract.data.plannedSigningDate,'2028-03-02');
    const choice={confirmPlannedDate:true,plannedSigningDate:'2028-03-02'};
    assert.equal((await edit({...choice,revision:conflicted.contract.revision})).status,409);
    assert.equal((await edit({...choice,plannedSigningDate:'2028-02-31'})).status,400);
    assert.equal((await edit({...choice,depositRate:45})).status,409);
    assert.ok([403,404].includes((await call('/contracts/'+k.data.id,emp,'PUT',{...choice,revision:pending.contract.revision})).status));
    assert.deepEqual((await read()).contract,pending.contract);
    const requests=await Promise.all([1,2].map(()=>edit({...choice,revision:pending.contract.revision})));
    assert.deepEqual(requests.map(r=>r.status).sort(),[200,409]);
    const corrected=await read();
    assert.equal(corrected.contract.signedDate,null);
    assert.equal(corrected.contract.dateConflict,false);
    assert.equal(corrected.contract.revision,pending.contract.revision+1);
    assert.equal(corrected.contract.data.details.signedDate,'2028-03-02');
    assert.equal(corrected.contract.data.details.advanceRequestDate,'2028-02-18');
    const audit=corrected.contract.data.planningDateChanges;
    assert.equal(audit.length,1);
    assert.equal(audit[0].revision,corrected.contract.revision);
    assert.ok(audit[0].actorId && Date.parse(audit[0].at));
    assert.deepEqual(audit[0].before,{plannedSigningDate:'2028-03-02',legacyDate:'2028-02-29'});
    assert.deepEqual(audit[0].after,{plannedSigningDate:'2028-03-02',legacyDate:'2028-03-02'});
    assert.equal((await edit(choice)).status,409);
    assert.equal((await edit({details:{planningDateChanges:[],details:{representativeTitle:'A'}}})).status,200);
    assert.deepEqual((await read()).contract.data.planningDateChanges,audit);
    assert.equal((await edit({depositRate:45})).status,200);
    assert.equal(await due(),'2028-03-05');
    assert.equal(contractDetails(await read()).signedDate,'2028-03-02');
    const {customerPayments}=await import('../../src/modules/sales/schema.ts');
    const deposit=(await read()).schedules.find((s:any)=>s.kind==='deposit');
    const [payment]=await db.insert(customerPayments).values({id:'fixture-'+entity,orderId:k.data.orderId,scheduleId:deposit.id,
      amount:deposit.amount,paidAt:'2028-03-02',method:'other',createdBy:after.contract.createdBy,createdAt:'2028-03-02T00:00:00Z'}).returning();
    await seed({...legacy,plannedSigningDate:'2028-03-02'});
    const blocked=await read();
    assert.equal((await edit({...choice,plannedSigningDate:'2028-02-29'})).data.code,'PAID_SCHEDULE_LOCKED');
    assert.deepEqual((await read()).contract,blocked.contract);
    assert.deepEqual((await read()).schedules,blocked.schedules);
    await seed(corrected.contract.data);
    const paid=await read();
    assert.equal((await edit({depositRate:50})).data.code,'PAID_SCHEDULE_LOCKED');
    assert.deepEqual((await read()).contract,paid.contract);
    assert.deepEqual((await read()).schedules,paid.schedules);
    assert.deepEqual((await db.select().from(customerPayments).where(eq(customerPayments.id,'fixture-'+entity)))[0],payment);
  }
  assert.deepEqual(dates,['2028-03-03','2028-03-03']);
});
