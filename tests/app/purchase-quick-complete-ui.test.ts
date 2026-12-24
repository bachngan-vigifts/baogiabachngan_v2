// NÚT "HOÀN THÀNH NHANH" ĐƠN MUA NCC (Anh Thái 03/12/2026): Manager bấm một lần → duyệt giá → ghi nhận NCC xác nhận → nhận đủ hàng vào kho.
// Không ghi thanh toán. Mỗi bước gọi đúng API thường; bước lỗi thì dừng và báo rõ, không chạy tiếp.
import {test} from 'node:test';
import assert from 'node:assert/strict';

class El {
  children: El[] = []; className = ''; textContent = ''; value = ''; type = ''; checked = false; disabled = false; required = false; selected = false;
  dataset: Record<string, string> = {}; attrs: Record<string, string> = {}; events: Record<string, Function> = {}; onclick: Function | null = null; maxLength = 0; max = '';
  constructor(public tag: string) {}
  append(...xs: El[]) { this.children.push(...xs); if (this.tag === 'select') for (const x of xs) if (x.selected) this.value = x.value; }
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  addEventListener(k: string, fn: Function) { this.events[k] = fn; }
  showModal() {} close() { this.events.close?.(); } remove() {} focus() {}
}
const made: El[] = [];
(globalThis as any).document = { createElement: (t: string) => { const e = new El(t); made.push(e); return e; }, body: { append() {} } };
(globalThis as any).sessionStorage = { getItem: () => null, setItem() {} };
const modulePath = '../../trial-ui/purchase-quick-complete.js'; // JS thuần của giao diện, không có khai báo kiểu
const ui: any = await import(modulePath);

const line = (id: string, sku: string, missing: number, price: number | null = 100) => ({id, sku, missing, price, taxRate: 8, purchaseDiscount: 0});
const order = (over: Record<string, unknown> = {}) => ({id: 'po1', ticketNumber: 'DMH_1', revision: 1, state: 'draft', confirmedAt: null, supplier: {name: 'NCC Lock'}, internalNo: '',
  receivingWarehouseId: 'w1', progress: {missing: 5}, lines: [line('l1', 'A', 3), line('l2', 'B', 2)], ...over});

async function run(v: any, fail?: string, physicalCheck = true) {
  made.length = 0;
  const calls: [string, string, any][] = [];
  const api = async (path: string, method: string, body: any) => {
    calls.push([path, method, body]);
    const step = path.split('/').pop()!;
    if (step === fail) throw new Error('Máy chủ từ chối');
    if (step === 'approve') return {...v, state: 'awaiting_confirmation', revision: 2};
    if (step === 'confirm') return {...v, state: 'confirmed', confirmedAt: 'x', revision: 3};
    return {...v, state: 'received', progress: {missing: 0}, revision: 4, receiptId: 'r1'};
  };
  const toasts: string[] = [], done: any[] = [];
  ui.openQuickComplete({api, order: v, warehouses: [{id: 'w0', name: 'Kho khác'}, {id: 'w1', name: 'Kho SR'}], today: () => '2026-12-03', toast: (m: string) => toasts.push(m), onDone: (x: any) => done.push(x)});
  const form = made.find(e => e.tag === 'form')!, error = made.find(e => e.attrs.role === 'alert')!, ok = made.find(e => e.tag === 'button' && e.textContent === 'Hoàn thành')!;
  // Ô "đã kiểm thực tế" (bắt buộc khi có bước nhận hàng).
  const check = made.find(e => e.tag === 'label' && e.className.includes('quick-physical-check'))?.children.find(c => c.type === 'checkbox');
  if (check) check.checked = physicalCheck;
  if (!ok.disabled) await form.events.submit!({preventDefault() {}});
  return {calls, toasts, done, error, ok};
}

