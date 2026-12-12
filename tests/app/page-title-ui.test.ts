import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (name: string) => readFileSync(new URL('../../trial-ui/' + name, import.meta.url), 'utf8');

test('Chi tiết đơn: số đơn ở tiêu đề không bị co cắt, hàng nút xuống dòng dưới', () => {
  const css = read('style.css');
  assert.match(css, /#view-order \.editor-title \{ flex: 1 1 auto; flex-wrap: wrap;/);
  assert.match(css, /#view-order \.editor-title h1 \{ flex: 0 1 auto; min-width: 0; \}/);
});

test('Điện thoại: khối tiêu đề đầu trang lấy bề ngang theo nội dung (không flex-basis 0 ép thành cột hẹp)', () => {
  for (const file of ['mobile-design.css', 'mobile-actions.css']) {
    const rule = read(file).match(/\.page-head > div:first-child:not\(:has\(> \.mobile-action-list\)\) \{([^}]*)\}/);
    assert.ok(rule, file);
    assert.match(rule[1] ?? "", /flex: ?1 1 auto/, file);
  }
});
