import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ui = readFileSync('trial-ui/purchase-sapo-reconcile.js', 'utf8'), page = readFileSync('trial-ui/purchases.js', 'utf8');

test('Tự đối soát với Sapo: chỉ Manager thấy; mở là xem trước, bấm mới ghi; lượt sau gửi offset', () => {
  assert.match(page, /label: 'Tự đối soát với Sapo'[^\n]*hidden: !o\?\.isManager \|\| isKho/);
  assert.match(ui, /\n  go\(true\);\n/, 'mở hộp thoại chạy xem trước (dryRun)');
  assert.match(ui, /'\/supplier-receipts\/sapo-auto-reconcile', 'POST', \{ dryRun, offset \}/);
  assert.match(ui, /offset \+= d\.skipped\.length/);
  assert.doesNotMatch(ui, /innerHTML/, 'dựng DOM bằng textContent');
});
