import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Native browser JS.
import { salesListKey, paidPercent, paidAttr } from '../../trial-ui/mobile-sales.js';

// Hành vi trên trình duyệt (dải tab của khung app, dòng tổng, thẻ, thanh đã thu) nằm ở scripts/testing/app-shell-behavior.mjs (mục Đ2).

test('Bước 3: chỉ trang danh sách Bán hàng, không phải chi tiết, Bán nhanh hay Công nợ', () => {
  assert.equal(salesListKey('#/orders'), 'orders');
  assert.equal(salesListKey('#/orders?status=draft'), 'orders');
  assert.equal(salesListKey('#/orders/abc'), '', 'chi tiết đơn không tính');
  assert.equal(salesListKey('#/quotes/new'), '');
  assert.equal(salesListKey('#/receivables'), '', 'Công nợ thuộc ô Tiền');
  assert.equal(salesListKey('#/pos'), '', 'Bán nhanh là màn công cụ riêng');
  assert.equal(salesListKey(''), '');
});

test('Đợt 2: thanh đã thu tính từ số đã thu và còn lại, không đoán khi thiếu số liệu', () => {
  assert.equal(paidPercent(0, 491400), 0);
  assert.equal(paidPercent(147420, 343980), 30);
  assert.equal(paidPercent(491400, 0), 100);
  assert.equal(paidPercent(0, 0), null);
  assert.equal(paidPercent(undefined, 10), null);
  assert.equal(paidPercent(-1, 10), null);
  assert.equal(paidAttr({ paid: 1, balance: 3 }, 'confirmed'), ' data-paid-pct="25"');
  assert.equal(paidAttr({ paid: 1, balance: 3 }, 'cancelled'), '', 'đơn huỷ không vẽ thanh');
  assert.equal(paidAttr(null, 'confirmed'), '');
});
