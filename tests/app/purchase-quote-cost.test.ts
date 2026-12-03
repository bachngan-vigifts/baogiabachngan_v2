// GIÁ MUA LẤY TỪ BÁO GIÁ (Anh Thái 03/12/2026): giá nhập đã nhập trên báo giá đã duyệt tự điền vào giá mua của đơn mua NCC
// lập từ báo giá đó (hoặc từ đơn / HĐKT sinh từ báo giá), kể cả khi nhân viên lập đơn. Chỉ Manager thấy giá; nhân viên không thấy.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {and, eq} from 'drizzle-orm';
import {setupEarly} from '../helpers/purchase-early-fixture.ts';
import {incomingShipmentLines} from '../../src/modules/suppliers/schema.ts';
import {quotations, quoteLines} from '../../src/modules/quotes/schema.ts';
import {products} from '../../src/modules/catalog/schema.ts';
import {positionPermissions} from '../../src/modules/staff/schema.ts';

async function prepared() {
  const f = await setupEarly();
  await f.db.insert(products).values([{sku: 'LY1', name: 'Ly sứ', unit: 'cái', updatedAt: '2026-10-01T00:00:00Z'}, {sku: 'DIA1', name: 'Đĩa', unit: 'cái', updatedAt: '2026-10-01T00:00:00Z'}]).onConflictDoNothing();
  const quote = async (quoteNo: string, rows: {sku: string; cost: number}[], approved = true) => {
    const r = await f.call('/quotes', f.cookies.sa!, 'POST', {type: 'B2B', quoteNo, customer: 'Khách', vat: 8, rows: rows.map(x => ({sku: x.sku, name: x.sku, unit: 'cái', qty: 10, price: 200_000}))});
    assert.equal(r.status, 201, JSON.stringify(r.data));
    // Giá nhập do Manager nhập khi duyệt báo giá (bảng dòng báo giá lưu cùng giao dịch với tài liệu).
    for (const [i, x] of rows.entries()) await f.db.update(quoteLines).set({costPrice: x.cost}).where(and(eq(quoteLines.lineNo, i + 1), eq(quoteLines.quoteId, r.data.id)));
    if (approved) await f.db.update(quotations).set({approvalStatus: 'approved'}).where(eq(quotations.id, r.data.id));
    return r.data.id as string;
  };
  const create = async (cookie: string, lines: unknown[]) => {
    const r = await f.call('/purchase-orders', cookie, 'POST', {clientKey: crypto.randomUUID(), orders: [{supplierId: 'a', warehouse: 'Kho nhận', lines}]});
    assert.equal(r.status, 201, JSON.stringify(r.data));
    return r.data.ids[0] as string;
  };
  const stored = async (id: string) => new Map((await f.db.select().from(incomingShipmentLines).where(eq(incomingShipmentLines.shipmentId, id))).map(l => [l.sku, l.price]));
  return {...f, quote, create, stored};
}

test('nhân viên lập đơn mua từ báo giá đã duyệt: giá mua tự điền từ giá nhập, nhân viên không thấy, Manager thấy', async () => {
  const f = await prepared();
  // Sale Admin không được cấp quyền "Xem giá mua NCC": đơn nháp phải ẩn giá với người lập.
  await f.db.delete(positionPermissions).where(and(eq(positionPermissions.positionId, 'sale-admin'), eq(positionPermissions.permission, 'purchases.prices')));
  assert.equal((await f.call('/purchase-options', f.cookies.sa!)).data.canSeePrices, false);
  const q = await f.quote('BG-COST-1', [{sku: 'LY1', cost: 55_000}, {sku: 'DIA1', cost: 70_000}]);
  const id = await f.create(f.cookies.sa!, [{sku: 'LY1', quantity: 4, sources: [{type: 'quote', id: q, quantity: 4}]}, {sku: 'DIA1', quantity: 2, sources: [{type: 'quote', id: q, quantity: 2}]}]);
  assert.deepEqual(Object.fromEntries(await f.stored(id)), {LY1: 55_000, DIA1: 70_000});
  const staff = await f.call('/purchase-orders/' + id, f.cookies.sa!);
  assert.equal(staff.status, 200);
  assert.ok(staff.data.lines.every((l: {price: unknown}) => l.price === null), 'nhân viên không thấy giá mua');
  assert.equal(staff.data.totals, null);
  assert.ok(!JSON.stringify(staff.data).includes('55000'), 'không lộ giá ở bất kỳ trường nào');
  const mgr = await f.call('/purchase-orders/' + id, f.cookies.mgr!);
  assert.deepEqual(mgr.data.lines.map((l: {sku: string; price: number}) => [l.sku, l.price]).sort(), [['DIA1', 70_000], ['LY1', 55_000]]);
  assert.match(mgr.data.events.at(-1)?.summary ?? mgr.data.events[0].summary, /giá mua lấy từ báo giá 2 mã/);
});

