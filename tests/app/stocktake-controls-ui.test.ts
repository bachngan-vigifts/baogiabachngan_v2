import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (name: string) => readFileSync(new URL(`../../trial-ui/${name}`, import.meta.url), 'utf8');

test('Kiểm kho: nút / ô / popup theo chuẩn chung (42px máy tính, 44px điện thoại, chữ 14px, bo 6px, token màu)', () => {
  const css = read('stocktake-workspace.css');
  const sync = css.slice(css.indexOf('Đồng bộ chuẩn chung (đợt G)'));
  assert.ok(sync.length > 100);
  assert.match(sync, /--st-blue:var\(--blue\);--st-border:var\(--line-strong\)/);
  assert.match(sync, /min-height:42px;border-radius:var\(--radius-sm\);border-color:var\(--line-strong\);background:var\(--surface\);color:var\(--ink\);font-size:14px;/);
  assert.match(sync, /\.st-blue:is\(\.st-button,\.st-icon\)[^{]*\{background:var\(--blue\);border-color:var\(--blue\);color:#fff;\}/);
  const mobile = sync.slice(sync.indexOf('@media(max-width:850px)'));
  assert.match(mobile, /min-height:44px;font-size:14px;/);
  assert.match(mobile, /\.modal-head>\.st-icon[^{]*\{width:44px;height:44px;/);
  assert.match(mobile, /input,#view-stocktake textarea \{font-size:16px;\}/);
});

test('Kiểm kho: chữ hiển thị dùng "Huỷ"', () => {
  for (const f of ['stocktake-workspace.js', 'stocktake-view-data.js']) assert.doesNotMatch(read(f), /[Hh]ủy/, f);
});
