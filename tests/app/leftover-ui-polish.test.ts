import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (name: string) => readFileSync(new URL(`../../trial-ui/${name}`, import.meta.url), 'utf8');

test('Trang chủ & trình soạn báo giá trên điện thoại: chữ nút 14px, vùng bấm 44px', () => {
  const home = read('home.css'), m = home.slice(home.indexOf('Điện thoại (đợt H)'));
  assert.match(m, /#view-home \.home-group nav a \{ min-height:44px;align-items:center;font-size:14px; \}/);
  assert.match(m, /\.link-btn,#view-home \.home-section-head>a \{[^}]*min-height:44px;min-width:44px;font-size:14px;/);
  assert.match(m, /#view-home \.home-kpi \{ font-size:14px; \}/);
  const css = read('style.css');
  for (const rule of ['#view-editor .type-pick button { min-height: 44px; padding: 6px; font-size: 14px; }', "#view-editor [data-quote-panel='products'] > .card-title-row .btn { min-height: 44px; padding: 7px 9px; font-size: 14px; }", '#view-editor .mobile-savebar .btn { min-width: 72px; min-height: 44px; padding: 6px 9px; font-size: 14px; }', '#view-editor .editor .quote-actions .btn.primary { min-height: 44px; padding: 7px 10px; font-size: 14px; }'])
    assert.ok(css.includes(rule), rule);
  assert.match(css, /#view-editor \.quote-mobile-steps button \{ min-height: 44px;/);
});

test('popup Barcode và Chụp báo giá có nút × đóng; popup nhỏ cùng khuôn tiêu đề / chân', () => {
  assert.match(read('barcode-import.js'), /head\.append\(el\('h2', 'Cập nhật barcode từ file'\), x\);/);
  const cap = read('mobile-quote-capture.js');
  assert.match(cap, /x\.setAttribute\('aria-label','Đóng'\);x\.textContent='×';x\.onclick=\(\)=>dialog\.close\(\)/);
  assert.match(cap, /dialog\.append\(head,hint,gallery,error,footer\)/);
  const dl = read('dialog-layout.css');
  assert.match(dl, /\.pur-mode-head h2, \.crm-filter-sheet \.crm-sheet-head h2 \{ color:var\(--brand-navy\); \}/);
  assert.match(dl, /dialog\.ww-dialog \.modal-foot, \.ww-assignment-dialog \.ww-assignment-foot \{ justify-content:flex-end; \}/);
  assert.match(read('contract-liquidation.js'), /foot\.append\(button\('Đóng',close,'btn secondary'\)\)/);
});

test('ô chỉ có placeholder đã có aria-label', () => {
  assert.match(read('index.html'), /<textarea name="notes"[^>]*aria-label="Ghi chú báo giá"/);
  assert.match(read('ai-help.js'), /placeholder="Hỏi cách làm hoặc dán thông báo lỗi…" aria-label="Câu hỏi"/);
  assert.match(read('suppliers.js'), /status\.setAttribute\('aria-label', 'Trạng thái nhà cung cấp'\)/);
});

test('chữ hiển thị dùng "Xoá" (không còn "Xóa") ngoài POS', () => {
  const dir = new URL('../../trial-ui/', import.meta.url);
  for (const f of readdirSync(dir).filter(f => /\.(js|html)$/.test(f) && !f.startsWith('pos')))
    assert.doesNotMatch(readFileSync(new URL(f, dir), 'utf8'), /Xóa/, f);
});