test('không điền khi báo giá chưa duyệt, chưa có giá nhập, hoặc mã ngoài chứng từ; Manager nhập giá thì giữ giá Manager', async () => {
  const f = await prepared();
  const pending = await f.quote('BG-COST-2', [{sku: 'LY1', cost: 55_000}], false);
  const noCost = await f.quote('BG-COST-3', [{sku: 'DIA1', cost: 0}]);
  const id = await f.create(f.cookies.sa!, [{sku: 'LY1', quantity: 1, sources: [{type: 'quote', id: pending, quantity: 1}]}, {sku: 'DIA1', quantity: 1, sources: [{type: 'quote', id: noCost, quantity: 1}]}]);
  assert.deepEqual(Object.fromEntries(await f.stored(id)), {LY1: null, DIA1: null});
  const manual = await f.create(f.cookies.sa!, [{sku: 'LY1', quantity: 1}]);
  assert.deepEqual(Object.fromEntries(await f.stored(manual)), {LY1: null}, 'mã ngoài chứng từ để Manager nhập khi duyệt');
  const approved = await f.quote('BG-COST-4', [{sku: 'DIA1', cost: 70_000}]);
  const own = await f.create(f.cookies.mgr!, [{sku: 'DIA1', quantity: 1, price: 66_000, sources: [{type: 'quote', id: approved, quantity: 1}]}]);
  assert.deepEqual(Object.fromEntries(await f.stored(own)), {DIA1: 66_000}, 'không ghi đè giá Manager đã nhập');
});

test('hai báo giá cùng mã khác giá nhập → để trống; cùng giá → điền; nhân viên sửa nháp không làm mất giá', async () => {
  const f = await prepared();
  const a = await f.quote('BG-COST-5', [{sku: 'LY1', cost: 55_000}]), b = await f.quote('BG-COST-6', [{sku: 'LY1', cost: 60_000}]), c = await f.quote('BG-COST-7', [{sku: 'LY1', cost: 55_000}]);
  const mixed = await f.create(f.cookies.sa!, [{sku: 'LY1', quantity: 2, sources: [{type: 'quote', id: a, quantity: 1}, {type: 'quote', id: b, quantity: 1}]}]);
  assert.equal((await f.stored(mixed)).get('LY1'), null, 'giá lệch nhau: Manager quyết định khi duyệt');
  const same = await f.create(f.cookies.sa!, [{sku: 'LY1', quantity: 2, sources: [{type: 'quote', id: a, quantity: 1}, {type: 'quote', id: c, quantity: 1}]}]);
  assert.equal((await f.stored(same)).get('LY1'), 55_000);
  // Nhân viên sửa nháp (đổi số lượng, thêm mã từ báo giá): giá cũ giữ nguyên, mã mới tự điền.
  const d = await f.quote('BG-COST-8', [{sku: 'DIA1', cost: 70_000}]);
  const view = (await f.call('/purchase-orders/' + same, f.cookies.sa!)).data;
  const edited = await f.call('/purchase-orders/' + same, f.cookies.sa!, 'PUT', {revision: view.revision, supplierId: 'a', warehouse: 'Kho nhận',
    lines: [{sku: 'LY1', quantity: 1, sources: [{type: 'quote', id: a, quantity: 1}]}, {sku: 'DIA1', quantity: 3, sources: [{type: 'quote', id: d, quantity: 3}]}]});
  assert.equal(edited.status, 200, JSON.stringify(edited.data));
  assert.deepEqual(Object.fromEntries(await f.stored(same)), {LY1: 55_000, DIA1: 70_000});
});
