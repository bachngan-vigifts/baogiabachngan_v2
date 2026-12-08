import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addOrder, applyOrderFees, emptyRow, orderProfit } from '../../src/modules/profit/domain/profit.ts';
import { matchQuoteRows } from '../../src/modules/profit/api/routes.ts';
import { purchaseCostAt } from '../../src/modules/sales/domain/line-cost.ts';
import { posFeeFacts } from '../../src/modules/profit/domain/pos-fees.ts';
import { calculatePosFees } from '../../src/modules/sales/domain/pos-fees.ts';

const head = { id: 'o', orderNo: 'DH1', orderDate: '2026-12-08', ownerId: 'e', customerId: null, customerName: 'K', branchId: 'crm', shippingCost: 0 };

test('đơn CRM: giá vốn trên báo giá thắng snapshot tự động; Manager điều chỉnh tay thắng báo giá', () => {
  const auto = orderProfit(head, [{ id: 'a', sku: 'A', name: 'A', qty: 2, revenue: 200000, quoteCost: 60000, quoteConfidence: 'confirmed',
    snapshot: { unitCost: 90000, source: 'purchase', confidence: 'estimate' } }], () => null);
  assert.equal(auto.cost, 120000); assert.equal(auto.lines[0]!.costSource, 'quote'); assert.equal(auto.lines[0]!.confidence, 'confirmed');
  const manual = orderProfit(head, [{ id: 'a', sku: 'A', name: 'A', qty: 2, revenue: 200000, quoteCost: 60000,
    snapshot: { unitCost: 70000, source: 'manual', confidence: 'confirmed' } }], () => null);
  assert.equal(manual.cost, 140000); assert.equal(manual.lines[0]!.costSource, 'manual');
  const estimate = orderProfit(head, [{ id: 'a', sku: 'A', name: 'A', qty: 1, revenue: 100000, quoteCost: 50000, quoteConfidence: 'estimate' }], () => null, true);
  assert.equal(estimate.unconfirmedLines, 1, 'báo giá theo CK là ước tính – bị tách khi chỉ xem giá chính xác');
});

test('ghép dòng báo giá: đúng vị trí trước, đơn sửa lệch thứ tự thì tìm cùng mã + tên chưa dùng', () => {
  const rows = [{ name: 'Bình A', sku: 'A', qty: 1 }, { name: 'Ly B', sku: 'B', qty: 1 }, { name: 'Ly B', sku: 'B', qty: 2 }] as never[];
  const m = matchQuoteRows(rows, [{ id: '1', lineNo: 1, sku: 'B', name: 'Ly B' }, { id: '2', lineNo: 2, sku: 'B', name: 'Ly B' }, { id: '3', lineNo: 3, sku: 'A', name: 'Bình A' }, { id: '4', lineNo: 4, sku: 'C', name: 'C' }]);
  assert.equal(m.get('2'), rows[1], 'dòng 2 khớp đúng vị trí');
  assert.equal(m.get('1'), rows[2], 'dòng 1 lấy dòng B còn lại, không lấy lại dòng đã dùng');
  assert.equal(m.get('3'), rows[0]);
  assert.equal(m.has('4'), false);
});

test('giá nhập gần nhất: chỉ cùng đơn vị tính, bỏ lần nhập giá 0', () => {
  const h = [{ at: '2026-12-01T03:00:00Z', price: 50000, unit: 'Cái' }, { at: '2026-12-03T03:00:00Z', price: 600000, unit: 'Thùng' }, { at: '2026-12-05T03:00:00Z', price: 0, unit: 'cái' }];
  assert.equal(purchaseCostAt(h, '2026-12-08', 'cái')?.unitCost, 50000);
  assert.equal(purchaseCostAt(h, '2026-12-08', 'Thùng')?.unitCost, 600000);
  assert.equal(purchaseCostAt(h, '2026-12-08')?.unitCost, 600000, 'không biết đơn vị bán: lấy lần nhập gần nhất có giá');
  assert.equal(purchaseCostAt([{ at: '2026-12-05T03:00:00Z', price: 0 }], '2026-12-08'), null);
});

test('đơn POS: phí in / khắc chỉ tính khi Manager duyệt giá vốn; chưa duyệt thì bỏ cả thu lẫn chi', () => {
  const fees = calculatePosFees({ serviceFees: [{ name: 'Khắc tên', unitPrice: 54000, quantity: 2 }], shippingFee: 30000 }, 8, 8);
  const f = posFeeFacts(JSON.stringify({ fees }), 0);
  assert.equal(f.serviceRevenue, 100000); assert.equal(f.shippingRevenue, f.feeRevenue - 100000); assert.equal(f.services[0]!.name, 'Khắc tên');
  const base = () => orderProfit({ ...head, branchId: 'reg' }, [{ id: 'a', sku: 'A', name: 'A', qty: 1, revenue: 300000, snapshot: { unitCost: 200000, source: 'purchase', confidence: 'estimate' } }], () => null);
  const pending = applyOrderFees(base(), { feeRevenue: f.feeRevenue, carrierFee: 25000, serviceRevenue: f.serviceRevenue, serviceCost: null });
  assert.equal(pending.feeCostPending, true); assert.equal(pending.feeRevenue, f.shippingRevenue);
  assert.equal(pending.net, 100000 + f.shippingRevenue - 25000);
  const approved = applyOrderFees(base(), { feeRevenue: f.feeRevenue, carrierFee: 25000, serviceRevenue: f.serviceRevenue, serviceCost: 40000 });
  assert.equal(approved.feeCostPending, false); assert.equal(approved.serviceCost, 40000);
  assert.equal(approved.net, 100000 + f.feeRevenue - 25000 - 40000);
  const r = addOrder(addOrder(emptyRow('all', 'Tổng'), pending), approved);
  assert.equal(r.feeCostPendingOrders, 1); assert.equal(r.feeCostPendingRevenue, 100000); assert.equal(r.serviceCost, 40000);
  const refunded = posFeeFacts(JSON.stringify({ fees }), fees.total);
  assert.equal(refunded.serviceRevenue, 0, 'hoàn toàn bộ phí → không còn phí dịch vụ');
});

test('dòng đã trả hết mà thiếu giá vốn không làm mất phí ship bên bán chịu của cả đơn', () => {
  const lines = [{ id: 'a', sku: 'A', name: 'A', qty: 1, revenue: 100000, quoteCost: 60000 },
    { id: 'b', sku: 'B', name: 'B', qty: 1, revenue: 50000, returnedQty: 1, returnedRevenue: 50000 }];
  const o = orderProfit({ ...head, shippingCost: 30000 }, lines, () => null);
  assert.equal(o.missingLines, 0); assert.equal(o.shipping, 30000);
  assert.equal(o.gross, 10000, '100.000 − 60.000 − ship 30.000 (không phải 40.000)');
  const partly = orderProfit({ ...head, shippingCost: 30000 }, [lines[0]!, { ...lines[1]!, returnedQty: 0, returnedRevenue: 0 }], () => null);
  assert.equal(partly.missingLines, 1, 'dòng còn hàng mà thiếu giá vốn vẫn chặn phí ship như cũ'); assert.equal(partly.shipping, 0);
  const pos = applyOrderFees(orderProfit({ ...head, branchId: 'reg' }, lines, () => null), { feeRevenue: 20000, carrierFee: 15000 });
  assert.equal(pos.feeRevenue, 20000); assert.equal(pos.carrierFee, 15000, 'phí cấp đơn POS cũng không bị bỏ');
});
