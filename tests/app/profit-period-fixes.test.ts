import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comparePeriod } from '../../src/modules/profit/domain/allocation.ts';
import { addOrder, emptyRow, orderProfit } from '../../src/modules/profit/domain/profit.ts';

test('kỳ so sánh: tháng đang chạy so cùng ngày tháng trước; trọn tháng so tháng liền trước; còn lại cùng số ngày liền trước', () => {
  assert.deepEqual(comparePeriod('2026-12-01', '2026-12-07'), { from: '2026-11-01', to: '2026-11-07' });
  assert.deepEqual(comparePeriod('2026-03-10', '2026-03-31'), { from: '2026-02-10', to: '2026-02-28' }, 'kẹp theo độ dài tháng trước');
  assert.deepEqual(comparePeriod('2026-01-01', '2026-01-15'), { from: '2025-12-01', to: '2025-12-15' }, 'qua năm');
  assert.deepEqual(comparePeriod('2026-11-01', '2026-11-30'), { from: '2026-10-01', to: '2026-10-31' });
  assert.deepEqual(comparePeriod('2026-10-01', '2026-11-30'), { from: '2026-08-01', to: '2026-09-30' });
  assert.deepEqual(comparePeriod('2026-11-25', '2026-12-04'), { from: '2026-11-15', to: '2026-11-24' }, 'qua hai tháng: cùng số ngày liền trước');
});
test('dòng giá vốn = 0 vẫn tính nhưng được đếm riêng để cảnh báo', () => {
  const o = orderProfit({ id: 'o', orderNo: 'o', orderDate: '2026-11-10', ownerId: 'e', customerId: null, customerName: 'K', branchId: 'crm', shippingCost: 0 },
    [{ id: 'a', sku: 'A', name: 'A', qty: 1, revenue: 100000, quoteCost: 0 }, { id: 'b', sku: 'B', name: 'B', qty: 1, revenue: 50000, quoteCost: 20000 }], () => null);
  assert.equal(o.gross, 130000);
  assert.equal(o.zeroCostLines, 1); assert.equal(o.zeroCostRevenue, 100000);
  const r = addOrder(emptyRow('all', 'Tổng'), o);
  assert.equal(r.zeroCostOrders, 1); assert.equal(r.zeroCostRevenue, 100000);
});
