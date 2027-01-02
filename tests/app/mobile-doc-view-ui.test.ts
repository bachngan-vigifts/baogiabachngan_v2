import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Native browser JS.
import { quoteViewId, orderViewId, approvalLabel, telHref, paidShare, quoteViewHtml, orderSummaryHtml } from '../../trial-ui/mobile-doc-view.js';
// @ts-expect-error Native browser JS.
import { singlePrimaryGroup } from '../../trial-ui/mobile-action-policy.js';

// Hành vi trên trình duyệt (xem trước, nút Sửa, thanh đáy, menu ⋮) nằm ở scripts/testing/app-shell-behavior.mjs (mục Đ4).

test('Bước 4: chỉ mở trang xem cho báo giá / đơn đã có, không phải báo giá mới hay đơn web', () => {
  assert.equal(quoteViewId('#/quotes/abc'), 'abc');
  assert.equal(quoteViewId('#/quotes/new'), '');
  assert.equal(quoteViewId('#/quotes'), '');
  assert.equal(quoteViewId('#/quotes/abc/history'), '');
  assert.equal(orderViewId('#/orders/o1'), 'o1');
  assert.equal(orderViewId('#/contracts/o2'), 'o2');
  assert.equal(orderViewId('#/orders'), '');
  assert.equal(orderViewId('#/orders/web%3A12'), '', 'đơn web có trang riêng');
});

test('Bước 4: nhãn duyệt, số gọi được và phần trăm đã thu', () => {
  assert.deepEqual(approvalLabel('approved'), ['Đã duyệt', 'ok']);
  assert.deepEqual(approvalLabel('draft'), ['Nháp', '']);
  assert.deepEqual(approvalLabel('pending'), ['Chờ duyệt', 'wait']);
  assert.equal(telHref('0903 123 218'), 'tel:0903123218');
  assert.equal(telHref('+84 903.123.218 / 0281234'), 'tel:+84903123218');
  assert.equal(telHref('123'), '', 'không đủ số thì không có nút Gọi');
  assert.equal(paidShare(50, 200), 25);
  assert.equal(paidShare(500, 200), 100);
  assert.equal(paidShare(10, 0), 0);
});

test('Bước 4: trang xem báo giá thoát ký tự, bỏ dòng trống, hiện tổng và nút Gọi', () => {
  const html = quoteViewHtml({ id: 'q', revision: 3, approval: 'approved', customer: '<b>A&B</b>', contact: 'Chị Lan', phone: '0903123218', date: '2026-12-30', total: 491400, tax: 36400,
    rows: [{ name: 'Bộ trà', sku: 'T1', qty: 2, unit: 'Bộ', price: 185000, amount: 370000 }, { name: '', sku: '', qty: 0, unit: '', price: 0, amount: 0 }] });
  assert.match(html, /&lt;b&gt;A&amp;B&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>A&B<\/b>/);
  assert.match(html, /Phiên bản 3/);
  assert.match(html, /Sản phẩm \(1\)/);
  assert.match(html, /href="tel:0903123218"/);
  assert.match(html, /Đã gồm VAT · ngày 30\/12\/2026/);
  assert.match(html, /491\.400 ₫/);
  assert.match(quoteViewHtml({ id: 'q', rows: [] }), /Chưa có sản phẩm/);
});

test('Bước 4: thẻ tóm tắt đơn hiện đã thu / còn và khách trả dư', () => {
  const html = orderSummaryHtml({ status: 'Đã duyệt', tone: 'info', source: 'Từ BG_1', customer: 'Cty X', total: 200, paid: 50, balance: 150, date: '2027-01-02' });
  assert.match(html, /Đã thu 25%/);
  assert.match(html, /width:25%/);
  assert.match(html, /class="due">Còn/);
  assert.match(orderSummaryHtml({ total: 100, paid: 120, balance: -20 }), /Khách trả dư/);
});

test('Bước 4: nút đầu trang chi tiết đơn vào hết menu ⋮ (thanh đáy giữ việc hay làm)', () => {
  const node = { closest: () => null, matches: (s: string) => s === '[data-mobile-all-menu]' };
  assert.deepEqual(singlePrimaryGroup(node), { primary: null });
});
