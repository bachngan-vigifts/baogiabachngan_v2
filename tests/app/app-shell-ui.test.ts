import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error Native browser JS.
import { dateFace, datePlaceholder, isAppleTouch, dateFaceAllowed } from '../../trial-ui/app-shell.js';
// @ts-expect-error Native browser JS.
import { slotMemory } from '../../trial-ui/mobile-design.js';

// Hành vi trên trình duyệt thật (vùng bấm, chiều cao thẻ, dải mất mạng, ô ngày, nhớ màn, ngắt chữ, hiệu năng)
// nằm ở scripts/testing/app-shell-behavior.mjs. Ở đây chỉ thử các hàm thuần mà file đó dựa vào.

test('ô ngày / ô tháng: chữ hiện theo dd/mm/yyyy và mm/yyyy, giá trị lạ thì không đoán', () => {
  assert.equal(dateFace('date', '2027-01-03'), '03/01/2027');
  assert.equal(dateFace('month', '2027-01'), '01/2027');
  assert.equal(dateFace('date', ''), '');
  assert.equal(dateFace('date', '2027-1-3'), '');
  assert.equal(dateFace('month', '2027-01-03'), '');
  assert.equal(datePlaceholder('date'), 'ngày/tháng/năm');
  assert.equal(datePlaceholder('month'), 'tháng/năm');
});

test('ô ngày: không bật lớp chữ vẽ trên Safari iPhone/iPad hoặc trình duyệt không có ::-webkit-datetime-edit', () => {
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1';
  const ipadDesktopUa = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15';
  const android = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36';
  assert.equal(isAppleTouch(iphone), true);
  assert.equal(isAppleTouch(ipadDesktopUa, 5), true, 'iPad báo UA Macintosh nhưng có cảm ứng');
  assert.equal(isAppleTouch(ipadDesktopUa, 0), false, 'Mac thật');
  assert.equal(dateFaceAllowed({ supportsDatetimeEdit: true, ua: iphone, maxTouchPoints: 5 }), false);
  assert.equal(dateFaceAllowed({ supportsDatetimeEdit: true, ua: ipadDesktopUa, maxTouchPoints: 5 }), false);
  assert.equal(dateFaceAllowed({ supportsDatetimeEdit: false, ua: android, maxTouchPoints: 5 }), false);
  assert.equal(dateFaceAllowed({ supportsDatetimeEdit: true, ua: android, maxTouchPoints: 5 }), true);
});

test('thanh dưới: chỉ nhớ màn xem được, không nhớ form tạo/sửa, nháp, màn lỗi', () => {
  assert.equal(slotMemory('#/orders/abc'), 'keep');
  assert.equal(slotMemory('#/orders?status=open'), 'keep');
  assert.equal(slotMemory('#/quotes/new'), 'skip');
  assert.equal(slotMemory('#/orders/abc/edit'), 'skip');
  assert.equal(slotMemory('#/quotes?draft=1'), 'skip');
  assert.equal(slotMemory('#/quotes/abc', { viewId: 'view-editor' }), 'skip');
  assert.equal(slotMemory('#/orders/abc', { formMode: true }), 'skip');
  assert.equal(slotMemory('', {}), 'skip');
  assert.equal(slotMemory('#/orders/abc', { text: 'Không tìm thấy đơn này' }), 'forget');
  assert.equal(slotMemory('#/orders/abc', { text: 'Bạn không có quyền xem' }), 'forget');
  assert.equal(slotMemory('#/orders', { text: 'Không tìm thấy đơn phù hợp' }), 'keep', 'danh sách lọc không ra vẫn là màn hợp lệ');
});
