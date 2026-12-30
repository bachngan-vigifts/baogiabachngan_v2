import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// Kho tick ô "Tôi xác nhận đã đếm đủ số thùng…": trình duyệt bắn 'input' rồi mới 'change'.
// Nếu 'input' vẽ lại màn hình trước, ô bị bỏ tick ngay và kho không tick được.
test('ô tick gộp của Kho giữ được dấu tick sau sự kiện input rồi change', () => {
  const source = readFileSync(new URL('../../trial-ui/app.js', import.meta.url), 'utf8');
  const listeners: Record<string, ((e: unknown) => void)[]> = {input: [], change: []};
  const boxes: Record<string, {id: string; checked: boolean; matches: (s: string) => boolean}> = {};
  for (const id of ['carton-all-ok', 'carton-count-ok', 'carton-date-ok'])
    boxes[id] = {id, checked: false, matches: (s: string) => s.includes('.carton-check input')};
  const drawSlipGate = () => { boxes['carton-all-ok']!.checked = boxes['carton-count-ok']!.checked && boxes['carton-date-ok']!.checked; };
  const start = source.indexOf("document.addEventListener('change', e => {\n  if (e.target.id !== 'carton-all-ok'");
  const end = source.indexOf('// Quét mã ở bước Lấy hàng');
  assert.ok(start > 0 && end > start);
  runInNewContext(source.slice(start, end), {
    document: {addEventListener: (type: string, fn: (e: unknown) => void) => (listeners[type] ??= []).push(fn), getElementById: (id: string) => boxes[id]},
    $: (s: string) => boxes[s.replace(/^.*#/, '')], $$: () => [], activeSlip: () => true, slipDraft: {}, drawSlipGate, toast: () => {}, Event: class {},
  });
  const box = boxes['carton-all-ok']!;
  box.checked = true; // người dùng bấm vào ô
  for (const type of ['input', 'change']) for (const fn of listeners[type] ?? []) fn({target: box});
  assert.equal(box.checked, true);
  assert.equal(boxes['carton-count-ok']!.checked, true);
  assert.equal(boxes['carton-date-ok']!.checked, true);
  box.checked = false; // bỏ tick
  for (const type of ['input', 'change']) for (const fn of listeners[type] ?? []) fn({target: box});
  assert.equal(boxes['carton-count-ok']!.checked, false);
  assert.equal(boxes['carton-date-ok']!.checked, false);
});
