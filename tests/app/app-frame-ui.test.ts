import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Native browser JS.
import { isTopLevel, groupOf, createLabel } from '../../trial-ui/app-frame.js';

// Hành vi trên trình duyệt (header, dải tab, nút nổi "Tạo…", chi tiết ẩn thanh dưới, Thêm) ở scripts/testing/app-shell-behavior.mjs (mục K).

test('khung app: trang đầu mục và chi tiết / form', () => {
  assert.equal(isTopLevel('#/home'), true);
  assert.equal(isTopLevel(''), true);
  assert.equal(isTopLevel('#/orders'), true);
  assert.equal(isTopLevel('#/orders?status=draft'), true);
  assert.equal(isTopLevel('#/orders/abc'), false);
  assert.equal(isTopLevel('#/quotes/new'), false);
  assert.equal(isTopLevel('#/contracts/abc?tab=docs'), false);
});

test('khung app: nhóm của trang theo thanh dưới', () => {
  assert.equal(groupOf('orders')?.key, 'sell');
  assert.equal(groupOf('receivables')?.key, 'money');
  assert.equal(groupOf('deliveries')?.key, 'stock');
  assert.equal(groupOf('customers')?.primary, undefined, 'Khách hàng nằm trong "Thêm", không có dải tab');
  assert.equal(groupOf('khong-co'), null);
});

test('khung app: nhãn nút nổi lấy từ nút tạo gốc', () => {
  assert.equal(createLabel('＋ Tạo đơn hàng'), 'Tạo đơn hàng');
  assert.equal(createLabel('+ Lập  HĐKT'), 'Lập HĐKT');
  assert.equal(createLabel('Tạo báo giá'), 'Tạo báo giá');
  assert.equal(createLabel(''), '');
});
