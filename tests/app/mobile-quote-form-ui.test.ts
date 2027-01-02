import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Native browser JS.
import { quoteFormRoute, stepQty, initials, customerCardHtml } from '../../trial-ui/mobile-quote-form.js';

// Hành vi trên trình duyệt (dòng gọn, nút − / +, tấm sửa, thẻ khách) nằm ở scripts/testing/app-shell-behavior.mjs (mục Đ5).

test('Bước 5: chỉ áp cho form báo giá (mới hoặc đang sửa)', () => {
  assert.equal(quoteFormRoute('#/quotes/new'), true);
  assert.equal(quoteFormRoute('#/quotes/abc'), true);
  assert.equal(quoteFormRoute('#/quotes'), false);
  assert.equal(quoteFormRoute('#/quotes/abc/history'), false);
  assert.equal(quoteFormRoute('#/orders/abc'), false);
});

test('Bước 5: nút − / + đổi số lượng 1 đơn vị, không xuống dưới 1', () => {
  assert.equal(stepQty(2, 1), 3);
  assert.equal(stepQty(2, -1), 1);
  assert.equal(stepQty(1, -1), 1);
  assert.equal(stepQty(NaN, 1), 1);
  assert.equal(stepQty(2.5, 1), 3.5);
});

test('Bước 5: chữ tắt của khách bỏ tiền tố công ty', () => {
  assert.equal(initials('CÔNG TY TNHH THƯƠNG MẠI DỊCH VỤ QUÀ TẶNG PHƯỚC ĐỨC'), 'QT');
  assert.equal(initials('Công ty CP Thương mại Hoà Phát'), 'HP');
  assert.equal(initials('Chị Lan'), 'CL');
  assert.equal(initials(''), '?');
});

test('Bước 5: thẻ khách thoát ký tự và ghi người liên hệ · điện thoại', () => {
  const html = customerCardHtml({ customer: '<A&B>', contact: 'Anh Minh', phone: '0903123218' });
  assert.match(html, /&lt;A&amp;B&gt;/);
  assert.doesNotMatch(html, /<A&B>/);
  assert.match(html, /Anh Minh · 0903123218 · bấm để đổi khách/);
  assert.match(customerCardHtml({ customer: 'X', contact: '', phone: '' }), /<small>bấm để đổi khách<\/small>/);
});
