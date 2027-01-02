import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Bước 7b (cách A): tệp nền chỉ lưu vỏ app, lấy mạng trước. Chạy push-sw.js trong vm (tệp nền là script thường, không phải module).
const code = readFileSync(new URL('../../trial-ui/push-sw.js', import.meta.url), 'utf8');
const listeners: Record<string, unknown> = {};
const ctx = vm.createContext({ self: { addEventListener: (t: string, f: unknown) => { listeners[t] = f; }, location: { origin: 'https://crm.example' } }, URL, indexedDB: {} });
vm.runInContext(code, ctx);
const shellKind = vm.runInContext('shellKind', ctx) as (m: string, u: string, mode: string, o: string) => string;
const shellTypeOk = vm.runInContext('shellTypeOk', ctx) as (k: string, u: string, t: string) => boolean;
const pageKey = vm.runInContext('pageKey', ctx) as (u: string) => string;
const O = 'https://crm.example';

test('Bước 7b: tệp nền vẫn nhận thông báo đẩy và có thêm bắt tải file', () => {
  for (const t of ['install', 'activate', 'message', 'push', 'notificationclick', 'fetch']) assert.equal(typeof listeners[t], 'function', t);
});

test('Bước 7b: chỉ lưu vỏ app cùng nguồn (trang, JS, CSS, icon, font), không lưu dữ liệu API', () => {
  assert.equal(shellKind('GET', O + '/index.html', 'navigate', O), 'page');
  assert.equal(shellKind('GET', O + '/app.js?v=abc', 'cors', O), 'asset');
  assert.equal(shellKind('GET', O + '/style.css?v=abc', 'no-cors', O), 'asset');
  assert.equal(shellKind('GET', O + '/icons/icon-192.png', 'no-cors', O), 'asset');
  assert.equal(shellKind('POST', O + '/app.js', 'cors', O), '', 'lệnh ghi không đi qua bộ nhớ đệm');
  assert.equal(shellKind('GET', O + '/api/staff/orders', 'cors', O), '', 'API cùng nguồn (máy thử) không lưu');
  assert.equal(shellKind('GET', 'https://x.supabase.co/functions/v1/staff/orders', 'cors', O), '', 'API máy chủ khác nguồn không lưu');
  assert.equal(shellKind('GET', O + '/push-sw.js', 'same-origin', O), '', 'không lưu chính tệp nền');
  assert.equal(shellKind('GET', O + '/mau-hop-dong.docx', 'cors', O), '', 'file tài liệu không lưu');
  assert.equal(shellKind('GET', O + '/catalog.json', 'cors', O), '', 'dữ liệu JSON không lưu');
});

test('Bước 7b: không bao giờ lưu trang HTML thay cho file JS / CSS (lỗi 05/11/2026)', () => {
  assert.equal(shellTypeOk('asset', O + '/app.js?v=1', 'text/javascript; charset=utf-8'), true);
  assert.equal(shellTypeOk('asset', O + '/app.js?v=1', 'text/html; charset=utf-8'), false);
  assert.equal(shellTypeOk('asset', O + '/style.css?v=1', 'text/css'), true);
  assert.equal(shellTypeOk('asset', O + '/style.css?v=1', 'text/html'), false);
  assert.equal(shellTypeOk('asset', O + '/icons/a.png', 'text/html'), false);
  assert.equal(shellTypeOk('asset', O + '/icons/a.png', 'image/png'), true);
  assert.equal(shellTypeOk('page', O + '/index.html', 'text/html'), true);
  assert.equal(shellTypeOk('page', O + '/index.html', 'application/json'), false);
});

test('Bước 7b: trang lưu theo đường dẫn, "/" và "/index.html" là một', () => {
  assert.equal(pageKey(O + '/'), O + '/index.html');
  assert.equal(pageKey(O + '/index.html?x=1'), O + '/index.html');
  assert.equal(pageKey(O + '/customer.html'), O + '/customer.html');
});

test('Bước 7b: lấy mạng trước, mạng lỗi mới dùng bản lưu; đổi tên bộ nhớ đệm là xoá bản cũ', () => {
  assert.match(code, /const res = await fetch\(req\);[\s\S]*?catch \(err\)[\s\S]*?cache\.match/);
  assert.match(code, /key\.startsWith\('bn-shell-'\) && key !== SHELL_CACHE\) await caches\.delete\(key\)/);
  assert.doesNotMatch(code, /^export /m, 'tệp nền là script thường: không được có export');
});
