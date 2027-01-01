import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-expect-error Native browser JS.
import { dateFace } from '../../trial-ui/app-shell.js';

const read = (name: string) => readFileSync(new URL(`../../trial-ui/${name}`, import.meta.url), 'utf8');

test('Đợt 1 khung app: ô ngày / ô tháng hiện ngày/tháng/năm dù máy đặt ngôn ngữ nào', () => {
  assert.equal(dateFace('date', '2027-01-03'), '03/01/2027');
  assert.equal(dateFace('month', '2027-01'), '01/2027');
  assert.equal(dateFace('date', ''), '');
  assert.equal(dateFace('date', '2027-1-3'), '', 'giá trị lạ thì hiện chữ gợi ý, không đoán');
  const js = read('app-shell.js');
  // Ô gốc giữ nguyên: value vẫn là yyyy-mm-dd, chữ hiển thị chỉ vẽ làm nền.
  assert.match(js, /set\(v\) \{ VALUE\.set\.call\(this, v\); paint\(this\); \}/);
  assert.match(js, /skip = n => !!n\.closest\('#view-pos,\.pos-modal'\)/, 'POS giữ mẫu riêng');
});

test('Đợt 1 khung app: quy chuẩn chung chỉ cho điện thoại, nạp sau mobile-shell.css', () => {
  const html = read('index.html'), css = read('app-shell.css');
  const sheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m => m[1] ?? '');
  assert.equal(sheets.at(-1), 'app-shell.css');
  assert.ok(sheets.indexOf('mobile-shell.css') === sheets.length - 2);
  assert.match(html, /href="app-shell\.css" media="screen"/);
  assert.match(css, /^@media screen and \(max-width: 850px\) \{\n  :root \{ --ctl-h: 48px;/m, 'ô nhập 48px trên điện thoại');
  assert.match(css, /min-height: 48px; font-size: 16px; border-radius: var\(--app-radius-field\)/);
  assert.match(css, /width: 22px; height: 22px;/, 'ô tick 22px');
  assert.match(css, /min-height: var\(--app-tap\);\n  \}/, 'vùng bấm 44px');
  assert.doesNotMatch(css.split('/* Chỉ nút hình')[0] ?? '', /min-width: var\(--app-tap\)/, 'không đặt min-width cho nút chữ (nút co nhỏ hơn chữ trong hàng flex)');
  assert.match(css, /not\(table \*, #view-pos \*/, 'không đụng ô trong bảng và POS');
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(read('mobile-actions-init.js'), /installAppShell\(\);/);
});

test('Đợt 1 khung app: mỗi ô chân trang nhớ màn cuối đã xem trong phiên', () => {
  const js = read('mobile-design.js');
  assert.match(js, /rememberSlotRoute\(current\);/);
  assert.match(js, /b\.onclick=\(\)=>\{const last=lastSlotRoute\(g\);if\(last\)\{location\.hash=last;return;\}openGroup\(g\);\};/);
  // Bấm lại ô đang mở thì vẫn mở bảng chọn trang như cũ; chỉ nhớ màn thuộc đúng ô đó.
  assert.match(js, /footerSlotFor\(footerSlots,navKeyForHash\(location\.hash\)\)===g\.key\)return ''/);
  assert.match(js, /g\.items\.includes\(navKeyForHash\(last\)\)\?last:''/);
});