test('đơn nháp: duyệt → xác nhận NCC → nhận đủ mọi mã vào kho nhận của đơn; không gọi API thanh toán', async () => {
  const r = await run(order());
  assert.deepEqual(r.calls.map(c => c[0].split('/').pop()), ['approve', 'confirm', 'receipts']);
  assert.ok(!r.calls.some(c => /payments|schedules/.test(c[0])), 'không ghi thanh toán');
  const approve = r.calls[0]![2];
  assert.equal(approve.revision, 1); assert.deepEqual(approve.payment, {deposit: {mode: 'none'}});
  assert.deepEqual(approve.lines, [{lineId: 'l1', price: 100, purchaseDiscount: 0, taxRate: 8}, {lineId: 'l2', price: 100, purchaseDiscount: 0, taxRate: 8}], 'duyệt đúng giá đang có');
  assert.equal(r.calls[1]![2].revision, 2, 'bước sau dùng phiên bản mới');
  const receipt = r.calls[2]![2];
  assert.equal(receipt.warehouse, 'Kho SR', 'mặc định kho nhận của đơn'); assert.equal(receipt.receivedDate, '2026-12-03'); assert.equal(receipt.createSapo, false);
  assert.deepEqual(receipt.lines, [{lineId: 'l1', goodQty: 3, damagedQty: 0, note: ''}, {lineId: 'l2', goodQty: 2, damagedQty: 0, note: ''}]);
  assert.ok(receipt.clientKey.length >= 8, 'có mã chống bấm lặp');
  assert.match(r.toasts[0]!, /chưa ghi thanh toán/); assert.equal(r.done[0].state, 'received');
});

test('đơn đã duyệt / đã xác nhận: chỉ chạy bước còn thiếu; chủ động chọn tạo phiếu Sapo', async () => {
  assert.deepEqual(ui.quickSteps(order({state: 'awaiting_confirmation'})), ['confirm', 'receive']);
  assert.deepEqual(ui.quickSteps(order({state: 'partially_received', confirmedAt: 'x', progress: {missing: 1}})), ['receive']);
  made.length = 0;
  const v = order({state: 'confirmed', confirmedAt: 'x'}), calls: any[] = [];
  ui.openQuickComplete({api: async (p: string, m: string, b: any) => { calls.push([p, b]); return {...v, state: 'received'}; }, order: v, warehouses: [{id: 'w1', name: 'Kho SR'}], today: () => '2026-12-03', toast() {}, onDone() {}});
  const sapo = made.find(e => e.type === 'checkbox')!;
  assert.equal(sapo.checked, false);
  sapo.checked = true;
  made.find(e => e.tag === 'label' && e.className.includes('quick-physical-check'))!.children.find(c => c.type === 'checkbox')!.checked = true;
  await made.find(e => e.tag === 'form')!.events.submit!({preventDefault() {}});
  assert.equal(calls.length, 1); assert.match(calls[0][0], /receipts$/); assert.equal(calls[0][1].createSapo, true);
});

test('thiếu giá mua → không cho chạy; NCC Minh Long thiếu số đơn NCC → báo, không gọi API', async () => {
  const noPrice = await run(order({lines: [line('l1', 'A', 3, null)]}));
  assert.equal(noPrice.ok.disabled, true); assert.equal(noPrice.calls.length, 0);
  const ml = await run(order({supplier: {name: 'Minh Long'}}));
  assert.equal(ml.calls.length, 0); assert.match(ml.error.textContent, /Minh Long/);
});

test('một bước lỗi → dừng ngay, báo bước nào, không chạy bước sau', async () => {
  const r = await run(order(), 'confirm');
  assert.deepEqual(r.calls.map(c => c[0].split('/').pop()), ['approve', 'confirm']);
  assert.match(r.error.textContent, /Dừng ở bước "Ghi nhận NCC đã xác nhận": Máy chủ từ chối/);
  assert.equal(r.toasts.length, 0); assert.deepEqual(r.done, [null], 'tải lại đơn vì bước duyệt đã lưu');
});

test('chỉ Manager, đơn còn hàng phải nhận, chưa huỷ', () => {
  assert.equal(ui.canQuickComplete(order(), true), true);
  assert.equal(ui.canQuickComplete(order(), false), false);
  assert.equal(ui.canQuickComplete(order({state: 'received', progress: {missing: 0}}), true), false);
  assert.equal(ui.canQuickComplete(order({cancelledAt: 'x'}), true), false);
});

test('nhận đủ vào kho bắt buộc tích "đã kiểm thực tế": không tích thì không gọi API nào', async () => {
  const r = await run(order(), undefined, false);
  assert.deepEqual(r.calls, [], 'không duyệt / xác nhận / nhận khi chưa xác nhận kiểm thực tế');
  assert.match(r.error.textContent, /kiểm thực tế/);
});
