import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (name: string) => readFileSync(new URL(`../../trial-ui/${name}`, import.meta.url), 'utf8');

test('điện thoại: nút / tab ngoài bảng chữ 14px, vùng bấm 44px (rà lại đợt E)', () => {
  const css = read('control-sizes.css');
  const mobile = css.slice(css.indexOf('Rà lại đợt E'));
  assert.match(mobile, /@media \(max-width: 850px\)/);
  assert.match(mobile, /:is\(\.btn, \.chip, \.crm-filter-trigger, \.buy-filter-toggle\):not\(table \*, \.task-row \*\) \{ font-size: 14px; \}/);
  assert.match(mobile, /#view-editor \.quote-actions \.btn[^{]*\{ font-size: 14px; \}/);
  for (const sel of ['.chip', '.care-tabs > button', '.crm-filter-trigger', '.progress-quick-actions > .btn', '#order-payments li .btn', '.dc-tools > .btn']) assert.ok(mobile.includes(sel), sel);
  assert.match(mobile, /details > summary[^{]*\{[^}]*min-height: 44px/);
  assert.match(mobile, /\.perm-hit \{ min-width: 44px; min-height: 44px; \}/);
  assert.match(mobile, /#view-payroll \.pr-quick-value[^{]*\{[^}]*height: 44px/);
});

test('ô tick Phân quyền / Kho bán bọc trong nhãn để bấm cả ô; ngăn kéo NCC: × 44px, ô số có nhãn', () => {
  assert.match(read('permissions.js'), /const hit = el\('label', 'perm-hit'\); hit\.append\(box\); td\.append\(hit\);/);
  assert.equal(read('stock-ops.js').match(/el\('label', 'perm-hit'\)/g)?.length, 2);
  assert.match(read('dialog-layout.css'), /\.sup-drawer-head > \.pur-head-tools > \.icon-btn \{ width:44px;/);
  const pur = read('purchases.js');
  assert.match(pur, /want\.setAttribute\('aria-label', 'Số lượng đặt ' \+ r\.sku\)/);
  assert.match(pur, /i\.setAttribute\('aria-label', 'Số lượng ' \+ r\.sku/);
});
