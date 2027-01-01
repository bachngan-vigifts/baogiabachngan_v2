import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Native browser JS.
import { shortMoney, safeHash, todayDeliveries, dashTiles } from '../../trial-ui/home-dash.js';

// Hành vi trên trình duyệt (bảng điều khiển Trang chủ ở điện thoại, desktop không đổi) ở scripts/testing/app-shell-behavior.mjs (mục L).

test('Trang chủ điện thoại: số tiền gọn trong ô số liệu', () => {
  assert.equal(shortMoney(1_250_000), '1,25 tr');
  assert.equal(shortMoney(75_310_000_000), '75,31 tỷ');
  assert.equal(shortMoney(12_000_000), '12 tr');
  assert.equal(shortMoney(850_000), '850.000 ₫');
  assert.equal(shortMoney(0), '0 ₫');
  assert.equal(shortMoney(undefined), '0 ₫');
});

test('Trang chủ điện thoại: chỉ mở liên kết nội bộ của hồ sơ chờ duyệt', () => {
  assert.equal(safeHash('#/orders/abc'), '#/orders/abc');
  assert.equal(safeHash('#/profit?feeOrder=x'), '#/profit?feeOrder=x');
  assert.equal(safeHash('javascript:alert(1)'), '#/tasks/approvals');
  assert.equal(safeHash('https://example.invalid/#/orders'), '#/tasks/approvals');
  assert.equal(safeHash('#/orders/"><img>'), '#/tasks/approvals');
  assert.equal(safeHash(undefined), '#/tasks/approvals');
});

test('Trang chủ điện thoại: chuyến giao hôm nay bỏ chuyến huỷ, chưa giao lên trước', () => {
  const rows = [
    { id: 'a', deliveryNo: 'GH_3', plannedDate: '2027-01-01', status: 'delivered', timeSlot: '08:00' },
    { id: 'b', deliveryNo: 'GH_1', plannedDate: '2027-01-01', status: 'planned', timeSlot: '16:30' },
    { id: 'c', deliveryNo: 'GH_2', plannedDate: '2027-01-01', status: 'planned', timeSlot: '14:00' },
    { id: 'd', deliveryNo: 'GH_4', plannedDate: '2027-01-01', status: 'cancelled', timeSlot: '09:00' },
    { id: 'e', deliveryNo: 'GH_5', plannedDate: '2027-01-02', status: 'planned', timeSlot: '09:00' },
    { id: 'f', deliveryNo: 'GH_6', plannedDate: '2027-01-01', status: 'in_transit', timeSlot: '17:00' },
  ];
  assert.deepEqual(todayDeliveries(rows, '2027-01-01').map((d: { id: string }) => d.id), ['f', 'c', 'b', 'a']);
  assert.deepEqual(todayDeliveries(null, '2027-01-01'), []);
});

test('Trang chủ điện thoại: 3 ô theo quyền, thiếu quyền thì bù bằng số việc', () => {
  const taskHref = (f: string) => '#/tasks?due=' + f;
  const full = dashTiles({ approvals: 3, deliveries: 4, overdue: 1_250_000, tasks: null, canApprove: true, canDeliveries: true, canReceivables: true, taskHref });
  assert.deepEqual(full.map((t: { label: string; value: string }) => [t.label, t.value]), [['Chờ duyệt', '3'], ['Giao hôm nay', '4'], ['Nợ quá hạn', '1,25 tr']]);
  assert.equal(full[2].tone, 'red');
  const loading = dashTiles({ approvals: undefined, deliveries: null, overdue: null, tasks: null, canApprove: true, canDeliveries: true, canReceivables: true, taskHref });
  assert.deepEqual(loading.map((t: { value: string }) => t.value), ['—', '—', '—']);
  const staff = dashTiles({ approvals: null, deliveries: 2, overdue: null, tasks: { counts: { open: 7, today: 2, overdue: 1 } }, canApprove: false, canDeliveries: true, canReceivables: false, taskHref });
  assert.deepEqual(staff.map((t: { label: string; value: string; href: string }) => [t.label, t.value, t.href]),
    [['Giao hôm nay', '2', '#/deliveries'], ['Việc quá hạn', '1', '#/tasks?due=overdue'], ['Việc hôm nay', '2', '#/tasks?due=today']]);
  const none = dashTiles({ tasks: { counts: { open: 0, today: 0, overdue: 0 } }, canApprove: false, canDeliveries: false, canReceivables: false, taskHref });
  assert.deepEqual(none.map((t: { key: string; tone: string }) => [t.key, t.tone]), [['task-overdue', 'muted'], ['task-today', 'muted'], ['task-open', 'muted']]);
  assert.equal(none[2].href, '#/tasks?due=priority');
});
