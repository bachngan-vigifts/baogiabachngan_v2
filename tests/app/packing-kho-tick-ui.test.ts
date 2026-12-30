import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

test('Kho giữ từng dấu tick qua input rồi change và chỉ cho xác nhận khi đủ ngày và hai dấu tick', () => {
  const source = readFileSync(new URL('../../trial-ui/app.js', import.meta.url), 'utf8');
  const section = (from: string, to: string) => {
    const start = source.indexOf(from), end = source.indexOf(to, start);
    assert.ok(start >= 0 && end > start);
    return source.slice(start, end);
  };
  const field = (id: string, value: string, selector = '') => ({
    id, value, checked: false, validity: {valid: true}, dataset: {line: 's0', qty: '2'},
    matches: (s: string) => s.split(',').some(part => {
      const key = part.trim().replace('#packing-body ', '');
      return key === '#' + id || key === selector || (key === '.carton-check input' && !selector);
    }),
    closest: () => ({classList: {toggle() {}}, querySelector: () => ({})}), setAttribute() {},
  });
  const count = field('carton-count-ok', ''), date = field('carton-date-ok', '');
  const total = field('carton-total', '1'), pack = field('packing-date', '2026-12-26');
  const printed = field('printed', '2026-12-24', '.carton-date'), qty = field('qty', '2', '.pick-count');
  const btn = {disabled: true, textContent: 'Xác nhận', dataset: {}, closest: () => ({})};
  const fields = new Map([count,date,total,pack].map(f => [f.id,f]));
  const elements = {'slip-confirm': btn, 'pick-progress': {classList: {toggle() {}}}, 'slip-confirm-hint': {}};
  type Handler = (event: {target: typeof count}) => void;
  const handlers: Record<string, Handler[]> = {};
  // Chạy cả hàm kiểm tra và vẽ lại thật để phát hiện việc đổi dấu tick giữa hai sự kiện.
  runInNewContext(section('function readCartons()', '/** Thanh tiến độ') +
    section("for (const type of ['input','change']) document.addEventListener(type", '// Quét mã ở bước Lấy hàng'), {
    document: {
      addEventListener: (type: string, fn: Handler) => (handlers[type] ??= []).push(fn),
      getElementById: (id: keyof typeof elements) => elements[id] ?? fields.get(id),
      querySelector: (s: string) => s === '#packing-body.kho-compact',
    },
    $: (s: string) => fields.get(s.slice(s.lastIndexOf('#') + 1)),
    $$: (s: string) => s === '.pick-count' ? [qty] : [printed],
    slipDraft: {photos: ['fixture'], saving: false}, activeSlip: () => true,
    fmtNum: String, packingToday: () => '2026-12-27', drawSlipSteps() {},
  });
  function edit(target: typeof count, checkedCount: boolean, checkedDate: boolean, enabled = false) {
    for (const type of ['input','change']) {
      assert.ok(handlers[type]?.length);
      for (const fn of handlers[type]!) fn({target});
      assert.deepEqual([count.checked,date.checked,!btn.disabled], [checkedCount,checkedDate,enabled], target.id + ' ' + type);
    }
  }
  count.checked = true; edit(count,true,false);
  date.checked = true; edit(date,true,true,true);
  count.checked = false; edit(count,false,true);
  date.checked = false; edit(date,false,false);
  date.checked = true; edit(date,false,true);
  count.checked = true; edit(count,true,true,true);
  qty.value = '1'; edit(qty,false,true);
  count.checked = true; edit(count,true,true,true);
  total.value = '2'; edit(total,false,true);
  count.checked = true; edit(count,true,true,true);
  for (const f of [printed, pack]) {
    f.value = ''; edit(f,true,false);
    date.checked = true; edit(date,true,true);
    f.value = '2026-12-25'; edit(f,true,false);
    date.checked = true; edit(date,true,true,true);
  }
});
