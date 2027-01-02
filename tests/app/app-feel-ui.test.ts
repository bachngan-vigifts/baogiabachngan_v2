import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-expect-error Native browser JS.
import { pullDistance, gestureAxis, shouldCloseSheet, PULL_TRIGGER, BACK_TRIGGER, SHEET_TRIGGER } from '../../trial-ui/app-feel.js';
// @ts-expect-error Native browser JS.
import { cardParts, isIos } from '../../trial-ui/app-install.js';

// Cử chỉ trên trình duyệt (kéo tải lại, vuốt mép quay lại, kéo bảng trượt, thẻ Trang chủ) nằm ở scripts/testing/app-shell-behavior.mjs (mục Đ7).

test('Bước 7: kéo tải lại nặng tay dần, tối đa 110px, không âm', () => {
  assert.equal(pullDistance(-20), 0);
  assert.equal(pullDistance(0), 0);
  assert.equal(pullDistance(100), 50);
  assert.equal(pullDistance(1000), 110);
  assert.ok(pullDistance(PULL_TRIGGER * 2) >= PULL_TRIGGER, 'kéo gấp đôi ngưỡng là đủ tải lại');
});

test('Bước 7: chỉ nhận cử chỉ khi đã rõ phương (dọc / ngang)', () => {
  assert.equal(gestureAxis(3, 4), '');
  assert.equal(gestureAxis(40, 5), 'x');
  assert.equal(gestureAxis(4, 40), 'y');
  assert.equal(gestureAxis(20, 20), '', 'chéo thì không nhận, để trang cuộn như thường');
  assert.equal(gestureAxis(-40, 2), 'x');
});

test('Bước 7: đóng bảng trượt khi kéo đủ xa hoặc vuốt nhanh', () => {
  assert.equal(shouldCloseSheet(SHEET_TRIGGER, 1000), true);
  assert.equal(shouldCloseSheet(40, 30), true, 'vuốt nhanh 40px trong 30ms');
  assert.equal(shouldCloseSheet(40, 400), false, 'kéo chậm 40px thì trả về');
  assert.equal(shouldCloseSheet(20, 5), false, 'dưới 30px không đóng');
  assert.ok(BACK_TRIGGER >= 80);
});

test('Bước 7: thẻ "Dùng CRM như app" chỉ hiện phần còn thiếu, ẩn 14 ngày sau khi bấm ×', () => {
  const now = Date.UTC(2027, 0, 2);
  assert.equal(cardParts({installed: true, ios: false, canPrompt: false, push: 'off', now}), null, 'đã cài, đã bật: không hiện');
  assert.deepEqual(cardParts({installed: false, ios: false, canPrompt: true, push: 'ask', now}), {install: 'prompt', notify: true});
  assert.deepEqual(cardParts({installed: false, ios: true, canPrompt: false, push: 'off', now}), {install: 'ios', notify: false});
  assert.deepEqual(cardParts({installed: false, ios: false, canPrompt: false, push: 'off', now}), {install: 'android', notify: false});
  assert.deepEqual(cardParts({installed: true, ios: true, canPrompt: false, push: 'ask', now}), {install: null, notify: true});
  assert.equal(cardParts({installed: false, ios: true, canPrompt: false, push: 'ask', hiddenAt: now - 86_400_000, now}), null);
  assert.ok(cardParts({installed: false, ios: true, canPrompt: false, push: 'ask', hiddenAt: now - 15 * 86_400_000, now}));
});

test('Bước 7: nhận ra iPhone, iPad (kể cả iPad báo là máy Mac)', () => {
  assert.equal(isIos({userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5}), true);
  assert.equal(isIos({userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 5}), true);
  assert.equal(isIos({userAgent: 'Mozilla/5.0 (Linux; Android 14)', platform: 'Linux armv8l', maxTouchPoints: 5}), false);
});

test('Bước 7: màn chào iPhone có ảnh cho từng cỡ máy, màu thanh trạng thái theo header trắng trên điện thoại', () => {
  const html = readFileSync(new URL('../../trial-ui/index.html', import.meta.url), 'utf8');
  const splash = [...html.matchAll(/<link rel="apple-touch-startup-image" href="(icons\/splash\/[^"]+)"/g)].map(m => m[1]);
  assert.ok(splash.length >= 8);
  for (const f of splash) readFileSync(new URL('../../trial-ui/' + f, import.meta.url));
  assert.match(html, /<meta name="theme-color" content="#ffffff" media="\(max-width: 850px\)">\s*<meta name="theme-color" content="#152238">/);
  assert.match(html, /<link rel="stylesheet" href="app-feel.css" media="screen">/);
});
