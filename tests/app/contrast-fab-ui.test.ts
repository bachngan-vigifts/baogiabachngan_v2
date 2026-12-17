import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (name: string) => readFileSync(new URL(`../../trial-ui/${name}`, import.meta.url), 'utf8');
const lum = (hex: string) => {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const ratio = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

test('chữ phụ (--muted) đạt AA 4,5:1 trên các nền xám nhạt của pill, bảng phân quyền, nút chọn', () => {
  const muted = read('visual-theme.css').match(/--muted:\s*(#[0-9a-f]{6})/i)?.[1];
  assert.ok(muted);
  for (const bg of ['#ffffff', '#f1f3f6', '#f1f2f4', '#f3f5f7', '#e9edf3', '#edf2f8', '#fff6ed', '#eefaf5']) {
    assert.ok(ratio(muted, bg) >= 4.5, `${muted} trên ${bg}: ${ratio(muted, bg).toFixed(2)}`);
  }
  const css = read('style.css');
  for (const rule of [/\.eyebrow \{[^}]*color: var\(--muted\)/, /\.pill\.off \{[^}]*color: var\(--muted\)/, /\.pill\.muted \{[^}]*color: var\(--muted\)/]) assert.match(css, rule);
  assert.match(css, /\.type-pick button\[aria-checked="true"\] small \{ color: #fff; \}/); // "Có phí in" trên nền xanh: 5,7:1
});

test('cuối trang chừa đủ chỗ cho nút chat / nhắc việc nổi; trên điện thoại nút nhắc việc lùi xuống khi cuộn', () => {
  const css = read('style.css');
  const h = Number(css.match(/body:has\(:is\(\.chat-launcher,\.reminder-launcher\):not\(\[hidden\]\)\) \.main::after\{[^}]*height:(\d+)px/)?.[1]);
  assert.ok(h >= 56 + 22 + 8, `khoảng đệm ${h}px phải ≥ nút 56px + cách đáy 22px + khe`);
  assert.match(css, /body\.chat-fab-tucked \.reminder-launcher \{[^}]*pointer-events:none/);
});

test('mọi khổ màn hình: 2 nút nổi ẩn khi cuộn xuống, không chỉ trên điện thoại; tôn trọng giảm chuyển động', () => {
  const css = read('style.css'), js = read('mobile-chat-fab.js');
  assert.doesNotMatch(js, /max-width: 850px/, 'cơ chế không còn giới hạn ở điện thoại');
  assert.match(js, /addEventListener\('scroll',onScroll,\{capture:true,passive:true\}\)/);
  assert.match(js, /requestAnimationFrame/);
  assert.match(js, /inert=tucked/);
  assert.match(js, /dialog\[open\]/, 'không ẩn khi hộp nhắc việc / khung chat đang mở');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^\n]*chat-fab-tucked[^\n]*transform:none/);
  // @ts-ignore Browser module, pure helper only.
  return import('../../trial-ui/mobile-chat-fab.js').then(({ chatFabDirection }) => {
    const page = { top: 0, bottom: 2000 };
    assert.equal(chatFabDirection(0, 60, page), 'show', 'chưa quá 80px: vẫn hiện');
    assert.equal(chatFabDirection(60, 120, page), 'hide', 'cuộn xuống quá 80px: ẩn');
  });
});
