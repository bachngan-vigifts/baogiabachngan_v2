import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

const source=readFileSync(new URL('../../trial-ui/app.js',import.meta.url),'utf8');
const route=source.slice(source.indexOf('function route() {'),source.indexOf('const go = hash =>'));
const loadAll=source.slice(source.indexOf('async function loadAll() {'),source.indexOf('async function loadAll() {')+2500);

test('vào trang danh sách Báo giá luôn tải danh sách (như Đơn hàng / HĐKT), kể cả khi mở app ở Trang chủ', () => {
  assert.match(route, /if \(view === 'quotes'\) loadQuotes\(\);/);
  assert.match(route, /if \(view === 'orders'\) loadOrders\(\);/);
  // Trang chủ không tải sẵn báo giá: route() là nơi duy nhất bảo đảm danh sách được tải.
  assert.match(loadAll, /#\/home[\s\S]*?return;/);
});
test('mở app thẳng vào Báo giá không tải danh sách hai lần (route đã tải)', () => {
  assert.match(loadAll, /can\('page\.quotes'\) && page !== 'quotes' && later\(\[\], loadQuotes\)/);
});
test('nhịp làm mới chỉ so dữ liệu trang đang xem, không đọc thêm cả 3 danh sách báo giá / đơn / HĐKT', () => {
  const setup=source.slice(source.indexOf('var dataRefresh = setupDataRefresh({'),source.indexOf('var homeNotifications'));
  assert.doesNotMatch(setup, /'\/quotes'|'\/orders'|'\/contracts'/);
  const refresh=source.slice(source.indexOf('async function refreshData() {'),source.indexOf('async function refreshData() {')+900);
  assert.match(refresh, /const jobs = \[approvalView\(\)\.refresh\(\), loadBadges\(\)\];/);
  assert.match(refresh, /if \(page === 'quotes' && !id\) jobs\.push\(loadQuotes\(\)\);/);
});
