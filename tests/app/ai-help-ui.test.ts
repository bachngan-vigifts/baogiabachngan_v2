import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (p: string) => readFileSync(new URL('../../trial-ui/' + p, import.meta.url), 'utf8');
const ui = await import(new URL('../../trial-ui/ai-help.js', import.meta.url).href);
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const phone = { width: 390, height: 844, bottomReserve: 62, topReserve: 56 };

test('nút Hỏi AI: kéo luôn nằm trong màn hình, chừa thanh dưới điện thoại', () => {
  assert.deepEqual(ui.clampFab({ x: -100, y: -100 }, phone), { x: 10, y: 66 });
  assert.deepEqual(ui.clampFab({ x: 9999, y: 9999 }, phone), { x: 390 - 52 - 10, y: 844 - 62 - 52 - 10 });
  assert.deepEqual(ui.clampFab({ x: 100, y: 300 }, phone), { x: 100, y: 300 });
});

test('thả nút: nép cạnh gần nhất, nhớ tỉ lệ chiều cao và khôi phục đúng chỗ', () => {
  const left = ui.snapFab({ x: 60, y: 400 }, phone), right = ui.snapFab({ x: 300, y: 400 }, phone);
  assert.equal(left.side, 'left'); assert.equal(right.side, 'right');
  assert.ok(left.ratio > 0 && left.ratio < 1);
  assert.deepEqual(ui.fabPoint(left, phone), { x: 10, y: 400 });
  assert.equal(ui.fabPoint(right, phone).x, 390 - 52 - 10);
  // Xoay ngang / đổi máy: vẫn trong màn hình
  const p = ui.fabPoint({ side: 'right', ratio: 1 }, { width: 800, height: 360, bottomReserve: 62, topReserve: 56 });
  assert.ok(p.y + 52 <= 360 - 62 && p.x + 52 <= 800);
});

test('máy tính: nút nép trái không đè menu bên', () => {
  const desk = { width: 1440, height: 900, bottomReserve: 0, topReserve: 0, leftInset: 240 };
  assert.equal(ui.clampFab({ x: 0, y: 400 }, desk).x, 250);
  assert.equal(ui.snapFab({ x: 300, y: 400 }, desk).side, 'left');
  assert.equal(ui.fabPoint({ side: 'left', ratio: 0.5 }, desk).x, 250);
});

test('vị trí lưu: chỉ nhận dữ liệu hợp lệ', () => {
  const store = (v: string | null) => ({ getItem: () => v });
  assert.deepEqual(ui.readSavedFab(store('{"side":"left","ratio":0.4}')), { side: 'left', ratio: 0.4 });
  assert.deepEqual(ui.readSavedFab(store('{"side":"left","ratio":7}')), { side: 'left', ratio: 1 });
  assert.equal(ui.readSavedFab(store('{"side":"top","ratio":0.4}')), null);
  assert.equal(ui.readSavedFab(store('hỏng')), null);
  assert.equal(ui.readSavedFab(store(null)), null);
});

test('câu trả lời AI được escape, chỉ giữ chữ đậm và xuống dòng', () => {
  assert.equal(ui.formatAnswer('**Bước 1**\n<img src=x onerror=alert(1)>', esc), '<b>Bước 1</b><br>&lt;img src=x onerror=alert(1)&gt;');
});

test('giao diện: nút kéo được trên cảm ứng, bỏ trang/lối tắt Chat cùng AI cũ, link cũ mở khung Hỏi AI', () => {
  const css = read('ai-help.css'), html = read('index.html'), app = read('app.js'), js = read('ai-help.js');
  assert.match(css, /\.ai-help-fab\{[^}]*touch-action:none/);
  assert.match(js, /addEventListener\('pointerdown'/);
  assert.match(js, /DRAG_THRESHOLD/);
  assert.doesNotMatch(html, /data-nav="ai-chat"|id="view-ai-chat"|chat-ai-shortcut|ai-chat\.css/);
  assert.match(html, /<link rel="stylesheet" href="ai-help\.css">/);
  assert.match(app, /import \{ initAiHelp \} from '\.\/ai-help\.js';/);
  assert.match(app, /aiHelpView\(\)\.open\(\); history\.replaceState/);
  assert.doesNotMatch(app, /'ai-chat':'Chat cùng AI'/);
  assert.doesNotMatch(read('chat.js'), /chat-ai-shortcut/);
});

test('khung hỏi đáp không có nút hay lệnh thao tác thay nhân viên', () => {
  const js = read('ai-help.js');
  // Chỉ gọi đúng 2 API hỏi đáp; không gọi API nghiệp vụ nào khác.
  const calls = [...js.matchAll(/api\('([^']+)'/g)].map(m => m[1]);
  assert.deepEqual([...new Set(calls)], ['/ai-chat/questions']);
});
