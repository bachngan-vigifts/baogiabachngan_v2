import { test } from 'node:test';
import {cancellationAnalytics,advertisingCancellationRisk} from '../../src/modules/sales/domain/pos-order-board.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-ignore browser module uses injected DOM only while rendering
import { buildPosPrint } from '../../trial-ui/pos-print.js';
// @ts-ignore
import { initPos as initPosDirect, isAutoGhnRegister } from '../../trial-ui/pos.js';
// @ts-ignore shared browser presentation helpers
import { cashKindLabel, shiftSummaryRows, shiftCodRows } from '../../trial-ui/pos-report.js';
class Element {
  children: Element[] = [];
  text = '';
  value: any = '';
  hidden = false;
  disabled = false;
  type = '';
  placeholder = '';
  src = '';
  className = '';
  dataset: Record<string, string> = {};
  attributes: Record<string, string> = {};
  style: Record<string, string> = {};
  listeners = new Map<string, Function[]>();
  checked = false;
  open = false;
  classList = { toggle: () => {}, add: () => {}, remove: () => {} };
  constructor(public tag: string) {}
  set textContent(v: string) {
    this.text = String(v);
    this.children = [];
  }
  get firstChild(): Element | null { return this.children[0] ?? null; }
  get textContent(): string {
    return this.text + this.children.map((x) => x.textContent).join('');
  }
  append(...nodes: Element[]) {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes: Element[]) {
    this.children = nodes;
    this.text = '';
  }
  setAttribute(k: string, v: string) {
    this.attributes[k] = v;
    if (k.startsWith('data-')) this.dataset[k.slice(5)] = v;
  }
  addEventListener(k: string, f: Function) {
    this.listeners.set(k, [...(this.listeners.get(k) || []), f]);
  }
  async fire(k: string, event: Record<string, unknown> = {}) {
    for (const f of this.listeners.get(k) || []) await f({ target: this, preventDefault() {}, stopPropagation() {}, ...event });
  }
  querySelectorAll(selector: string): Element[] {
    const all = this.children.flatMap((x) => [x, ...x.querySelectorAll('*')]);
    if (selector === '*') return all;
    return all.filter((x) => selector.split(',').includes(x.tag));
  }
  querySelector(selector: string): Element | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  get lastChild() {
    return this.children.at(-1)!;
  }
  get options() { return this.children; }
  get selectedIndex() { const i = this.children.findIndex(x => x.value === this.value); return i < 0 ? 0 : i; }
  focus() {}
  select() {}
  remove() {}
  showModal() {
    this.open = true;
  }
  close() {
    this.open = false;
  }
}
const doc = {
  hidden: false,
  addEventListener(k: string, f: Function) { this.body.addEventListener(k, f); },
  createElement: (tag: string) => new Element(tag),
  createTextNode: (s: string) => {
    const n = new Element('#text');
    n.text = s;
    return n;
  },
  body: new Element('body'),
};

// Choose a named customer through the real picker for payment scenarios.
let selectingFixtureCustomer = false;
const initPos = (options: any) => initPosDirect({ ...options, api: (path: string, ...args: any[]) => {
  if (selectingFixtureCustomer && path.startsWith('/pos/customers')) return Promise.resolve({canListRetail:true,customers:[{id:'fixture-customer',name:'Nguyễn Khách',phone:'0901234567'}]});
  return options.api(path,...args);
} });
async function selectTestCustomer(root: Element) {
  selectingFixtureCustomer = true;
  try {
    await root.querySelectorAll('button').find(b=>b.className.includes('pos-customer-trigger'))!.fire('click');
    await new Promise(r=>setTimeout(r,0));
    const picker=doc.body.children.at(-1)!, input=picker.querySelectorAll('input')[0]!;
    input.value='fixture-customer'; await input.fire('input'); await new Promise(r=>setTimeout(r,230));
    await picker.querySelectorAll('button').find(b=>b.className==='pos-customer-option')!.fire('click');
    await new Promise(r=>setTimeout(r,230));
  } finally { selectingFixtureCustomer = false; }
}

test('Bán hàng nhanh PC giữ chi tiết dòng trong cột đơn, không áp dụng luật này cho mobile', () => {
  const css = readFileSync('trial-ui/pos.css', 'utf8');
  const start = css.indexOf('/* Desktop: keep long product details');
  const desktop = css.slice(start, css.indexOf('.pos-payment-modal', start));
  assert.match(desktop, /\.pos-line-top\s*\{[\s\S]*grid-template-columns:\s*minmax\(0, 1fr\) max-content 28px/);
  assert.match(desktop, /\.pos-line-top b\s*\{[\s\S]*overflow-wrap:\s*anywhere/);
  assert.match(desktop, /\.pos-line-edit\s*\{[\s\S]*grid-template-columns:\s*minmax\(0, 1fr\)/);
  assert.match(desktop, /\.pos-extra-fees\s*\{[\s\S]*position:\s*relative/);
  assert.doesNotMatch(desktop, /max-width:\s*850px/);
});
const sample = {
  register: { name: 'Cửa hàng' },
  customer: '<script>customer</script>',
  memberName: 'Nhân viên',
  createdAt: '2026-10-18T01:00:00Z',
  orderNo: 'POS_1',
  lines: [
    {
      name: '<img src=x onerror=alert(1)>',
      sku: '001',
      unit: 'cái',
      qty: 2,
      listUnitPrice: 108000,
      listAmount: 216000,
      discountType: 'percent',
      discountValue: 10,
      discountAmount: 21600,
      total: 194400,
    },
  ],
  subtotal: 180000,
  tax: 14400,
  discount: 21600,
  total: 194400,
  method: 'cash',
  tendered: 200000,
  change: 5600,
};
test('Báo cáo POS/K80 dùng nhãn tiếng Việt, phân biệt giá trị đơn và tiền thực thu', () => {
  const report = {
    register: { name: 'Quầy Lock' }, memberName: 'Tên nhân viên',
    shift: { memberId: 'emp-id', openedAt: '2026-10-18T01:00:00Z', openingCash: 200000 },
    bills: { count: 2, revenue: 500000, discount: 0 }, cash: 100000, transfer: 0, expectedCash: 300000,
    manual: ['other_income', 'cash_in', 'petty_expense', 'advance', 'cash_out'].map(kind => ({ kind, direction: 'in', amount: 0 })),
    bookAdjustments: [{ direction: 'out', amount: 50000 }],
    openingCount: { scope: 'partial', count: 3 },
    cod: { receivedInShift: { count: 0, amount: 0 }, receivedFromPrevious: { count: 0, amount: 0 }, pending: { count: 1, amount: 400000 } },
  };
  const text = buildPosPrint(doc, report, 'shift').textContent;
  for (const name of ['Chi vặt', 'Rút két', 'Tạm ứng', 'Nộp két', 'Thu khác', 'Điều chỉnh két']) assert.ok(text.includes(name));
  for (const code of ['petty_expense', 'cash_in', 'cash_out', 'adjustment']) assert.ok(!text.includes(code));
  for (const [label, value] of [...shiftSummaryRows(report), ...shiftCodRows(report)]) {
    assert.ok(text.includes(label)); assert.ok(text.includes(value));
  }
  assert.ok(text.includes('Giá trị đơn đã lập (gồm COD)500.000'));
  assert.ok(text.includes('Tiền mặt thực thu100.000'));
  assert.ok(text.includes('Đã giao, chưa thu (cùng két)1 đơn · 400.000'));
  assert.ok(text.includes('đếm nhanh một phần (3 mã)'));
  assert.equal(cashKindLabel('adjustment'), 'Điều chỉnh két');
});
test('Form mở ca không còn kiểm đếm hoặc gọi API kiểm đếm', async () => {
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  Object.assign(globalThis, { document: doc, window: { addEventListener() {} } });
  try {
    const root = new Element('section'), calls: any[] = [], notices: string[] = [], targets: string[] = [];
    const api = async (path: string, method = 'GET', body?: any) => {
      calls.push({ path, method, body });
      if (path.startsWith('/pos/options')) return {
        registers: [{ id: 'r', name: 'Quầy Lock', pricePolicyId: 'vat', secondPricePolicyId: 'retail' }],
        current: null, shifts: [{ id: 's', memberId: 'internal-id', memberName: 'Tên nhân viên', openedAt: '2026-10-18T01:00:00Z' }],
        templates: [{ id: 'morning', name: 'Ca sáng', startsAt: '08:00', endsAt: '14:00' }], policies: [],
      };
      if (path.startsWith('/pos/catalog')) return { products: [], nextOffset: null };
      if (path.startsWith('/cash')) return { nextOpeningCash: 200000 };
      if (path.startsWith('/pos/opening-counts')) throw Error('Không được gọi API kiểm đếm');
      if (path === '/pos/shifts/open') return { id: 'new' };
      throw Error(path);
    };
    const ui = initPos({ root, api, toast: (s: string) => notices.push(s), user: () => ({ id: 'emp', name: 'NV' }), confirmBox: async () => true, go: (target: string) => targets.push(target) });
    await ui.load();
    await root.querySelectorAll('button').find(b => b.textContent === 'Báo cáo ca')!.fire('click');
    assert.deepEqual(targets, ['#/shift-reports']);
    await root.querySelectorAll('button').find(b => b.textContent === 'Mở ca')!.fire('click');
    const dialog = doc.body.children.at(-1)!;
    assert.ok(!dialog.textContent.includes('Kiểm đếm nhanh'));
    assert.ok(!dialog.querySelectorAll('label').some(e => e.className === 'pos-count-row'));
    assert.ok(!calls.some(c => c.path.startsWith('/pos/opening-counts')));
    const cash = dialog.querySelectorAll('input').find(e => e.placeholder === 'Nhập tổng tiền mặt thực đếm')!;
    assert.equal(cash.value, '');
    assert.notEqual((cash as any).readOnly, true);
    await dialog.querySelectorAll('form')[0]!.fire('submit');
    await new Promise(r => setTimeout(r, 0));
    assert.ok(!calls.some(c => c.path === '/pos/shifts/open'));
    cash.value = '150.000';
    await cash.fire('input');
    assert.match(dialog.textContent, /Vẫn được mở bán/);
    await dialog.querySelectorAll('form')[0]!.fire('submit');
    await new Promise(r => setTimeout(r, 0));
    const sent = calls.find(c => c.path === '/pos/shifts/open');
    assert.ok(sent);
    assert.equal(sent.body.counts, undefined);
    assert.equal(sent.body.openingCash, 150000);
  } finally { Object.assign(globalThis, { document: prevDoc, window: prevWin }); }
});
test('POS mở trang Báo cáo ca thay vì dựng popup hoặc tải chi tiết từng ca', async () => {
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  Object.assign(globalThis, { document: doc, window: { addEventListener() {} } });
  try {
    const root = new Element('section'), targets: string[] = [], calls: string[] = [];
    const api = async (path: string) => {
      calls.push(path);
      if (path.startsWith('/pos/options')) return { registers: [{ id: 'r', name: 'Két Minh Long', pricePolicyId: 'vat' }], current: null,
        shifts: [{ id: 's', memberName: 'Thái Thị Yến', openedAt: '2026-10-18T01:00:00Z', closedAt: null }], templates: [], policies: [] };
      if (path.startsWith('/pos/catalog')) return { products: [], nextOffset: null };
      if (path.startsWith('/pos/orders')) return { registers: [], counts: {}, orders: [] };
      throw Error(path);
    };
    const ui = initPos({ root, api, toast() {}, user: () => ({ id: 'emp', name: 'Thái Thị Yến' }), confirmBox: async () => true,
      go: (target: string) => targets.push(target) });
    await ui.load();
    const dialogsBefore = doc.body.children.length;
    await root.querySelectorAll('button').find(b => b.textContent === 'Báo cáo ca')!.fire('click');
    assert.deepEqual(targets, ['#/shift-reports']);
    assert.equal(doc.body.children.length, dialogsBefore, 'navigation must not create a popup');
    assert.equal(calls.some(path => path.startsWith('/pos/shifts/')), false, 'detail loads only on its report page');
  } finally { Object.assign(globalThis, { document: prevDoc, window: prevWin }); }
});
test('POS chọn quầy mặc định từ server, ưu tiên ca đang mở và đặt lại khi đổi tài khoản', async () => {
  const prevDoc = globalThis.document,
    prevWin = globalThis.window;
  Object.assign(globalThis, {
    document: doc,
    window: { addEventListener() {} },
  });
  try {
    let userId = 'emp',
      defaultRegisterId = 'ml',
      current: any = null;
    const catalogs: string[] = [];
    const api = async (path: string) => {
      if (path.startsWith('/pos/options'))
        return {
          registers: ['lock', 'ml'].map((id) => ({
            id,
            name: id,
            pricePolicyId: 'vat',
            secondPricePolicyId: 'retail',
          })),
          defaultRegisterId,
          current,
          shifts: [],
          templates: [],
          policies: [],
        };
      if (path.startsWith('/pos/catalog')) {
        catalogs.push(path);
        return { products: [], nextOffset: null };
      }
      throw Error(path);
    };
    const ui = initPos({
      api,
      root: new Element('section'),
      toast() {},
      user: () => ({ id: userId, name: 'NV' }),
      confirmBox: async () => true,
      go() {},
    });
    await ui.load();
    assert.match(catalogs.at(-1)!, /registerId=ml/);
    current = { id: 'shift', registerId: 'lock', memberId: 'emp' };
    await ui.load();
    assert.match(catalogs.at(-1)!, /registerId=lock/);
    current = null;
    userId = 'other';
    await ui.load();
    assert.match(catalogs.at(-1)!, /registerId=ml/);
  } finally {
    Object.assign(globalThis, { document: prevDoc, window: prevWin });
  }
});
test('K80: bill tạm không có số chính thức, nhãn rõ ràng và dữ liệu độc hại chỉ là chữ', () => {
  const p = buildPosPrint(doc, { ...sample, temporary: true });
  assert.match(p.textContent, /BILL TẠM TÍNH - CHƯA THANH TOÁN/);
  assert.ok(!p.textContent.includes('POS_1'));
  assert.match(p.textContent, /<script>customer<\/script>/);
  assert.equal(p.querySelectorAll('script,img').length, 0);
  assert.match(p.textContent, /TỔNG THÀNH TIỀN/);
  assert.match(p.textContent, /VAT[\s\S]*TỔNG THANH TOÁN/);
  assert.ok(!p.textContent.includes('Tiền trước thuế (gồm phí)'));
  assert.ok(!p.textContent.includes('TỔNG CỘNG'));
  const separatorIndex = p.children.findIndex((x: Element) => x.className === 'bill-total-separator');
  const totalIndex = p.children.findIndex((x: Element) => x.textContent.includes('TỔNG THÀNH TIỀN'));
  assert.equal(separatorIndex + 1, totalIndex);
  assert.equal(p.children.filter((x: Element) => x.className.includes('strong') && /TỔNG THÀNH TIỀN|VAT|TỔNG THANH TOÁN/.test(x.textContent)).length, 1);
  const paid = buildPosPrint(doc, sample);
  assert.match(paid.textContent, /POS_1/);
  assert.match(paid.textContent, /108\.000 × 2 cái · CK 10%194\.400/, 'giá, số lượng và thành tiền có cột riêng; chiết khấu không mất');
  assert.match(paid.textContent, /Tiền hàng \(1 mã · SL 2\)216\.000 đChiết khấu−21\.600 đ/);
  assert.equal(paid.querySelectorAll('img').length, 0, 'bill đã thu tiền không in QR thanh toán');
  const qr = { url: 'https://img.vietqr.io/image/mb-0000000000-compact2.png?amount=194400', content: 'Thanh toán đơn POS_LOCK_001_18102026', amount: sample.total };
  const unpaid = buildPosPrint(doc, { ...sample, temporary: true, payable: sample.total, qr });
  assert.equal(unpaid.querySelectorAll('img').length, 1, 'bill tạm in QR đúng số tiền');assert.match(unpaid.textContent, /QUÉT MÃ QR THANH TOÁN[\s\S]*194\.400 đ/);
  assert.match(unpaid.textContent, /Nội dung:Thanh toán đơn POS_LOCK_001_18102026/);
  for (const bad of [{ ...qr, amount: sample.total + 1 }, { ...qr, url: 'https://evil.example/qr.png' }, { ...qr, content: '' }])
    assert.equal(buildPosPrint(doc, { ...sample, temporary: true, payable: sample.total, qr: bad }).querySelectorAll('img').length, 0, 'QR sai số tiền / nguồn ảnh lạ / thiếu nội dung thì không in');
  assert.equal(buildPosPrint(doc, { ...sample, qr }).querySelectorAll('img').length, 0, 'bill đã thu tiền bỏ qua QR dù được truyền vào');
  assert.match(paid.textContent, /ĐÃ THU TIỀN/);
  assert.match(paid.textContent, /5.600/);
  const text = readFileSync('trial-ui/pos-print.js', 'utf8');
  assert.match(text, /size:80mm/);
});
test('POS: tìm/quét và giỏ hàng dùng server preview, mặc định giá VAT; không render bằng innerHTML', async () => {
  const prevDoc = globalThis.document,
    prevWin = globalThis.window;
  Object.assign(globalThis, {
    document: doc,
    window: { addEventListener() {} },
  });
  try {
    const root = new Element('section'),
      calls: any[] = [];
    let rejectCheckout: (e: any) => void = () => {};
    const api = async (path: string, method = 'GET', body?: any) => {
      calls.push({ path, method, body });
      if (path.startsWith('/pos/options'))
        return {
          registers: [
            {
              id: 'r',
              name: 'Quầy 1',
              pricePolicyId: 'vat',
              secondPricePolicyId: 'retail',
            },
          ],
          current: { id: 's', registerId: 'r', memberId: 'emp' },
          shifts: [],
          templates: [],
          policies: [
            { id: 'vat', name: 'Giá bán lẻ (+ VAT)' },
            { id: 'retail', name: 'Giá bán lẻ' },
          ],
        };
      if (path.startsWith('/pos/catalog'))
        return {
          products: [
            {
              sku: '001',
              name: 'Ly sứ',
              unit: 'cái',
              price: 108000,
              available: 10,
            },
          ],
          nextOffset: null,
        };
      if (path === '/pos/preview')
        return {
          ...sample,
          lines: [{ ...sample.lines[0], sku: '001' }],
          temporary: true,
        };
      if (path === '/pos/checkout') return new Promise((_, reject) => (rejectCheckout = reject));
      throw Error(path);
    };
    const ui = initPos({
      api,
      root,
      toast() {},
      user: () => ({ id: 'emp', name: 'NV', perms: ['pos.sell'] }),
      confirmBox: async () => true,
      go() {},
    });
    await ui.load();
    assert.match(root.textContent, /Bán hàng nhanh/);
    const filters = root.querySelectorAll('div').find((x) => x.className === 'pos-product-filters')!;
    assert.equal(filters.hidden, true);
    const showFilters = root.querySelectorAll('button').find((x) => x.textContent === 'Xem bộ lọc ▾')!;
    await showFilters.fire('click');
    assert.equal(filters.hidden, false);
    assert.equal(showFilters.textContent, 'Ẩn bộ lọc ▴');
    assert.ok(root.querySelectorAll('button').find((x) => x.textContent === 'Tìm tất cả SP'));
    const product = root.querySelectorAll('button').find((x) => x.className === 'pos-product')!;
    assert.ok(product);
    await product.fire('click');
    assert.equal(product.attributes['aria-pressed'], 'true');
    await new Promise((r) => setTimeout(r, 230));
    const preview = calls.find((x) => x.path === '/pos/preview');
    assert.ok(preview);
    assert.equal(preview.body.pricePolicyId, 'vat');
    assert.deepEqual(preview.body.rows, [{ sku: '001', qty: 1, discountType: 'percent', discountValue: 0 }]);
    assert.equal(preview.body.total, undefined);
    assert.equal(ui.dirty(), true);
    await selectTestCustomer(root);
    await root.querySelectorAll('button').find((x) => x.textContent === 'THANH TOÁN')!.fire('click');
    const payment = doc.body.children.at(-1)!;
    const cash = payment.querySelectorAll('button').find((x) => x.attributes['aria-label'] === 'Đủ tiền')!;
    await cash.fire('click');
    const pay = payment.querySelectorAll('button').find((x) => x.textContent === 'Thu tiền & in bill')!;
    assert.equal(pay.disabled, false);
    const paying = pay.fire('click');
    assert.equal(pay.textContent, 'Đang lưu đơn & in bill…', 'đang gửi thì nút báo đang xử lý');
    assert.equal(pay.disabled, true);
    assert.equal(payment.dataset.busy, '1', 'không đóng được bảng Thanh toán giữa chừng');
    await pay.fire('click');
    assert.equal(calls.filter((x) => x.path === '/pos/checkout').length, 1, 'bấm trùng chỉ gửi một lần');
    rejectCheckout(Object.assign(Error('Hết hàng'), { status: 409 })); await paying;
    assert.equal(pay.textContent, 'Thu tiền & in bill');
    assert.equal(pay.disabled, false);
    assert.equal(payment.dataset.busy, undefined);
    assert.match(payment.textContent,/Hết hàng/);
  } finally {
    Object.assign(globalThis, { document: prevDoc, window: prevWin });
  }
  for (const p of ['trial-ui/pos.js', 'trial-ui/pos-print.js'])
    assert.ok(!/\.innerHTML\s*=|insertAdjacentHTML/.test(readFileSync(p, 'utf8')), p);
});

test('POS Enter: chữ thường chỉ hiện danh sách, không tự thêm vào giỏ; chỉ tự thêm khi máy chủ báo khớp chính xác mã / mã vạch', async () => {
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  Object.assign(globalThis, { document: doc, window: { addEventListener() {} } });
  try {
    const root = new Element('section'), calls: any[] = [], toasts: string[] = [];
    let slowScans = false;
    const api = async (path: string, method = 'GET', body?: any) => {
      calls.push({ path, method, body });
      if (path.startsWith('/pos/options'))
        return { registers: [{ id: 'r', name: 'Quầy 1', pricePolicyId: 'vat', secondPricePolicyId: 'retail' }], current: { id: 's', registerId: 'r', memberId: 'emp' },
          shifts: [], templates: [], policies: [{ id: 'vat', name: 'Giá bán lẻ (+ VAT)' }, { id: 'retail', name: 'Giá bán lẻ' }] };
      if (path.startsWith('/pos/catalog')) {
        const q = new URLSearchParams(path.split('?')[1]).get('q') || '';
        if (slowScans && q) await new Promise(r=>setTimeout(r,q==='8930001'?90:20));
        if(q==='ERR')throw Error('Mất kết nối');
        return { products: [{ sku: '001', name: 'Ly sứ', unit: 'cái', price: 108000, available: q==='OUT'?0:10 }], nextOffset: null, exactSku: ['001','8930001','OUT'].includes(q) ? '001' : null };
      }
      if (path === '/pos/preview') return { ...sample, lines: [{ ...sample.lines[0], sku: '001' }], temporary: true };
      throw Error(path);
    };
    const ui = initPos({ api, root, toast: (m: string) => toasts.push(m), user: () => ({ id: 'emp', name: 'NV', perms: ['pos.sell'] }), confirmBox: async () => true, go() {} });
    await ui.load();
    const input = root.querySelectorAll('input').find(i => i.attributes['aria-label'] === 'Tìm hoặc quét sản phẩm')!;
    const inCart = () => root.querySelectorAll('button').find(x => x.className === 'pos-product')!.attributes['aria-pressed'];
    input.value = 'ly'; await input.fire('keydown', { key: 'Enter' }); await new Promise(r => setTimeout(r, 0));
    assert.equal(inCart(), 'false', 'tìm theo tên ra 1 kết quả vẫn không tự thêm vào giỏ');
    assert.equal(toasts.at(-1), 'Chọn đúng sản phẩm trong danh sách.');
    input.value = '8930001'; await input.fire('keydown', { key: 'Enter' }); await new Promise(r => setTimeout(r, 0));
    assert.equal(inCart(), 'true', 'mã vạch khớp chính xác: tự thêm vào giỏ');
    assert.equal(input.value,'','mã đã thêm không nằm lại trong ô quét');
    slowScans=true;
    // Scanner input events schedule a typed search. Enter must cancel it, and every scan must survive out-of-order replies.
    input.value='8930001';await input.fire('input');await input.fire('keydown',{key:'Enter'});assert.equal(input.value,'');
    input.value='001';await input.fire('input');await input.fire('keydown',{key:'Enter'});assert.equal(input.value,'');
    await new Promise(r=>setTimeout(r,330));
    assert.equal(calls.filter(c=>c.path==='/pos/preview').at(-1).body.rows[0].qty,3,'hai lần quét nhanh đều cộng số lượng');
    input.value='8930001';await input.fire('keydown',{key:'Enter'});input.value='ly';await input.fire('input');
    await new Promise(r=>setTimeout(r,330));assert.equal(input.value,'ly','phản hồi quét cũ không xoá nội dung đang gõ');
    assert.equal(calls.filter(c=>c.path==='/pos/preview').at(-1).body.rows[0].qty,4);
    input.value='OUT';await input.fire('keydown',{key:'Enter'});await new Promise(r=>setTimeout(r,30));assert.equal(input.value,'OUT');assert.match(toasts.at(-1)!,/hết hàng/);
    const outCard=root.querySelectorAll('button').find(x=>x.className==='pos-product')!;assert.equal(outCard.disabled,true,'a previously selected item still cannot be added when stock is zero');await outCard.fire('click');assert.equal(input.value,'OUT','blocked additions do not clear the current search');
    input.value='ERR';await input.fire('keydown',{key:'Enter'});await new Promise(r=>setTimeout(r,30));assert.equal(input.value,'ERR');assert.equal(toasts.at(-1),'Mất kết nối');
  } finally {
    Object.assign(globalThis, { document: prevDoc, window: prevWin });
  }
});

test('POS gõ tìm: máy chủ chưa hiểu skus= (bản cũ / đang triển khai) thì không xoá sản phẩm, chuyển sang tìm theo từ khoá', async () => {
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  Object.assign(globalThis, { document: doc, window: { addEventListener() {} } });
  try {
    const root = new Element('section'), calls: string[] = [];
    const api = async (path: string) => {
      calls.push(path);
      if (path.startsWith('/pos/options'))
        return { registers: [{ id: 'r', name: 'Quầy 1', pricePolicyId: 'vat', secondPricePolicyId: 'retail' }], current: { id: 's', registerId: 'r', memberId: 'emp' },
          shifts: [], templates: [], policies: [{ id: 'vat', name: 'Giá bán lẻ (+ VAT)' }, { id: 'retail', name: 'Giá bán lẻ' }] };
      if (path.startsWith('/pos/catalog')) {
        const p = new URLSearchParams(path.split('?')[1]);
        // Máy chủ cũ bỏ qua skus=: luôn trả mã đầu danh mục theo tên.
        if (p.get('skus')) return { products: [{ sku: 'AAA', name: 'Ấm', unit: 'cái', price: 1, available: 3 }], nextOffset: null };
        return { products: p.get('q') ? [{ sku: 'LY1', name: 'Ly sứ', unit: 'cái', price: 1, available: 4 }] : [], nextOffset: null };
      }
      throw Error(path);
    };
    const ui = initPos({ api, root, toast() {}, user: () => ({ id: 'emp', name: 'NV', perms: ['pos.sell'] }), confirmBox: async () => true, go() {},
      localSearch: (q: string) => q ? [{ sku: 'LY1', name: 'Ly sứ', unit: 'cái', price: 1 }] : [] });
    await ui.load();
    const input = root.querySelectorAll('input').find(i => i.attributes['aria-label'] === 'Tìm hoặc quét sản phẩm')!;
    input.value = 'ly'; await input.fire('input'); await new Promise(r => setTimeout(r, 120));
    const names = root.querySelectorAll('b').filter(x => x.className === 'pos-product-name').map(x => x.textContent);
    assert.deepEqual(names, ['Ly sứ'], 'vẫn hiện sản phẩm tìm được, không biến mất');
    assert.ok(calls.some(c => c.includes('&q=ly')), 'đã chuyển sang tìm theo từ khoá');
  } finally {
    Object.assign(globalThis, { document: prevDoc, window: prevWin });
  }
});

test('Bán hàng nhanh có bảng đơn theo cửa hàng và đủ bộ lọc trạng thái vận hành', () => {
  const source = readFileSync('trial-ui/pos.js', 'utf8');
  for (const label of ['Đơn hàng cửa hàng', 'Tất cả đơn', 'Chờ xử lý', 'Đang đóng hàng', 'Đợi giao', 'Hoàn thành', 'Đã hủy'])
    assert.ok(source.includes(label), label);
  assert.match(source, /\/pos\/orders\?/);
  assert.match(source, /registerId/);
  assert.match(source, /Mở đơn trên GHN/);
  assert.match(source, /khachhang\.ghn\.vn\/order\/detail\?order_code=/);
  assert.match(source, /khachhang\.ghn\.vn\/order\/create/);
});

test('Chọn khách POS: gợi ý trong ô tìm, lọc Khách lẻ/B2B, bàn phím, bắt buộc hồ sơ khách cụ thể', async () => {
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  Object.assign(globalThis, { document: doc, window: { addEventListener() {} } });
  try {
    const root = new Element('section'), calls: string[] = [];
    let allowRetail = true;
    const api = async (path: string) => {
      calls.push(path);
      if (path.startsWith('/pos/options')) return { registers: [{ id: 'r', name: 'Lock' }], current: null, shifts: [], templates: [], policies: [] };
      if (path.startsWith('/pos/catalog')) return { products: [], nextOffset: null };
      if (path.startsWith('/pos/customers')) return { canListRetail: allowRetail, customers: [{ id: 'c', name: '<b>Cô Hồng</b>', phone: '0901234567' }] };
      throw Error(path);
    };
    const ui = initPos({ root, api, toast() {}, user: () => ({ id: 'emp', name: 'NV' }), confirmBox: async () => true, go() {} });
    await ui.load();
    const open = async () => {
      await root.querySelectorAll('button').find(b => /Chọn khách hàng.*Đổi|<b>Cô Hồng<\/b>/.test(b.textContent))!.fire('click');
      await new Promise(r => setTimeout(r, 0));
      return doc.body.children.at(-1)!;
    };
    let dialog = await open();
    const actions = dialog.querySelectorAll('div').find(e => e.className === 'pos-customer-actions')!;
    assert.deepEqual(actions.children.map(e => e.textContent), ['Khách lẻ', 'Khách B2B', '+ Khách mới']);
    const input = dialog.querySelectorAll('input')[0]!, list = dialog.querySelectorAll('div').find(e => e.className === 'pos-customer-suggestions')!;
    assert.equal(input.attributes.role, 'combobox');
    assert.equal(list.hidden, false);
    assert.equal(list.children.length, 1, 'Hiện trang khách đầu ngay khi mở');
    assert.equal(dialog.querySelectorAll('input').length, 1, 'Không còn checkbox lọc rời');
    input.value = 'hồng';
    await input.fire('input');
    await new Promise(r => setTimeout(r, 230));
    assert.equal(list.hidden, false);
    assert.equal(list.children[0]!.textContent, '<b>Cô Hồng</b>0901234567');
    assert.equal(list.querySelectorAll('b').length, 0, 'Tên khách chỉ render bằng text');
    await actions.children[0]!.fire('click');
    await new Promise(r => setTimeout(r, 0));
    assert.match(calls.at(-1)!, /kind=retail/);
    await actions.children[1]!.fire('click');
    await new Promise(r => setTimeout(r, 0));
    assert.match(calls.at(-1)!, /kind=business/);
    await input.fire('keydown', { key: 'ArrowDown' });
    assert.equal(list.children[0]!.attributes['aria-selected'], 'true');
    await input.fire('keydown', { key: 'Enter' });
    assert.ok(root.textContent.includes('<b>Cô Hồng</b>'));
    assert.equal(dialog.open, false);
    allowRetail = false;
    dialog = await open();
    assert.equal(dialog.querySelectorAll('button').find(b => b.textContent === 'Khách lẻ')!.hidden, false);
    assert.equal(dialog.querySelectorAll('button').find(b => b.textContent === 'Khách lẻ')!.disabled, true);
    assert.equal(dialog.querySelectorAll('button').some(b => b.textContent.includes('Khách vãng lai')), false);
    await dialog.querySelectorAll('button').find(b => b.textContent === 'Đóng')!.fire('click');
    assert.ok(root.textContent.includes('<b>Cô Hồng</b>'));
    dialog = await open();
    await dialog.querySelectorAll('button').find(b => b.textContent === '+ Khách mới')!.fire('click');
    assert.ok(doc.body.children.at(-1)!.textContent.includes('Khách mới – dùng ngay'));
    const create = doc.body.children.at(-1)!;
    const controls = create.querySelectorAll('input,textarea') as (Element & { name: string })[];
    assert.deepEqual(controls.map(c => c.name), ['name', 'contact', 'phone', 'email', 'taxCode', 'establishedDate', 'customerCode', 'customerType', 'address', 'depositRate', 'paymentTerm', 'creditLimit']);
    assert.equal(controls.find(c => c.name === 'establishedDate')!.type, 'date');
    const actionRow = create.querySelectorAll('div').find(e => e.className.includes('pos-customer-form-actions'))!;
    assert.deepEqual(actionRow.children.map(b => b.textContent), ['Huỷ', 'Lưu & chọn khách'], 'nút chính bên phải, cách nút Huỷ');
    await actionRow.children[0]!.fire('click');
    assert.equal(create.open, false);

    await new Promise(r => setTimeout(r, 230));
  } finally { Object.assign(globalThis, { document: prevDoc, window: prevWin }); }
});

test('POS: bảng đơn nằm cuối, thêm/xoá nhiều dòng phí và phí ship gửi server, bill K80 có phí', async () => {
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  Object.assign(globalThis, { document: doc, window: { addEventListener() {} } });
  try {
    const root = new Element('section'), calls: any[] = [];
    const fees = { service: { name: '<script>Phí in</script>', amount: 10800, subtotal: 10000, tax: 800, taxRate: 8 }, shippingFee: 20000, subtotal: 30000, tax: 800, total: 30800 };
    const api = async (path: string, method = 'GET', body?: any) => {
      calls.push({ path, method, body });
      if (path.startsWith('/pos/options')) return { registers: [{ id: 'r', name: 'Lock', pricePolicyId: 'vat' }], current: { id: 's', registerId: 'r', memberId: 'emp' }, shifts: [], templates: [], policies: [] };
      if (path.startsWith('/pos/catalog')) return { products: [{ sku: '001', name: 'Ly', price: 108000, available: 10 }], nextOffset: null };
      if (path === '/pos/preview') return { ...sample, fees, subtotal: 210000, tax: 15200, total: 225200 };
      throw Error(path);
    };
    const ui = initPos({ root, api, toast() {}, user: () => ({ id: 'emp', name: 'NV' }), confirmBox: async () => true, go() {} });
    await ui.load();
    assert.equal(root.children[0]!.children.at(-1)!.className, 'pos-card pos-order-board');
    await root.querySelectorAll('button').find(b => b.className === 'pos-product')!.fire('click');
    await root.querySelectorAll('button').find(b => b.textContent === '+ Thêm khoản phí')!.fire('click');
    const fee = root.querySelectorAll('div').find(e => e.className === 'pos-service-fee')!;
    assert.equal(fee.hidden, false);
    const [name, quantity, amount, feeTotal] = fee.querySelectorAll('input');
    name!.value = 'Phí in'; await name!.fire('input');
    quantity!.value = '2'; await quantity!.fire('input');
    amount!.value = '10800'; await amount!.fire('input');
    assert.equal(feeTotal!.value, '21.600 đ');
    const shipping = root.querySelectorAll('label').find(e => e.textContent === 'Phí ship')!.querySelectorAll('input')[0]!;
    shipping.value = '20000'; await shipping.fire('input'); await shipping.fire('blur');
    await new Promise(r => setTimeout(r, 230));
    const request = calls.filter(c => c.path === '/pos/preview').at(-1)!;
    assert.deepEqual(request.body.serviceFees, [{ name: 'Phí in', quantity: '2', unitPrice: '10800' }]); assert.equal(request.body.shippingFee, '20000');
    await root.querySelectorAll('button').find(b => b.textContent === '+ Thêm khoản phí')!.fire('click');
    const second = root.querySelectorAll('div').filter(e => e.className === 'pos-service-fee')[1]!;
    const [n2,q2,p2,t2] = second.querySelectorAll('input');
    n2!.value = 'Phí gói quà'; await n2!.fire('input'); q2!.value = '3'; await q2!.fire('input'); p2!.value = '65000'; await p2!.fire('input');
    assert.equal(t2!.value, '195.000 đ');
    await new Promise(r => setTimeout(r, 230));
    assert.deepEqual(calls.filter(c => c.path === '/pos/preview').at(-1)!.body.serviceFees, [{ name: 'Phí in', quantity: '2', unitPrice: '10800' }, { name: 'Phí gói quà', quantity: '3', unitPrice: '65000' }]);
    await second.querySelectorAll('button').find(b => b.attributes['aria-label'] === 'Bỏ khoản phí')!.fire('click');
    assert.equal(root.querySelectorAll('div').filter(e => e.className === 'pos-service-fee')[0]!.querySelectorAll('input')[0]!.value, 'Phí in');
    const totals = root.querySelectorAll('div').find(e => e.className === 'pos-totals')!;
    assert.equal(totals.children.at(-2)!.tag, 'label', 'Ô phí ship ngay trên tổng cộng');
    const printed = buildPosPrint(doc, { ...sample, fees });
    assert.match(printed.textContent, /Phí ship \(không VAT\)20.000/);
    assert.ok(printed.textContent.includes('<script>Phí in</script>'));
    assert.equal(printed.querySelectorAll('script').length, 0);
    const multiBill = buildPosPrint(doc, { ...sample, fees: { services: [{ name: 'Phí in', quantity: 2, unitPrice: 10800, amount: 21600, subtotal: 20000 }, { name: '<script>Gói quà</script>', quantity: 3, unitPrice: 65000, amount: 195000, subtotal: 180556 }], shippingFee: 20000 } });
    assert.ok(multiBill.textContent.includes('Phí in (trước thuế)20.000 đ'));
    assert.ok(multiBill.textContent.includes('<script>Gói quà</script> (trước thuế)180.556 đ'));
    assert.ok(multiBill.textContent.includes('3 × 65.000 đ195.000 đ'));
    assert.equal(multiBill.querySelectorAll('script').length, 0);
    await root.querySelectorAll('button').find(b => b.attributes['aria-label'] === 'Bỏ khoản phí')!.fire('click');
    assert.equal(root.querySelectorAll('div').filter(e => e.className === 'pos-service-fee').length, 0);
    await new Promise(r => setTimeout(r, 230));
    const cleared = calls.filter(c => c.path === '/pos/preview').at(-1)!.body;
    assert.deepEqual(cleared.serviceFees, []); assert.equal(cleared.shippingFee, '20000');
  } finally { Object.assign(globalThis, { document: prevDoc, window: prevWin }); }
});

test('SePay chỉ tự tích sau server xác nhận đúng QR, tiếp tục khi đóng popup và bỏ xác nhận khi đổi giỏ', async () => {
  const prevDoc = globalThis.document, prevWin = globalThis.window, prevInterval = globalThis.setInterval, prevClear = globalThis.clearInterval;
  let poll: (() => Promise<void>) | undefined, paid = false;
  Object.assign(globalThis, { document: doc, window: { addEventListener() {} }, setInterval: (fn: () => Promise<void>) => { poll = fn; return 1; }, clearInterval() {} });
  try {
    const root = new Element('section'), calls: any[] = [], notices: string[] = [];
    const api = async (path: string, method = 'GET', body?: any) => {
      calls.push({ path, method, body });
      if (path.startsWith('/pos/options')) return { registers: [{ id: 'r', name: 'Lock', pricePolicyId: 'vat' }], current: { id: 's', registerId: 'r', memberId: 'emp' }, shifts: [], templates: [], policies: [] };
      if (path.startsWith('/pos/catalog')) return { products: [{ sku: '001', name: 'Ly', price: 108000, available: 10 }], nextOffset: null };
      if (path === '/pos/preview') return { ...sample, lines: [{ ...sample.lines[0], sku: '001' }] };
      if (path === '/pos/qr') return { id: 'qr-1', amount: sample.total, content: 'POS qr1', url: 'https://example.test/qr', expiresAt: new Date(Date.now() + 600000).toISOString() };
      if (path === '/pos/qr/qr-1/status') return { paid, consumed: false };
      if (path === '/pos/checkout') throw Object.assign(Error('Kiểm tra payload, không ghi đơn'), { status: 400 });
      throw Error(path);
    };
    const ui = initPos({ root, api, toast: (s: string) => notices.push(s), user: () => ({ id: 'emp', name: 'NV' }), confirmBox: async () => true, go() {} });
    await ui.load();
    const customerButton = root.querySelectorAll('button').find(b => /Chọn khách hàng.*Đổi/.test(b.textContent))!;
    assert.ok(customerButton.className.includes('pos-customer-trigger'));
    assert.ok(customerButton.className.includes('primary'));
    const product = root.querySelectorAll('button').find(b => b.className === 'pos-product')!;
    await product.fire('click');
    await new Promise(r => setTimeout(r, 230));
    await selectTestCustomer(root);
    await root.querySelectorAll('button').find(b => b.textContent === 'THANH TOÁN')!.fire('click');
    const payment = doc.body.children.at(-1)!;
    await payment.querySelectorAll('button').find(b => b.textContent.includes('Chuyển khoản'))!.fire('click');
    const check = payment.querySelectorAll('input').find(i => i.type === 'checkbox')!;
    const pay = payment.querySelectorAll('button').find(b => b.textContent === 'Thu tiền & in bill')!;
    assert.equal(check.checked, false);
    assert.equal(pay.disabled, true);
    await payment.querySelectorAll('button').find(b => b.textContent === 'Tạo mã QR')!.fire('click');
    assert.ok(poll);
    await poll!();
    assert.equal(check.checked, false, 'Kết nối SePay nhưng chưa có tiền vẫn không tích');
    const qrDialog = doc.body.children.at(-1)!;
    await qrDialog.querySelectorAll('button').find(b => b.textContent === 'Đóng')!.fire('click');
    paid = true;
    await poll!();
    assert.equal(check.checked, true);
    assert.equal(check.disabled, true);
    assert.equal(pay.disabled, false);
    assert.match(payment.textContent, /SePay đã xác nhận cửa hàng nhận đủ/);
    assert.ok(!calls.some(c => c.path === '/pos/checkout'), 'Chờ nhân viên bấm thu tiền');
    await pay.fire('click');
    const sent = calls.find(c => c.path === '/pos/checkout');
    assert.equal(sent.body.paymentRequestId, 'qr-1');
    assert.equal(sent.body.method, 'transfer');
    await product.fire('click');
    assert.equal(check.checked, false, 'Giỏ thay đổi phải bỏ xác nhận cũ');
    assert.equal(check.disabled, true, 'ô xác nhận chuyển khoản chỉ do SePay tích, thu ngân không tự tích');
    assert.equal(pay.disabled, true);
    await poll!();
    assert.equal(check.checked, false, 'QR cũ không xác nhận cho giỏ mới');
    await new Promise(r => setTimeout(r, 230));
  } finally { Object.assign(globalThis, { document: prevDoc, window: prevWin, setInterval: prevInterval, clearInterval: prevClear }); }
});

test('Ô ghi chú dưới phần phí, gửi cùng đơn và in dạng chữ; chuyển khoản không tự xác nhận tay', async () => {
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  Object.assign(globalThis, { document: doc, window: { addEventListener() {} } });
  try {
    const root = new Element('section'), calls: any[] = [];
    const api = async (path: string, method = 'GET', body?: any) => {
      calls.push({ path, body });
      if (path.startsWith('/pos/options')) return { registers: [{ id: 'r', name: 'Lock', pricePolicyId: 'vat' }], current: { id: 's', registerId: 'r', memberId: 'emp' }, shifts: [], templates: [], policies: [] };
      if (path.startsWith('/pos/catalog')) return { products: [{ sku: '001', name: 'Ly', price: 108000, available: 10 }], nextOffset: null };
      if (path === '/pos/preview') return { ...sample, lines: [{ ...sample.lines[0], sku: '001' }] };
      if (path === '/pos/checkout') throw Object.assign(Error('Kiểm tra payload'), { status: 400 });
      throw Error(path);
    };
    const ui = initPos({ root, api, toast() {}, user: () => ({ id: 'emp', name: 'NV' }), confirmBox: async () => true, go() {} });
    await ui.load();
    await root.querySelectorAll('button').find(b => b.className === 'pos-product')!.fire('click');
    await new Promise(r => setTimeout(r, 230));
    await selectTestCustomer(root);
    await root.querySelectorAll('button').find(b => b.textContent === 'THANH TOÁN')!.fire('click');
    const payment = doc.body.children.at(-1)!;
    await payment.querySelectorAll('button').find(b => b.textContent.includes('Chuyển khoản'))!.fire('click');
    const check = payment.querySelectorAll('input').find(i => i.type === 'checkbox')!;
    assert.equal(check.disabled, true, 'không có ô tự xác nhận đã nhận chuyển khoản');
    await payment.querySelectorAll('button').find(b => b.textContent === 'Thu tiền & in bill')!.fire('click');
    assert.ok(!calls.some(c => c.path === '/pos/checkout'), 'chưa có SePay thì không gửi đơn chuyển khoản');
    await payment.querySelectorAll('button').find(b => b.textContent.includes('Tiền mặt'))!.fire('click');
    const tender = payment.querySelectorAll('input').find(i => i.type === 'number')!;
    tender.value = '10000000'; await tender.fire('input');
    const area = root.querySelectorAll('section').find(e => e.className === 'pos-extra-fees')!;
    assert.equal(area.children.at(-2)!.textContent, '+ Thêm khoản phí', 'không còn dòng diễn giải dưới phần phí');
    const note = area.querySelectorAll('textarea')[0]!;
    const text = '<img src=x onerror=alert(1)>\nGiao chiều';
    note.value = text; await note.fire('input');
    await payment.querySelectorAll('button').find(b => b.textContent === 'Thu tiền & in bill')!.fire('click');
    assert.equal(calls.find(c => c.path === '/pos/checkout').body.note, text);
    const print = buildPosPrint(doc, { ...sample, note: text });
    assert.ok(print.textContent.includes('Ghi chú: ' + text));
    assert.equal(print.querySelectorAll('img').length, 0);
  } finally { Object.assign(globalThis, { document: prevDoc, window: prevWin }); }
});

test('form COD hiển thị thu trước và còn lại, chuyển khoản cần xác nhận; bill tách khoản đã thu', async () => {
  const prevDoc = (globalThis as any).document, prevWin = (globalThis as any).window;
  Object.assign(globalThis, { document: doc, window: { addEventListener() {} } });
  try {
    const root = new Element('main'), calls: any[] = [];
    const api = async (path: string, method = 'GET', body?: any) => {
      calls.push({ path, method, body });
      if (path.startsWith('/pos/options')) return { registers: [{ id: 'r', name: 'Lock', pricePolicyId: 'vat' }], current: { id: 's', registerId: 'r', memberId: 'emp' }, shifts: [], templates: [], policies: [] };
      if (path.startsWith('/pos/catalog')) return { products: [{ sku: '001', name: 'Ly', price: 108000, available: 10 }], nextOffset: null };
      if (path === '/pos/preview') return { ...sample, total: 108000, lines: [{ ...sample.lines[0], sku: '001' }] };
      if (path === '/pos/ghn/locations') {
        if (body?.districtId) return { locations: [{ id: 'w1', name: 'Phường GHN' }] };
        if (body?.provinceId) return { locations: [{ id: 'd1', name: 'Quận GHN' }] };
        return { locations: [{ id: 'p1', name: 'Tỉnh GHN' }] };
      }
      if (path === '/pos/checkout') throw Object.assign(Error('Kiểm tra payload'), { status: 400 });
      throw Error(path);
    };
    const ui = initPos({ root, api, toast() {}, user: () => ({ id: 'emp', name: 'NV' }), confirmBox: async () => true, go() {} });
    await ui.load(); await root.querySelectorAll('button').find(b => b.className === 'pos-product')!.fire('click');
    await new Promise(r => setTimeout(r, 230));
    await selectTestCustomer(root);
    await root.querySelectorAll('button').find(b => b.textContent === 'THANH TOÁN')!.fire('click');
    const payment = doc.body.children.at(-1)!;
    assert.ok(payment.querySelectorAll('button').find(b => b.className.includes('pos-modal-close')));
    await payment.querySelectorAll('button').find(b => b.textContent.includes('Ship COD'))!.fire('click');
    const continueCod = payment.querySelectorAll('button').find(b => b.textContent === 'TIẾP TỤC TẠO ĐƠN COD')!;
    assert.ok(continueCod);
    await continueCod.fire('click');
    assert.equal(payment.open, false, 'Đóng bảng Thanh toán trước khi mở form COD');
    const modal = doc.body.children.at(-1)!;
    assert.match(modal.textContent, /Giao Hàng Nhanh · nhập địa chỉ/);
    assert.match(modal.textContent, /Thông tin đơn hàng và người nhận đã được lấy sẵn/);
    const deposit = modal.querySelectorAll('label').find(l => l.querySelectorAll('span').some(s => s.textContent === 'Đã thu trước / tạm ứng (VNĐ)'))!.querySelectorAll('input')[0]!;
    await new Promise(r => setTimeout(r, 0));
    const selects = modal.querySelectorAll('select').filter(x => x.attributes['aria-label'] !== 'Hình thức giao'), province = selects[0]!, district = selects[1]!, ward = selects[2]!, method = selects.find(x => x.attributes['aria-label'] === 'Hình thức thu trước')!;
    province.value = 'p1'; await province.fire('change'); await new Promise(r => setTimeout(r, 0));
    district.value = 'd1'; await district.fire('change'); await new Promise(r => setTimeout(r, 0)); ward.value = 'w1';
    const confirmed = modal.querySelectorAll('input').find(i => i.type === 'checkbox')!;
    const form = modal.querySelectorAll('form')[0]!, save = modal.querySelectorAll('button').find(b => b.textContent === 'Kiểm tra lại')!;
    deposit.value = '50000'; await deposit.fire('input'); method.value = 'transfer'; await method.fire('change');
    assert.match(modal.textContent, /Còn thu khi giao58\.000 đ/); assert.equal(save.disabled, true);
    await form.fire('submit'); assert.equal(calls.some(c => c.path === '/pos/checkout'), false);
    assert.equal(confirmed.disabled, true);
    confirmed.checked = true; await confirmed.fire('change');
    assert.equal(save.disabled, true, 'không tự xác nhận chuyển khoản thay SePay');
    await form.fire('submit');
    assert.equal(calls.some(c=>c.path==='/pos/checkout'),false);
    method.value='cash';await method.fire('change');
    assert.equal(confirmed.disabled,false);
    confirmed.checked = true; await confirmed.fire('change'); assert.equal(save.disabled, false);
    deposit.value = '108001'; await deposit.fire('input'); assert.equal(save.disabled, true);
    deposit.value = '50000'; await deposit.fire('input'); confirmed.checked = true; await confirmed.fire('change');
    const addressInput = modal.querySelectorAll('label').find(l => l.textContent === 'Số nhà, tên đường')!.querySelectorAll('input')[0]!;
    const phoneInput = modal.querySelectorAll('label').find(l => l.textContent === 'Điện thoại người nhận')!.querySelectorAll('input')[0]!;
    await form.fire('submit'); assert.equal(save.textContent, 'Kiểm tra lại', 'thiếu địa chỉ thì chưa sang bước kiểm tra');
    assert.match(modal.textContent, /Nhập đủ người nhận, điện thoại và số nhà/);
    addressInput.value = '12 Lê Lợi'; phoneInput.value = '0900000000';
    await form.fire('submit'); assert.equal(save.textContent, 'Xác nhận, tạo đơn COD & vận đơn GHN', 'quầy Lock: xác nhận là tạo luôn vận đơn GHN');
    assert.match(modal.textContent, /12 Lê Lợi, Phường GHN, Quận GHN, Tỉnh GHN/);
    const sending = form.fire('submit');
    assert.equal(save.textContent, 'Đang tạo đơn COD…', 'đang gửi thì hiện trạng thái xử lý');
    assert.equal(save.disabled, true); assert.equal(modal.dataset.busy, '1');
    await form.fire('submit'); await sending; await new Promise(r => setTimeout(r, 0));
    assert.equal(calls.filter(c => c.path === '/pos/checkout').length, 1, 'bấm trùng không gửi hai lần');
    assert.equal(modal.open, true, 'máy chủ từ chối: giữ form để sửa');
    assert.equal(save.textContent, 'Kiểm tra lại'); assert.equal(modal.dataset.busy, undefined);
    assert.match(modal.textContent, /Máy chủ chưa tạo đơn.*Kiểm tra payload/);
    const sent = calls.find(c => c.path === '/pos/checkout')!;
    assert.equal(sent.body.depositAmount, 50000); assert.equal(sent.body.method, 'cash'); assert.equal(sent.body.confirmed, false);
    assert.deepEqual([sent.body.delivery.ghnWeight, sent.body.delivery.ghnRequiredNote, sent.body.delivery.ghnDistrictId, sent.body.delivery.ghnWardCode], [500, 'CHOXEMHANGKHONGTHU', 'd1', 'w1'], 'quầy Lock gửi khối lượng + cách xem hàng để tự tạo vận đơn GHN');
    for (const [amount, remaining] of [[50000, 58000], [108000, 0]]) {
      const bill = buildPosPrint(doc, { ...sample, method: 'cod', total: 108000, depositAmount: amount, codAmount: remaining, depositMethod: 'transfer' });
      assert.match(bill.textContent, /Đã thu trước \/ tạm ứng \(chuyển khoản\)/);
      assert.ok(bill.textContent.includes('Còn lại thu COD' + Number(remaining).toLocaleString('vi-VN') + ' đ'));
      if (!remaining) assert.match(bill.textContent, /ĐƠN GIAO HÀNG - ĐÃ THU ĐỦ/);
    }
  } finally { Object.assign(globalThis, { document: prevDoc, window: prevWin }); }
});

test('POS mới: THANH TOÁN theo ca/giỏ, menu thường ẩn cấu hình và tiền mặt tính đúng tiền thối', async () => {
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  Object.assign(globalThis, { document: doc, window: { addEventListener() {} } });
  try {
    const root = new Element('section'); let opened = false; const routes: string[] = [];
    const api = async (path: string) => {
      if (path.startsWith('/pos/options')) return { registers: [{ id: 'r', name: 'Quầy Lock', pricePolicyId: 'vat', secondPricePolicyId: 'retail' }], current: opened ? { id: 's', registerId: 'r', memberId: 'emp' } : null, shifts: [], templates: [], policies: [], canConfigure: false, orderFlowVersion: 1 };
      if (path.startsWith('/pos/catalog')) return { products: [{ sku: '001', name: 'Ly', price: 194400, available: 3 }], nextOffset: null };
      if (path === '/pos/preview') return { ...sample, lines: [{ ...sample.lines[0], sku: '001' }] };
      if (path.startsWith('/pos/orders')) return { registers: [], counts: {}, orders: [], registerId: 'r' };
      throw Error(path);
    };
    const ui = initPos({ root, api, toast() {}, user: () => ({ id: 'emp', name: 'NV', role: 'employee' }), confirmBox: async () => true, go(path: string) { routes.push(path); } });
    await ui.load();
    await root.querySelectorAll('button').find(b => b.textContent === '← Về CRM')!.fire('click');
    assert.deepEqual(routes, ['#/tasks']);
    let checkout = root.querySelectorAll('button').find(b => b.textContent === 'THANH TOÁN')!;
    assert.equal(checkout.disabled, true, 'chưa mở ca thì khóa thanh toán');
    assert.ok(!root.textContent.includes('Cấu hình'));
    assert.ok(!root.textContent.includes('+ Quầy'));
    opened = true; await ui.load();
    checkout = root.querySelectorAll('button').find(b => b.textContent === 'THANH TOÁN')!;
    assert.equal(checkout.disabled, true, 'giỏ trống thì khóa thanh toán');
    const mobileDock = root.querySelectorAll('div').find(e => e.className === 'pos-mobile-cart-dock')!;
    assert.match(mobileDock.textContent, /Đơn hiện tại · 0 món/);
    await root.querySelectorAll('button').find(b => b.className === 'pos-product')!.fire('click');
    await new Promise(r => setTimeout(r, 230));
    assert.equal(checkout.disabled, false);
    assert.match(mobileDock.textContent, /Đơn hiện tại · 1 món/);
    assert.match(mobileDock.textContent, /194\.400 đ/);
    assert.equal(mobileDock.querySelectorAll('button').find(b => b.textContent === 'Xem đơn ›')!.disabled, false);
    await selectTestCustomer(root);
    await checkout.fire('click');
    const payment = doc.body.children.at(-1)!;
    assert.equal(payment.textContent.includes('Đặt cọc · Nhận sau'), false);
    assert.equal(payment.textContent.includes('Ship trả trước 100%'), false);
    const tender = payment.querySelectorAll('input').find(i => i.type === 'number')!;
    tender.value = '200000'; await tender.fire('input');
    assert.match(payment.textContent, /5\.600 đ/);
    assert.equal(payment.querySelectorAll('button').find(b => b.textContent === 'Thu tiền & in bill')!.disabled, false);
  } finally { Object.assign(globalThis, { document: prevDoc, window: prevWin }); }
});

test('Ca chung: mở POS hoặc bấm Mở ca sau khi đồng nghiệp mở thì dùng ca cửa hàng, không cho kết ca hộ', async () => {
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  Object.assign(globalThis, { document: doc, window: { addEventListener() {} } });
  try {
    const root = new Element('section'), calls: any[] = []; let shared = false;
    const api = async (path: string, method = 'GET', body?: any) => {
      calls.push({path,method,body});
      if(path.startsWith('/pos/options')) return { registers:[{id:'r',name:'Quầy Lock',pricePolicyId:'vat'}],current:shared?{id:'shared-shift',memberId:'opener',memberName:'NV mở ca',registerId:'r'}:null,canCloseCurrent:false,shifts:[],templates:[],policies:[] };
      if(path.startsWith('/pos/catalog'))return {products:[{sku:'001',name:'Ly',price:194400,available:3}],nextOffset:null};
      if(path==='/pos/preview')return {...sample,lines:[{...sample.lines[0],sku:'001'}]};
      throw Error(path);
    };
    const ui=initPos({root,api,toast(){},user:()=>({id:'peer',name:'NV cùng cửa hàng'}),confirmBox:async()=>true,go(){}});
    await ui.load(); assert.ok(root.textContent.includes('Mở ca'));
    shared=true; await root.querySelectorAll('button').find(b=>b.textContent==='Mở ca')!.fire('click');
    assert.ok(root.textContent.includes('Ca dùng chung')); assert.ok(root.querySelectorAll('span').some(s=>s.attributes.title==='Người mở ca: NV mở ca'));
    assert.equal(root.querySelectorAll('button').some(b=>b.textContent==='Kết ca'||b.textContent==='Mở ca'),false);
    await root.querySelectorAll('button').find(b=>b.className==='pos-product')!.fire('click');
    await new Promise(r=>setTimeout(r,230));
    assert.equal(calls.find(c=>c.path==='/pos/preview')!.body.shiftId,'shared-shift');
    assert.equal(root.querySelectorAll('button').find(b=>b.textContent==='THANH TOÁN')!.disabled,false);
    assert.equal(calls.some(c=>c.path==='/pos/shifts/open'),false,'không tạo ca/thực đếm giả khi chỉ tham gia ca có sẵn');
  } finally { Object.assign(globalThis,{document:prevDoc,window:prevWin}); }
});

test('Manager đổi quầy đang mở; giỏ có hàng không được đổi ca', async () => {
  const prevDoc=globalThis.document,prevWin=globalThis.window;
  Object.assign(globalThis,{document:doc,window:{addEventListener(){}}});
  try {
    const root=new Element('section'),calls:any[]=[],notices:string[]=[];
    const registers=[{id:'lock',warehouseId:'wh-lock',name:'Lock',pricePolicyId:'vat'},{id:'ml',warehouseId:'wh-ml',name:'Minh Long',pricePolicyId:'vat'}];
    const api=async(path:string,method='GET',body?:any)=>{
      calls.push({path,method,body});
      if(path.startsWith('/pos/options')) {const registerId=new URL('http://test'+path).searchParams.get('registerId')||'lock'; return {registers,current:{id:'shift-'+registerId,memberId:'opener',registerId},canChooseOpenRegister:true,canCloseCurrent:false,templates:[],shifts:[],policies:[]};}
      if(path.startsWith('/pos/catalog'))return {products:[{sku:'001',name:'Ly',price:194400,available:3}],nextOffset:null};
      if(path==='/pos/preview')return {...sample,lines:[{...sample.lines[0],sku:'001'}]};
      throw Error(path);
    };
    const ui=initPos({root,api,toast:(s:string)=>notices.push(s),user:()=>({id:'mgr',role:'manager'}),confirmBox:async()=>true,go(){}});
    await ui.load();
    let choose=root.querySelectorAll('select').find(e=>e.attributes['aria-label']==='Chọn quầy')!;
    assert.ok(choose); choose.value='ml'; await choose.fire('change'); await new Promise(r=>setTimeout(r,30));
    assert.ok(calls.some(c=>c.path.startsWith('/pos/options?') && new URL(c.path, 'https://test.local').searchParams.get('registerId')==='ml' && new URL(c.path, 'https://test.local').searchParams.get('stock')==='0'));
    await root.querySelectorAll('button').find(b=>b.className==='pos-product')!.fire('click'); await new Promise(r=>setTimeout(r,230));
    assert.equal(calls.find(c=>c.path==='/pos/preview')!.body.shiftId,'shift-ml');
    choose=root.querySelectorAll('select').find(e=>e.attributes['aria-label']==='Chọn quầy')!;
    choose.value='lock'; await choose.fire('change');
    assert.equal(choose.value,'ml'); assert.ok(notices.some(s=>s.includes('Hoàn tất hoặc huỷ')));
  } finally {Object.assign(globalThis,{document:prevDoc,window:prevWin});}
});

test('lưu POS: lỗi giữ bảng thanh toán và giỏ; thành công đóng bảng cũ, popup mã/tổng và nút bán tiếp không tạo lại đơn', async () => {
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  Object.assign(globalThis, { document: doc, window: { addEventListener() {} } });
  try {
    const root=new Element('section');let fail=true,checkouts=0;
    const api=async(path:string)=>{
      if(path.startsWith('/pos/options'))return {registers:[{id:'r',name:'Lock',pricePolicyId:'vat'}],current:{id:'s',registerId:'r',memberId:'emp'},shifts:[],templates:[],policies:[]};
      if(path.startsWith('/pos/catalog'))return {products:[{sku:'001',name:'Ly',price:194400,available:10}],nextOffset:null};
      if(path==='/pos/preview')return {...sample,lines:[{...sample.lines[0],sku:'001'}]};
      if(path==='/pos/checkout'){checkouts++;if(fail)throw Object.assign(Error('Thử lại'),{status:400});return {...sample,orderNo:'POS_<img onerror=x>',id:'new'};}
      throw Error(path);
    };
    const ui=initPos({root,api,toast(){},user:()=>({id:'emp',name:'NV'}),confirmBox:async()=>true,go(){}});
    await ui.load();await root.querySelectorAll('button').find(b=>b.className==='pos-product')!.fire('click');
    await new Promise(r=>setTimeout(r,230));await selectTestCustomer(root);await root.querySelectorAll('button').find(b=>b.textContent==='THANH TOÁN')!.fire('click');
    const payment=doc.body.children.at(-1)!;const tender=payment.querySelectorAll('input').find(i=>i.type==='number')!;
    tender.value='200000';await tender.fire('input');
    const pay=payment.querySelectorAll('button').find(b=>b.textContent==='Thu tiền & in bill')!;
    await pay.fire('click');assert.equal(payment.open,true);assert.ok(root.textContent.includes('Ly'));
    fail=false;await pay.fire('click');assert.equal(payment.open,false);
    const saved=doc.body.children.filter(e=>e.open&&e.className.includes('pos-saved-modal')).at(-1)!;
    assert.ok(saved);assert.match(saved.textContent,/POS_<img onerror=x>/);assert.equal(saved.querySelectorAll('img').length,0);
    assert.ok(saved.textContent.includes('194.400 đ'));
    const actions=saved.querySelectorAll('div').find(e=>e.className==='pos-saved-actions')!;
    assert.equal(actions.dataset.mobileActions,'off');
    assert.deepEqual(actions.children.map(b=>b.textContent),['In lại bill','Bán đơn tiếp']);
    await actions.children[1]!.fire('click');assert.equal(saved.open,false);assert.equal(checkouts,2);
  } finally {Object.assign(globalThis,{document:prevDoc,window:prevWin});}
});

test('POS order board sends source/staff/date/payment filters, renders server totals and resets filters', async () => {
  const prevDoc=globalThis.document, prevWin=globalThis.window;
  Object.assign(globalThis,{document:doc,window:{addEventListener(){}}});
  try {
    const root=new Element('section'), calls:string[]=[];
    const api=async(path:string)=>{
      if(path.startsWith('/pos/options')) return {registers:[{id:'r',name:'Quầy',pricePolicyId:'vat'}],current:null,shifts:[],templates:[],policies:[]};
      if(path.startsWith('/pos/catalog')) return {products:[],nextOffset:null};
      if(path.startsWith('/pos/orders')) {calls.push(path);return {registerId:'r',registers:[],analytics:{...cancellationAnalytics([{bucket:'completed'},{bucket:'pending'},{bucket:'cancelled',cancelReason:'<img src=x onerror=alert(1)>'}]),advertising:advertisingCancellationRisk([{orderSource:'web',bucket:'completed'}])},counts:{all:3},orders:[],owners:[{id:'emp',name:'Nhân viên A'}],totals:[{currency:'VND',revenue:123456,paid:100000,outstanding:23456,orders:3,unknownPayment:0}]};}
      throw Error(path);
    };
    const ui=initPos({root,api,toast(){},user:()=>({id:'emp',name:'NV'}),confirmBox:async()=>true,go(){}});
    await ui.load();
    assert.match(root.textContent,/Doanh thu đơn theo bộ lọc/);
    assert.match(root.textContent,/123.456/);
    const filters:[string,string][]=[['Nguồn đơn','cod'],['Nhân viên bán','emp'],['Từ ngày','2026-10-01'],['Đến ngày','2026-10-21'],['Thanh toán','debt']];
    for(const [label,value] of filters){
      const input=root.querySelectorAll('input,select').find(e=>e.attributes['aria-label']===label)!;
      assert.ok(input,label); input.value=value; await input.fire('change'); await new Promise(r=>setTimeout(r,0));
    }
    const q=new URLSearchParams(calls.at(-1)!.split('?')[1]);
    assert.equal(q.get('source'),'cod');assert.equal(q.get('ownerId'),'emp');assert.equal(q.get('from'),'2026-10-01');assert.equal(q.get('to'),'2026-10-21');assert.equal(q.get('payment'),'debt');
    const before=calls.length;await root.querySelectorAll('button').find(e=>e.attributes['aria-label']==='Xem tỷ lệ hoàn thành và lý do huỷ đơn')!.fire('click');
    const modal=doc.body.children.at(-1)!;assert.equal(modal.open,true);assert.match(modal.textContent,/Cần ít nhất 30 đơn web/);assert.match(modal.textContent,/33,3%/);assert.match(modal.textContent,/50%/);assert.match(modal.textContent,/<img src=x onerror=alert\(1\)>/);assert.equal(modal.querySelectorAll('img').length,0);assert.match(modal.textContent,/không áp dụng thẻ trạng thái hoặc bộ lọc thanh toán/);assert.equal(calls.length,before,'report opens from the same confirmed data without another request');
    await root.querySelectorAll('button').find(e=>e.textContent==='Xóa bộ lọc')!.fire('click');
    await new Promise(r=>setTimeout(r,0));
    const reset=new URLSearchParams(calls.at(-1)!.split('?')[1]);
    assert.equal(reset.get('source'),'all');assert.equal(reset.get('ownerId'),null);assert.equal(reset.get('from'),null);assert.equal(reset.get('payment'),'all');
  } finally {Object.assign(globalThis,{document:prevDoc,window:prevWin});}
});

test('POS stock: product clicks add one; stock actions never add to cart; request selects warehouse and sends once',async()=>{
 const prevDoc=globalThis.document,prevWin=globalThis.window;
 Object.assign(globalThis,{document:doc,window:{addEventListener(){}}});
 try {
  const root=new Element('section'),writes:any[]=[],purchases:any[]=[],links:string[]=[];
  const source={vigifts:{qty:40,warehouses:[{id:'vig',name:'KHO VIGIFTS',qty:40}]},supplier:{qty:70,warehouses:[{id:'ncc',name:'NCC',qty:70}]},incoming:{qty:5,orders:[{orderId:'po',orderNo:'DMH_A',supplierName:'NCC A',qty:5,arrivalDate:'2026-10-25'}]},requestWarehouses:[{id:'vig',name:'KHO VIGIFTS',qty:40},{id:'other',name:'Kho khác',qty:10}],destination:{id:'wh',name:'Kho cửa hàng'}};
  (source.incoming.orders as any[]).push({qty:7,arrivalDate:'2026-11-25'});
  const product={sku:'LY1',name:'Ly sứ',unit:'cái',price:100000,available:10,onHand:12,reserved:2,stockSources:source};
  const api=async(path:string,method?:string,body?:any)=>{
   if(path.startsWith('/pos/options'))return {registers:[{id:'r',name:'Quầy',pricePolicyId:'vat'}],current:{id:'s',memberId:'emp',registerId:'r'},shifts:[],templates:[],policies:[]};
   if(path.startsWith('/pos/catalog'))return {products:[product],nextOffset:null};
   if(path.startsWith('/pos/orders'))return {orders:[],counts:{}};
   if(path==='/pos/preview')return {lines:[],total:100000,subtotal:100000,tax:0};
   if(path==='/purchase-options')return {suppliers:[{id:'supplier',name:'NCC A'}]};
   if(path==='/purchase-orders'){purchases.push(body);return {ids:['new-po']};}
   if(path==='/stock-transfers'){writes.push(body);await new Promise(r=>setTimeout(r,10));return {transferNo:'PCK_TEST'};}
   throw Error(path);
  };
  const ui=initPos({root,api,toast(){},user:()=>({id:'emp'}),confirmBox:async()=>true,go:(url:string)=>links.push(url)});await ui.load();
  const stockDetails=root.querySelectorAll('details').find(x=>x.className==='pos-product-stock-details')!;
  assert.ok(stockDetails);assert.equal(stockDetails.open,false,'stock sources start collapsed');
  assert.equal(stockDetails.querySelectorAll('summary')[0]!.attributes['aria-label'],'Xem tồn các kho của LY1');
  const card=root.querySelectorAll('button').find(x=>x.className==='pos-product')!;
  await card.fire('click');assert.match(card.textContent,/Đã có trong giỏ/);assert.equal(card.attributes['aria-pressed'],'true');
  await card.fire('click');assert.equal(card.attributes['aria-pressed'],'true');assert.ok(!card.textContent.includes('Bỏ chọn'));
  assert.equal(root.querySelectorAll('input').find(x=>x.type==='number'&&x.value===2)?.value,2,'second click adds one instead of removing the line');
  const stock=root.querySelectorAll('button').find(x=>x.textContent==='VIGIFTS: 40')!;
  assert.ok((stock as any).title.includes('KHO VIGIFTS'));
  await stock.fire('click');assert.equal(card.attributes['aria-pressed'],'true');
  let dialog=doc.body.children.at(-1)!;assert.match(dialog.textContent,/DMH_A/);
  assert.match(dialog.textContent,/Đang về: 7 · dự kiến 25\/11/);assert.doesNotMatch(dialog.textContent,/undefined/);
  const poButtons=dialog.querySelectorAll('button').filter(x=>x.textContent.startsWith('Xem đơn đang về'));assert.equal(poButtons.length,1);await poButtons[0]!.fire('click');assert.equal(links.at(-1),'#/purchases/po');await stock.fire('click');dialog=doc.body.children.at(-1)!;
  await dialog.querySelectorAll('button').find(x=>x.textContent==='Xin hàng')!.fire('click');
  dialog=doc.body.children.at(-1)!;
  const from=dialog.querySelectorAll('select').find(x=>x.attributes['aria-label']==='Kho xin hàng')!;assert.ok(from.options.some(x=>x.value==='other'));from.value='other';await from.fire('change');
  const form=dialog.querySelectorAll('form')[0]!;
  await Promise.all([form.fire('submit'),form.fire('submit')]);
  assert.equal(writes.length,1);assert.equal(writes[0].fromWarehouseId,'other');assert.equal(writes[0].toWarehouseId,'wh');assert.deepEqual(writes[0].lines,[{sku:'LY1',qty:1}]);
  await root.querySelectorAll('button').find(x=>x.textContent==='NCC: 70')!.fire('click');
  dialog=doc.body.children.at(-1)!;await dialog.querySelectorAll('button').find(x=>x.textContent==='Xin hàng')!.fire('click');
  await new Promise(r=>setTimeout(r,0));dialog=doc.body.children.at(-1)!;
  const nccForm=dialog.querySelectorAll('form')[0]!;
  await nccForm.fire('submit');assert.equal(purchases.length,0,'missing supplier/address cannot save');
  dialog.querySelectorAll('select').find(x=>x.attributes['aria-label']==='Nhà cung cấp')!.value='supplier';
  dialog.querySelectorAll('label').find(x=>x.textContent==='Địa chỉ nhận hàng')!.querySelectorAll('input')[0]!.value='Kho cửa hàng';
  await nccForm.fire('submit');assert.equal(purchases.length,1);assert.equal(purchases[0].orders[0].supplierId,'supplier');assert.equal(purchases[0].orders[0].lines[0].sku,'LY1');
  assert.deepEqual(links,['#/purchases/po','#/purchases/new-po']);
  await new Promise(r=>setTimeout(r,240));
 } finally {Object.assign(globalThis,{document:prevDoc,window:prevWin});}
});

test('Giảm giá trên đơn (không còn ô mã, #264): gõ số tiền thì giỏ gửi kèm, tổng hiện dòng giảm; nút × xoá; bill in tách phần giảm', async () => {
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  Object.assign(globalThis, { document: doc, window: { addEventListener() {} } });
  try {
    const root = new Element('section'), calls: any[] = [];
    const withVoucher = { ...sample, discount: 41600, total: 174400, voucher: { code: 'VC-1', type: 'amount', value: 20000, amount: 20000 },
      lines: [{ ...sample.lines[0], sku: '001', discountAmount: 41600, voucherAmount: 20000 }] };
    const api = async (path: string, method = 'GET', body?: any) => {
      calls.push({ path, body });
      if (path.startsWith('/pos/options')) return { registers: [{ id: 'r', name: 'Lock', pricePolicyId: 'vat' }], current: { id: 's', registerId: 'r', memberId: 'emp' }, shifts: [], templates: [], policies: [] };
      if (path.startsWith('/pos/catalog')) return { products: [{ sku: '001', name: 'Ly', price: 108000, available: 10 }], nextOffset: null };
      if (path === '/pos/preview') return body?.voucher ? withVoucher : { ...sample, lines: [{ ...sample.lines[0], sku: '001' }] };
      throw Error(path);
    };
    const ui = initPos({ root, api, toast() {}, user: () => ({ id: 'emp', name: 'NV' }), confirmBox: async () => true, go() {} });
    await ui.load();
    await root.querySelectorAll('button').find(b => b.className === 'pos-product')!.fire('click');
    await new Promise(r => setTimeout(r, 230));
    const box = root.querySelectorAll('section').find(e => e.className === 'pos-voucher')!;
    const inputs = box.querySelectorAll('input'), value = inputs[0];
    assert.equal(inputs.length, 1, 'chỉ còn ô số tiền / %');
    value!.value = '20000'; await value!.fire('input');
    await new Promise(r => setTimeout(r, 230));
    assert.deepEqual(calls.filter(c => c.path === '/pos/preview').at(-1).body.voucher, { code: '', type: 'amount', value: 20000 });
    const totals = root.querySelectorAll('div').filter(d => d.className === 'pos-total-row').map(d => d.textContent);
    assert.ok(totals.some(t => t.includes('Mã giảm giá VC-1') && t.includes('20.000')), totals.join(' | '));
    assert.ok(totals.some(t => t.startsWith('Giảm giá') && t.includes('21.600')), 'Giảm giá chỉ còn CK dòng');
    await box.querySelectorAll('button').find(b => b.attributes['aria-label'] === 'Bỏ giảm giá')!.fire('click');
    await new Promise(r => setTimeout(r, 230));
    assert.equal(calls.filter(c => c.path === '/pos/preview').at(-1).body.voucher, undefined);
    const bill = buildPosPrint(doc, withVoucher).textContent;
    assert.ok(bill.includes('Chiết khấu−21.600') && bill.includes('Mã giảm giá VC-1−20.000') && !bill.includes('Mã giảm giá (chia theo dòng)'), 'mẫu gọn: CK dòng gộp ở Chiết khấu, mã giảm giá in một lần ở phần tổng: ' + bill);
  } finally { Object.assign(globalThis, { document: prevDoc, window: prevWin }); }
});

test('Thẻ "Đơn web": lọc đơn, chặn nút hoàn thành khi kho chưa đối soát; huỷ bắt buộc lý do', async () => {
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  const prevLocation=globalThis.location;
  Object.assign(globalThis, { document: doc, window: { addEventListener() {} } });
  try {
    const root = new Element('section'), calls: { path: string; body?: any }[] = [],destinations:string[]=[];
    const webOrder = { id: 'w1', orderNo: 'WEB900', customerName: 'Khách web', total: 500000, external: true, source: 'lock', bucket: 'pending', paymentStatus: 'unknown', actionsAvailable: true, warehouseReconciliationRequired:true, lines: '[]', currency: 'VND' };
    const api = async (path: string, _m = 'GET', body?: any) => {
      calls.push({ path, body });
      if (path.startsWith('/pos/options')) return { registers: [{ id: 'r', name: 'Quầy', pricePolicyId: 'vat' }], current: null, shifts: [], templates: [], policies: [] };
      if (path.startsWith('/pos/catalog')) return { products: [], nextOffset: null };
      if (path.startsWith('/pos/orders')) return { registerId: 'r', registers: [], counts: { all: 3, web: 2, pending: 2 }, orders: [webOrder], owners: [], totals: [] };
      if(path==='/orders/web%3Aw1')return {document:{...webOrder,id:'web:w1',webOrderId:'w1',sourceOrderNo:webOrder.orderNo,status:'draft'},items:[],canManage:true,revision:0};
      if (path.endsWith('/action')) return { ok: true, bucket: body.action === 'cancel' ? 'cancelled' : 'completed' };
      throw Error(path);
    };
    const ui = initPos({ root, api, toast() {}, user: () => ({ id: 'mgr', name: 'Quản lý', role: 'manager' }), confirmBox: async () => true, go:(href:string)=>destinations.push(href) });
    await ui.load();
    const card = root.querySelectorAll('button').find(b => b.className.includes('pos-order-web'))!;
    assert.ok(card.className.includes('has-alert'), 'có đơn web → thẻ báo đỏ');
    assert.ok(card.querySelectorAll('strong').some(s => s.className === 'pos-web-badge' && s.textContent === '2'));
    assert.match(card.textContent, /Đơn web/);
    await card.fire('click'); await new Promise(r => setTimeout(r, 0));
    assert.equal(new URLSearchParams(calls.filter(c => c.path.startsWith('/pos/orders')).at(-1)!.path.split('?')[1]).get('status'), 'web');
    await root.querySelectorAll('div').find(b => b.className === 'pos-order-row')!.fire('click');
    assert.deepEqual(destinations,['#/orders/web%3Aw1']);
    assert.equal(calls.some(c=>c.path.endsWith('/action')),false,'opening the row only navigates');
    // Explicit GHN management from the CRM detail still opens the action dialog.
    Object.assign(globalThis,{location:{hash:'#/pos?webOrderId=w1'}});await ui.load();
    let dlg = doc.body.children.at(-1)!;
    assert.ok(!dlg.querySelectorAll('button').some(b => b.textContent === 'Hoàn thành'));
    assert.match(dlg.textContent,/cần đối soát chứng từ nhập\/xuất/);
    await dlg.querySelectorAll('button').find(b => b.textContent === 'Huỷ đơn')!.fire('click');
    dlg = doc.body.children.at(-1)!;
    const form = dlg.querySelectorAll('form')[0]!, reason = dlg.querySelectorAll('textarea')[0]!;
    await form.fire('submit');
    assert.equal(calls.some(c => c.path.endsWith('/action')), false, 'chưa nhập lý do thì không gửi');
    assert.match(dlg.textContent, /Nhập lý do huỷ đơn/);
    reason.value = 'Khách đổi ý'; await form.fire('submit'); await new Promise(r => setTimeout(r, 0));
    assert.deepEqual(calls.find(c => c.path.endsWith('/action'))!.body, { action: 'cancel', reason: 'Khách đổi ý' });
  } finally { Object.assign(globalThis, { document: prevDoc, window: prevWin,location:prevLocation }); }
});

test('POS board opens website documents and saved POS orders with click, Enter and Space', async () => {
  const previousDocument=globalThis.document,previousWindow=globalThis.window;
  Object.assign(globalThis,{document:doc,window:{addEventListener(){}}});
  try{
    const root=new Element('section'),destinations:string[]=[],requests:{path:string;method:string}[]=[];
    const orders=[
      {id:'lock-row /#?',source:'lock',external:true},
      {id:'minhlong-row',source:'minhlong',external:true},
      {id:'pos-order /#?',source:'crm',external:false},
    ].map((order,i)=>({...order,orderNo:'2159'+i,customerName:'Khách thử',total:1000,bucket:'waiting_delivery',paymentStatus:'debt'}));
    const api=async(path:string,method='GET')=>{
      requests.push({path,method});
      if(path.startsWith('/pos/options'))return{registers:[{id:'r',name:'Quầy',pricePolicyId:'vat'}],current:null,shifts:[],templates:[],policies:[]};
      if(path.startsWith('/pos/catalog'))return{products:[],nextOffset:null};
      if(path.startsWith('/pos/orders'))return{registerId:'r',registers:[],counts:{all:3,web:2},orders,owners:[],totals:[]};
      throw Error(path);
    };
    const ui=initPos({root,api,toast(){},user:()=>({id:'emp',name:'NV'}),go:(href:string)=>destinations.push(href)});
    await ui.load();
    const rows=root.querySelectorAll('div').filter(row=>row.className==='pos-order-row'),beforeDialogs=doc.body.children.length;
    assert.equal(rows.length,3);
    for(const [i,row]of rows.entries()){
      const order=orders[i]!,href=order.external?'#/orders/'+encodeURIComponent('web:'+order.id):'#/pos?orderId='+encodeURIComponent(order.id);
      await row.fire('click');await row.fire('keydown',{key:'Enter'});await row.fire('keydown',{key:' '});
      assert.deepEqual(destinations.slice(-3),[href,href,href]);
      const count=destinations.length;await row.fire('keydown',{key:'Escape'});assert.equal(destinations.length,count);
    }
    assert.equal(doc.body.children.length,beforeDialogs,'row activation does not open the old web modal');
    assert.ok(requests.every(request=>request.method==='GET'),'navigation does not create or change a shipment');
  }finally{Object.assign(globalThis,{document:previousDocument,window:previousWindow});}
});

test('quick GHN opens the existing form only for pending web orders and never navigates or creates a shipment on open', async () => {
  const previousDocument=globalThis.document,previousWindow=globalThis.window;
  Object.assign(globalThis,{document:doc,window:{addEventListener(){}}});
  try{
    const root=new Element('section'),destinations:string[]=[],requests:{path:string;method:string;body:any}[]=[];
    const orders=[
      {id:'lock-quick',source:'lock',external:true,actionsAvailable:true,bucket:'pending'},
      {id:'ml-quick',source:'minhlong',external:true,actionsAvailable:true,bucket:'pending',ghnDirect:true,suggestedCod:0},
      {id:'no-config',source:'lock',external:true,actionsAvailable:false,bucket:'pending'},
      {id:'existing',source:'lock',external:true,actionsAvailable:true,bucket:'pending',ghnOrderCode:'GYEXIST'},
      {id:'waiting',source:'lock',external:true,actionsAvailable:true,bucket:'waiting_delivery'},
      {id:'completed',source:'lock',external:true,actionsAvailable:true,bucket:'completed'},
      {id:'cancelled',source:'lock',external:true,actionsAvailable:true,bucket:'cancelled'},
      {id:'crm',source:'crm',external:false,actionsAvailable:true,bucket:'pending'},
    ].map((o,i)=>({...o,orderNo:'QUICK'+i,customerName:'Khách thử',total:1000,paymentStatus:'debt',lines:'[]'}));
    const api=async(path:string,method='GET',body?:any)=>{
      requests.push({path,method,body});
      if(path.startsWith('/pos/options'))return{registers:[{id:'r',name:'Quầy',pricePolicyId:'vat'}],current:null,shifts:[],templates:[],policies:[]};
      if(path.startsWith('/pos/catalog'))return{products:[],nextOffset:null};
      if(path.startsWith('/pos/orders'))return{registerId:'r',registers:[],counts:{all:orders.length},orders,owners:[],totals:[]};
      if(path.startsWith('/pos/web-orders/')&&body?.action==='locations')return{locations:[]};
      throw Error(path);
    };
    await initPosDirect({root,api,toast(){},user:()=>({id:'emp'}),go:(href:string)=>destinations.push(href)}).load();
    const rows=root.querySelectorAll('div').filter(n=>n.className==='pos-order-row');
    for(const [i,row]of rows.entries()){
      const actions=row.querySelectorAll('button').filter(n=>n.className.includes('pos-order-quick-ghn'));
      assert.equal(actions.length,i<2?1:0,orders[i]!.id);
      if(i>=2)continue;
      const b=actions[0]!,before=doc.body.children.length;
      let stopped=false;
      await b.fire('keydown',{key:'Enter',stopPropagation(){stopped=true;}});assert.equal(stopped,true);
      await b.fire('click',{stopPropagation(){stopped=true;}});
      assert.equal(b.disabled,true);assert.equal(doc.body.children.length,before+1);
      const dialog=doc.body.children.at(-1)!;assert.ok(dialog.textContent.includes('Hoàn thiện địa chỉ GHN · '+orders[i]!.orderNo));
      await b.fire('click');assert.equal(doc.body.children.length,before+1,'repeat activation must not open another form');
      await dialog.fire('close');assert.equal(b.disabled,false,'closing the form unlocks its own row action');
    }
    await new Promise(resolve=>setTimeout(resolve,0));
    assert.deepEqual(destinations,[]);
    assert.equal(requests.some(r=>r.path.startsWith('/orders/')),false,'quick handling does not load CRM detail');
    assert.ok(requests.filter(r=>r.method!=='GET').every(r=>r.body?.action==='locations'),'opening only loads address choices; it never confirms shipping or payment');
    await rows[0]!.fire('click');assert.deepEqual(destinations,['#/orders/web%3Alock-quick']);
  }finally{Object.assign(globalThis,{document:previousDocument,window:previousWindow});}
});

test('POS displays GHN codes and carrier statuses without inferring payment or querying GHN', async () => {
  const previousDocument = globalThis.document, previousWindow = globalThis.window;
  Object.assign(globalThis, { document: doc, window: { addEventListener() {} } });
  try {
    const root = new Element('section'), requests: string[] = [];
    const orders = [
      { external: true, source: 'lock', ghnOrderCode: 'GYMR68EC', ghnStatus: 'delivered' },
      { external: true, source: 'minhlong', ghnOrderCode: 'ML123', ghnStatus: 'ready_to_pick' },
      { external: true, ghnOrderCode: '', ghnStatus: 'delivered' },
      { fulfillmentMode: 'cod', ghnShipments: [{ trackingCode: 'COD1', trackingStatus: 'returned' }, { trackingCode: 'COD2', trackingStatus: '' }] },
      { fulfillmentMode: 'counter', ghnShipments: [] },
      { external: true, ghnOrderCode: '<img src=x>', ghnStatus: 'new_carrier_status' },
      { fulfillmentMode: 'cod', ghnShipments: [] },
    ].map((o, i) => ({ ...o, id: String(i), orderNo: 'POS' + i, customerName: 'Khách', total: 100, bucket: 'completed', paymentStatus: 'debt' }));
    const api = async (path: string) => {
      requests.push(path);
      if (path.startsWith('/pos/options')) return { registers: [{ id: 'r', name: 'Quầy' }], current: null, shifts: [], templates: [], policies: [] };
      if (path.startsWith('/pos/catalog')) return { products: [], nextOffset: null };
      if (path.startsWith('/pos/orders')) return { registerId: 'r', registers: [], counts: { all: orders.length }, orders, owners: [], totals: [] };
      throw Error(path);
    };
    await initPos({ root, api, toast() {}, user: () => ({ id: 'emp' }), go() {} }).load();
    const rows = root.querySelectorAll('div').filter(n => n.className === 'pos-order-row');
    assert.deepEqual(rows.map(row => row.querySelectorAll('small').map(n => n.textContent)), [
      ['GHN GYMR68EC · Đã giao thành công'], ['GHN ML123 · Chờ lấy hàng'], ['Chưa có mã GHN · Đã giao thành công'],
      ['GHN COD1 · Đã hoàn hàng', 'GHN COD2 · Chưa cập nhật trạng thái GHN'], [],
      ['GHN <img src=x> · new_carrier_status'], ['Chưa tạo GHN'],
    ]);
    assert.equal(rows[5]!.querySelectorAll('img').length, 0, 'carrier values are text, not HTML');
    assert.equal(requests.some(path => /ghn|\/orders\//.test(path)), false);
    assert.ok(rows[0]!.textContent.includes('Còn nợ'), 'delivery does not imply payment');
  } finally { Object.assign(globalThis, { document: previousDocument, window: previousWindow }); }
});

test('POS first page and order board are usable while the full stock snapshot is still pending', async () => {
  const previousDocument = globalThis.document, previousWindow = globalThis.window, originalTimer = globalThis.setTimeout;
  const timers: ReturnType<typeof setTimeout>[] = [], scheduled: number[] = [];
  Object.assign(globalThis, { document: doc, window: { addEventListener() {} }, setTimeout: (fn: () => void, ms: number) => { const timer = originalTimer(fn, ms); timers.push(timer); scheduled.push(ms); return timer; } });
  let release: (value: object) => void = () => {};
  const gate = new Promise(resolve => { release = resolve; });
  let releasePage: (value: object) => void = () => {};
  const pageGate = new Promise(resolve => { releasePage = resolve; });
  try {
    const root = new Element('section'), calls: string[] = [];
    const product = { sku: 'FAST', name: 'Bình thử', price: 1000, available: 5, onHand: 5, reserved: 0, scanCodes: ['FAST', '893FAST'], stockAsOf: '2026-11-04T00:02:00Z', stockSources: { vigifts: { qty: 0 }, supplier: { qty: 0 }, incoming: { qty: 0, orders: [] } } };
    const api = async (path: string) => {
      calls.push(path);
      if (path.startsWith('/pos/options')) return { stockSnapshotVersion: 1, registers: [{ id: 'r', name: 'Quầy', pricePolicyId: 'vat' }], current: { id: 's', registerId: 'r', memberId: 'emp' }, shifts: [], templates: [], policies: [] };
      if (path.startsWith('/pos/catalog')) return pageGate;
      if (path.startsWith('/pos/orders')) return { registerId: 'r', registers: [], counts: { all: 0 }, orders: [], owners: [], totals: [] };
      if (path.startsWith('/pos/stock-snapshot')) return gate;
      throw Error(path);
    };
    const ui = initPos({ root, api, toast() {}, user: () => ({ id: 'emp' }), go() {} });
    const loading = ui.load();
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(calls.some(path => path.startsWith('/pos/stock-snapshot')), false, 'no preload before first page');
    assert.equal(scheduled.includes(30000), false, 'periodic refresh cannot jump ahead of the first page');
    releasePage({ products: [product], nextOffset: null });
    const ready = await Promise.race([loading.then(() => true), new Promise(resolve => setTimeout(() => resolve(false), 500))]);
    assert.equal(ready, true, 'initial load must not await the large snapshot');
    assert.ok(calls[0]!.startsWith('/pos/options?stock=0'));
    const page = calls.find(path => path.startsWith('/pos/catalog'))!;
    assert.equal(new URLSearchParams(page.split('?')[1]).get('limit'), '60');
    assert.ok(calls.some(path => path.startsWith('/pos/orders')));
    assert.ok(calls.some(path => path.startsWith('/pos/stock-snapshot') && path.includes('background=1') && path.includes('metadata=2')));
    const card = root.querySelectorAll('button').find(n => n.className === 'pos-product')!;
    assert.equal(card.disabled, false); assert.match(card.textContent, /Còn 5/);
    release({ version: 1, registerId: 'r', pricePolicyId: 'vat', warehouseReady: true, asOf: '2026-11-04T00:01:00Z', catalog: [{ sku: 'FAST', name: 'Bình thử' }], rows: [['FAST', 1000, 0, 0, ['FAST']]] });
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.match(root.querySelectorAll('button').find(n => n.className === 'pos-product')!.textContent, /Còn 5/, 'older preload does not overwrite newer page stock');
  } finally {
    releasePage({ products: [], nextOffset: null });
    release({});
    for (const timer of timers) clearTimeout(timer);
    Object.assign(globalThis, { document: previousDocument, window: previousWindow, setTimeout: originalTimer });
  }
});

test('nút thao tác GHN tự động áp dụng giống nhau cho quầy Lock và Minh Long', () => {
  assert.equal(isAutoGhnRegister('CỬA HÀNG LOCKNLOCK CẦN THƠ'), true);
  assert.equal(isAutoGhnRegister('Showroom Gốm Sứ Minh Long Cần Thơ'), true);
  assert.equal(isAutoGhnRegister('Quầy Bách Ngân'), false);
});

for (const mobile of [true, false]) test(`POS ${mobile ? 'mobile phân trang' : 'desktop nối trang'}: số ô bị giới hạn đúng, chuyển trang không mất giỏ`, async () => {
  const prevDoc = globalThis.document, prevWin = globalThis.window;
  Object.assign(globalThis, { document: doc, window: { addEventListener() {}, matchMedia: () => ({ matches: mobile }) } });
  try {
    const root = new Element('section'), catalogs: URLSearchParams[] = [];
    const product = (i: number) => ({ sku: 'SP'+i, name: 'Sản phẩm '+i, price: 1000, available: 10 });
    const api = async (path: string) => {
      if (path.startsWith('/pos/options')) return {registers:[{id:'r',name:'Quầy',pricePolicyId:'vat'}],current:{id:'s',registerId:'r',memberId:'emp'},shifts:[],templates:[],policies:[]};
      if (path.startsWith('/pos/catalog')) {
        const q = new URLSearchParams(path.split('?')[1]); catalogs.push(q);
        const offset=Number(q.get('offset')),limit=Number(q.get('limit'));
        return {products:Array.from({length:limit},(_,i)=>product(offset+i)),nextOffset:offset+limit<400?offset+limit:null};
      }
      if (path==='/pos/preview') return {...sample,lines:[{...sample.lines[0],sku:'SP0'}]};
      return {orders:[],counts:{}};
    };
    const ui=initPos({api,root,toast(){},user:()=>({id:'emp',perms:['pos.sell']}),confirmBox:async()=>true,go(){}});
    await ui.load();
    const products=()=>root.querySelectorAll('button').filter(b=>b.className==='pos-product');
    assert.equal(root.querySelectorAll('button').find(b=>b.className.includes('pos-mobile-cart-open'))!.disabled,false,'customer/order shortcut works with an empty cart');
    const grid=root.querySelectorAll('div').find(x=>x.className==='pos-grid')!;
    const next=root.querySelectorAll('button').find(x=>x.textContent===(mobile?'Trang tiếp ›':'Xem thêm sản phẩm'))!;
    const previous=root.querySelectorAll('button').find(x=>x.textContent==='‹ Trang trước')!;
    assert.equal(products().length,mobile?20:60);
    await products()[0]!.fire('click');
    assert.equal(products()[0]!.attributes['aria-pressed'],'true');
    await next.fire('click');
    assert.equal(products().length,mobile?20:120);
    assert.equal(catalogs.at(-1)!.get('offset'),mobile?'20':'60');
    if(mobile){
      await previous.fire('click');
      assert.equal(products().length,20);
      assert.equal(products()[0]!.attributes['aria-pressed'],'true','paging preserves the selected cart');
      assert.equal(previous.hidden,true);
      const count=catalogs.length;
      Object.assign(grid,{scrollTop:900,clientHeight:200,scrollHeight:1000});
      for(let i=0;i<6;i++)await grid.fire('scroll');
      await new Promise(r=>setTimeout(r,0));
      assert.equal(catalogs.length,count,'scrolling never requests more mobile products');
      await root.querySelectorAll('button').find(b=>b.dataset.filter==='out')!.fire('click');
      await new Promise(r=>setTimeout(r,0));
      assert.equal(catalogs.length,count,'sparse stock filters never scan additional mobile pages');
    }
    await new Promise(r=>setTimeout(r,250)); // settle the cart preview before restoring the DOM
  } finally { Object.assign(globalThis,{document:prevDoc,window:prevWin}); }
});

test('POS desktop/mobile typing previews only show allowed brands before live hydration completes',async()=>{
 const prevDoc=globalThis.document,prevWin=globalThis.window;Object.assign(globalThis,{document:doc,window:{addEventListener(){}}});
 try{for(const mobile of [false,true])for(const [registerName,expected]of [['Quầy Lock','LOCK'],['Quầy Minh Long','ML']]){
  Object.assign(globalThis,{window:{addEventListener(){},matchMedia:()=>({matches:mobile,addEventListener(){}})}});
  const root=new Element('section'),calls:string[]=[],products=[{sku:'LOCK',name:'Bình Lock&Lock',brand:'Lock&Lock',price:100},{sku:'ML',name:'Bộ trà',brand:'LYS',price:100},{sku:'OTHER',name:'Bình Lock Minh Long',brand:'Sunhouse',price:100},{sku:'BLANK',name:'Bình Lock',brand:'',price:100}];let release:(v:any)=>void=()=>{};
  const gate=new Promise(resolve=>release=resolve);
  const api=async(path:string)=>{calls.push(path);if(path.startsWith('/pos/options'))return{registers:[{id:'r',name:registerName,pricePolicyId:'vat'}],current:{id:'s',registerId:'r',memberId:'emp'},shifts:[],templates:[],policies:[]};if(path.startsWith('/pos/catalog'))return new URLSearchParams(path.split('?')[1]).get('q')?gate:{products:[],nextOffset:null};throw Error(path);};
  const ui=initPos({api,root,user:()=>({id:'emp',role:'manager'}),toast(){},go(){},confirmBox:async()=>true,localSearch:(q:string)=>q?products:[]});await ui.load();
  const input=root.querySelectorAll('input').find(n=>n.attributes['aria-label']==='Tìm hoặc quét sản phẩm')!;input.value='b';await input.fire('input');await new Promise(r=>setTimeout(r,90));
  assert.deepEqual(root.querySelectorAll('button').filter(n=>n.className==='pos-product').map(n=>n.dataset.sku),[expected]);
  assert.ok(calls.some(p=>p.includes('&q=b')),'without full stock preload the server ranks every match before pagination');
  release({products:products.filter(p=>p.sku===expected).map(p=>({...p,available:4})),nextOffset:null});await new Promise(r=>setTimeout(r,20));
 }}finally{Object.assign(globalThis,{document:prevDoc,window:prevWin});}
});

// Deferred API replies exercise scanner races without a production session.
async function scanFixture(catalog: (path: string) => any) {
 const root=new Element('section'),calls:any[]=[],toasts:string[]=[];
 const api=async(path:string,method='GET',body?:any)=>{calls.push({path,method,body});
  if(path.startsWith('/pos/options'))return {registers:[{id:'r',name:'Quầy 1',pricePolicyId:'vat',secondPricePolicyId:'retail'}],current:{id:'s',registerId:'r',memberId:'emp'},shifts:[],templates:[],policies:[]};
  if(path.startsWith('/pos/catalog'))return catalog(path);
  if(path==='/pos/preview')return {...sample,lines:[{...sample.lines[0],sku:'001'}]};
  throw Error(path);
 };
 const ui=initPos({api,root,toast:(s:string)=>toasts.push(s),user:()=>({id:'emp',name:'NV',perms:['pos.sell']}),confirmBox:async()=>true,go(){}});await ui.load();
 const input=root.querySelectorAll('input').find(i=>i.attributes['aria-label']==='Tìm hoặc quét sản phẩm')!;
 const scanButton=root.querySelectorAll('button').find(b=>b.textContent==='Quét mã')!;
 const status=root.querySelectorAll('p').find(p=>p.className==='pos-scan-status')!;
 return {root,calls,toasts,input,scanButton,status};
}
const scanProduct={sku:'001',name:'Ly',unit:'cái',price:108000,available:10,scanCodes:['001','8930001']};
test('POS cached scan adds immediately, allows a deliberate repeat, and does not reload the catalog',async()=>{
 const prevDoc=globalThis.document,prevWin=globalThis.window;Object.assign(globalThis,{document:doc,window:{addEventListener(){}}});
 try{
  const f=await scanFixture(()=>({products:[scanProduct],nextOffset:null}));const before=f.calls.filter(c=>c.path.startsWith('/pos/catalog')).length;
  f.input.value='8930001';await f.input.fire('keydown',{key:'Enter'});
  assert.equal(f.input.value,'');assert.match(f.root.textContent,/1 món/);await new Promise(r=>setTimeout(r,0));assert.match(f.status.textContent,/Đã thêm 001/);
  f.input.value='8930001';await f.input.fire('keydown',{key:'Enter'});await new Promise(r=>setTimeout(r,230));
  assert.equal(f.calls.filter(c=>c.path.startsWith('/pos/catalog')).length,before,'preloaded price/availability avoids a scan request and full catalog reload');
  assert.equal(f.calls.filter(c=>c.path==='/pos/preview').at(-1).body.rows[0].qty,2);
  assert.equal(f.scanButton.disabled,false);assert.equal(f.input.attributes['aria-busy'],'false');
 }finally{Object.assign(globalThis,{document:prevDoc,window:prevWin});}
});
test('POS pending scan shows progress, ignores the same code until done, and unlocks after errors',async()=>{
 const prevDoc=globalThis.document,prevWin=globalThis.window;Object.assign(globalThis,{document:doc,window:{addEventListener(){}}});
 try{
  let resolve:any,reject:any;
  const f=await scanFixture(path=>new URLSearchParams(path.split('?')[1]).get('q')?new Promise((a,b)=>{resolve=a;reject=b;}):{products:[],nextOffset:null});
  f.input.value='8930001';await f.input.fire('keydown',{key:'Enter'});assert.match(f.status.textContent,/Đang xử lý mã 8930001/);assert.equal(f.scanButton.disabled,true);assert.equal(f.input.attributes['aria-busy'],'true');
  f.input.value='8930001';await f.input.fire('keydown',{key:'Enter'});assert.equal(f.calls.filter(c=>c.path.includes('q=8930001')).length,1);
  resolve({products:[scanProduct],exactSku:'001',nextOffset:null});await new Promise(r=>setTimeout(r,230));assert.equal(f.calls.filter(c=>c.path==='/pos/preview').at(-1).body.rows[0].qty,1);assert.equal(f.scanButton.disabled,false);
  f.input.value='ERROR';await f.input.fire('keydown',{key:'Enter'});reject(Error('Mất kết nối'));await new Promise(r=>setTimeout(r,0));assert.equal(f.scanButton.disabled,false);assert.equal(f.input.attributes['aria-busy'],'false');assert.equal(f.input.value,'ERROR');assert.equal(f.toasts.at(-1),'Mất kết nối');
 }finally{Object.assign(globalThis,{document:prevDoc,window:prevWin});}
});
test('POS stale scan snapshots require a new exact lookup; fresh zero stock is never added',async()=>{
 const prevDoc=globalThis.document,prevWin=globalThis.window,originalNow=Date.now;Object.assign(globalThis,{document:doc,window:{addEventListener(){}}});
 try{
  let now=originalNow();Date.now=()=>now;
  const f=await scanFixture(path=>{const q=new URLSearchParams(path.split('?')[1]).get('q');return {products:[{...scanProduct,available:q?0:10}],exactSku:q?'001':null,nextOffset:null};});
  now+=15001;f.input.value='8930001';await f.input.fire('keydown',{key:'Enter'});await new Promise(r=>setTimeout(r,0));
  assert.ok(f.calls.some(c=>c.path.includes('q=8930001')&&c.path.includes('scan=1')));assert.match(f.toasts.at(-1)!,/hết hàng/);assert.ok(!f.calls.some(c=>c.path==='/pos/preview'));assert.equal(f.input.value,'8930001');
 }finally{Date.now=originalNow;Object.assign(globalThis,{document:prevDoc,window:prevWin});}
});

async function filterFeedbackFixture(complete=false){
 const root=new Element('section'),calls:string[]=[],prevDoc=globalThis.document,prevWin=globalThis.window;
 Object.assign(globalThis,{document:doc,window:{addEventListener(){}}});
 let owner='emp',delay=false,resolve!:(d:any)=>void,reject!:(e:any)=>void;
 const data=(label='OLD')=>({registerId:'r',registers:[],counts:{all:complete?1:200,web:1,completed:1},owners:[],totals:[],totalOrders:complete?1:200,nextOffset:complete?null:100,orders:[{id:label,orderNo:label,customerName:'Khách',total:100,ownerName:'NV',bucket:'pending',orderSource:'web',external:true,paymentStatus:'unknown',currency:'VND'}]});
 const ui=initPos({root,user:()=>({id:owner}),toast(){},go(){},confirmBox:async()=>true,api:async(path:string)=>{
  if(path.startsWith('/pos/options'))return{registers:[{id:'r',name:'Quầy',pricePolicyId:'vat'}],current:null,shifts:[],templates:[],policies:[]};
  if(path.startsWith('/pos/catalog'))return{products:[],nextOffset:null};
  if(path.startsWith('/pos/orders')){calls.push(path);if(delay)return new Promise((yes,no)=>{resolve=yes;reject=no;});return data(owner==='emp'?'OLD':'NEW OWNER');}
  throw Error(path);
 }});await ui.load();
 const board=()=>root.querySelectorAll('*').find(n=>n.className==='pos-card pos-order-board')!;
 const chip=(status:string)=>root.querySelectorAll('button').find(n=>n.dataset.orderStatus===status)!;
 return{root,ui,calls,board,chip,data,takeResolve:()=>resolve,setOwner:(value:string)=>owner=value,setDelay:(v:boolean)=>delay=v,resolve:(d:any)=>resolve(d),reject:(e:any)=>reject(e),restore:()=>Object.assign(globalThis,{document:prevDoc,window:prevWin})};
}
test('order chips show loading immediately, guard double clicks and keep search usable while API is slow',async()=>{
 const f=await filterFeedbackFixture();try{
  f.setDelay(true);await f.chip('web').fire('click');assert.equal(f.board().attributes['aria-busy'],'true');assert.equal(f.chip('web').attributes['aria-pressed'],'true');assert.equal(f.chip('web').disabled,true);assert.match(f.board().textContent,/Đang lọc: Đơn web/);
  await f.chip('web').fire('click');await f.chip('completed').fire('click');assert.equal(f.calls.length,2);
  const search=f.root.querySelectorAll('input').find(n=>n.attributes['aria-label']==='Tìm đơn hàng cửa hàng')!;assert.equal(search.disabled,false);
  f.resolve({...f.data('WEB'),totalOrders:1,nextOffset:null});await new Promise(r=>setTimeout(r,0));assert.equal(f.board().attributes['aria-busy'],'false');assert.equal(f.chip('web').disabled,false);assert.match(f.board().textContent,/WEB/);
 }finally{f.restore();}
});
test('failed order filter keeps the confirmed result and offers a working retry for the requested filter',async()=>{
 const f=await filterFeedbackFixture();try{
  f.setDelay(true);await f.chip('web').fire('click');f.reject(Error('Mất mạng thử nghiệm'));await new Promise(r=>setTimeout(r,0));assert.equal(f.board().attributes['aria-busy'],'false');assert.equal(f.chip('all').attributes['aria-pressed'],'true');assert.match(f.board().textContent,/Chưa đổi được bộ lọc/);assert.match(f.board().textContent,/OLD/);
  await f.root.querySelectorAll('button').find(n=>n.textContent==='Thử lại')!.fire('click');assert.match(f.calls.at(-1)!,/status=web/);assert.equal(f.calls.length,3);f.resolve({...f.data('RETRIED'),totalOrders:1,nextOffset:null});await new Promise(r=>setTimeout(r,0));assert.match(f.board().textContent,/RETRIED/);assert.equal(f.chip('web').attributes['aria-pressed'],'true');
 }finally{f.restore();}
});

test('complete order board switches status chips locally without another server request',async()=>{
 const f=await filterFeedbackFixture(true);try{await f.chip('web').fire('click');await f.chip('completed').fire('click');await f.chip('all').fire('click');assert.equal(f.calls.length,1);assert.equal(f.board().attributes['aria-busy'],'false');assert.equal(f.chip('all').attributes['aria-pressed'],'true');}finally{f.restore();}
});
test('typing while a filter is loading preserves the query and drops the older response',async()=>{
 const f=await filterFeedbackFixture();try{f.setDelay(true);await f.chip('web').fire('click');const old=f.takeResolve(),search=f.root.querySelectorAll('input').find(n=>n.attributes['aria-label']==='Tìm đơn hàng cửa hàng')!;search.value='Từ khoá mới';await search.fire('input');await new Promise(r=>setTimeout(r,280));assert.equal(f.calls.length,3);const latest=f.takeResolve();old(f.data('STALE RESULT'));await new Promise(r=>setTimeout(r,0));assert.equal(search.value,'Từ khoá mới');assert.equal(f.board().attributes['aria-busy'],'true');latest(f.data('LATEST RESULT'));await new Promise(r=>setTimeout(r,0));assert.match(f.board().textContent,/LATEST RESULT/);assert.ok(!f.board().textContent.includes('STALE RESULT'));}finally{f.restore();}
});
test('old account order request cannot replace the new account result',async()=>{
 const f=await filterFeedbackFixture();try{f.setDelay(true);await f.chip('web').fire('click');const old=f.takeResolve();f.setOwner('other');f.setDelay(false);await f.ui.load();old(f.data('OLD ACCOUNT RESULT'));await new Promise(r=>setTimeout(r,0));assert.match(f.board().textContent,/NEW OWNER/);assert.ok(!f.board().textContent.includes('OLD ACCOUNT RESULT'));assert.equal(f.board().attributes['aria-busy'],'false');}finally{f.restore();}
});


test('K80 store identity and bank details stay scoped to the supplied register',()=>{
 const qr={url:'https://img.vietqr.io/image/acb-demo.png',amount:sample.total,content:'TT SAMPLE'};
 for(const name of ['CỬA HÀNG LOCKNLOCK CẦN THƠ','Showroom Gốm Sứ Minh Long Cần Thơ']){
  const register={name,address:'Địa chỉ '+name,phone:'SĐT '+name,bankCode:'ACB',bankAccount:'TK '+name,bankAccountName:'Chủ TK '+name};
  const bill=buildPosPrint(doc,{...sample,register,customerPhone:'0900000000',temporary:true,qr});
  assert.equal(bill.querySelectorAll('img')[0].alt,name.includes('LOCK')?'LocknLock':'Minh Long');
  for(const value of Object.values(register))assert.ok(bill.textContent.includes(value));
  assert.match(bill.textContent,/SĐT khách:0900000000/);assert.match(bill.textContent,/QUÉT MÃ QR THANH TOÁN/);
  assert.ok(!bill.textContent.includes('tự động xuất'));assert.ok(!bill.textContent.includes('1801234567'));
 }
 const unpaid=buildPosPrint(doc,{...sample,paid:false,method:'transfer',qr});assert.match(unpaid.textContent,/CHƯA THU TIỀN/);assert.ok(!unpaid.textContent.includes('ĐÃ THU TIỀN'));
});
test('typed POS search promotes stock from beyond the first page and keeps sold-out products visible',async()=>{
 const previousDocument=globalThis.document,previousWindow=globalThis.window;
 const refreshers:(()=>void)[]=[];const timers:ReturnType<typeof setTimeout>[]=[];const originalTimer=globalThis.setTimeout;
 Object.assign(globalThis,{document:doc,window:{addEventListener(){}},setTimeout:(fn:()=>void,ms:number)=>{if(ms===30000)refreshers.push(fn);const t=originalTimer(fn,ms);timers.push(t);return t;}});
 try{
  const root=new Element('section');const items=Array.from({length:65},(_,i)=>({sku:'LHC32-'+String(i).padStart(3,'0'),name:'LHC32 bình '+i,brand:'Lock',price:1000,available:i===64?5:0,onHand:i===64?5:0,reserved:0}));
  const snapshot={version:1,registerId:'r',pricePolicyId:'vat',warehouseReady:true,asOf:'2099-01-01T00:00:00Z',catalog:items,rows:items.map(p=>[p.sku,p.price,p.onHand,0,[]])};
  const api=async(path:string)=>{
   if(path.startsWith('/pos/options'))return{registers:[{id:'r',name:'Quầy',pricePolicyId:'vat'}],current:{id:'s',registerId:'r',memberId:'emp'},shifts:[],templates:[],policies:[],stockSnapshot:snapshot};
   if(path.startsWith('/pos/stock-snapshot'))return snapshot;
   if(path.startsWith('/pos/catalog')){const q=new URLSearchParams(path.split('?')[1]);return{products:q.has('skus')?items.filter(p=>q.get('skus')!.split(',').includes(p.sku)):items.slice(0,60),nextOffset:60};}
   return{orders:[],counts:{}};
  };
  const ui=initPos({root,api,toast(){},user:()=>({id:'emp'}),go(){},localSearch:()=>items});await ui.load();
  const input=root.querySelectorAll('input').find(n=>n.placeholder==='Nhập tên, mã SKU, barcode')!;
  input.value='lhc32';await input.fire('input');await new Promise(r=>originalTimer(r,350));
  const cards=root.querySelectorAll('button').filter(n=>n.className==='pos-product');
  assert.equal(cards[0]!.dataset.sku,'LHC32-064','available match after item 60 must reach page one');
  assert.ok(cards.some(n=>n.dataset.sku==='LHC32-000'),'sold-out matches remain selectable results (disabled for sale)');
  snapshot.asOf='2099-01-01T00:01:00Z';snapshot.rows=items.map((p,i)=>[p.sku,p.price,i===0?7:0,0,[]]);
  await refreshers[0]!();
  const after=root.querySelectorAll('button').filter(n=>n.className==='pos-product');
  assert.equal(after[0]!.dataset.sku,'LHC32-064','stock refresh cannot move page membership');
  assert.match(after[0]!.textContent,/Hết tại kho bán/,'quantities still refresh');
  await root.querySelectorAll('button').find(n=>n.textContent==='Xem thêm sản phẩm')!.fire('click');
  const all=root.querySelectorAll('button').filter(n=>n.className==='pos-product').map(n=>n.dataset.sku);
  assert.equal(all.length,65);assert.equal(new Set(all).size,65,'no missing or repeated SKU after stock crosses ranking groups');

 }finally{for(const timer of timers)clearTimeout(timer);Object.assign(globalThis,{document:previousDocument,window:previousWindow,setTimeout:originalTimer});}
});

test('API search retains its source after preload arrives; changed API order restarts explicitly',async()=>{
 const prevDoc=globalThis.document,prevWin=globalThis.window,originalTimer=globalThis.setTimeout;
 const timers:ReturnType<typeof setTimeout>[]=[];
 Object.assign(globalThis,{document:doc,window:{addEventListener(){}},setTimeout:(fn:()=>void,ms:number)=>{const t=originalTimer(fn,ms);timers.push(t);return t;}});
 let release:(v:any)=>void=()=>{};const snapshot=new Promise(r=>release=r);
 try{
  const root=new Element('section'),calls:string[]=[],messages:string[]=[];
  const items=Array.from({length:65},(_,i)=>({sku:'LHC32-'+i,name:'Bình '+i,brand:'Lock',price:1000,available:1}));let changed=false;
  const api=async(path:string)=>{calls.push(path);
   if(path.startsWith('/pos/options'))return{stockSnapshotVersion:1,registers:[{id:'r',name:'Quầy',pricePolicyId:'vat'}],current:{id:'s',registerId:'r',memberId:'emp'},shifts:[],templates:[],policies:[]};
   if(path.startsWith('/pos/stock-snapshot'))return snapshot;
   if(path.startsWith('/pos/catalog')){const q=new URLSearchParams(path.split('?')[1]),offset=Number(q.get('offset'));if(changed&&offset)return{products:[],nextOffset:null,searchRestart:true};return{products:items.slice(offset,offset+60),nextOffset:offset+60,searchVersion:'version-one'};}
   return{orders:[],counts:{}};
  };
  const ui=initPos({root,api,toast:(m:string)=>messages.push(m),user:()=>({id:'emp'}),go(){},localSearch:()=>items});await ui.load();
  const input=root.querySelectorAll('input').find(n=>n.attributes['aria-label']==='Tìm hoặc quét sản phẩm')!;input.value='lhc32';await input.fire('input');await new Promise(r=>originalTimer(r,280));
  release({version:1,registerId:'r',pricePolicyId:'vat',warehouseReady:true,asOf:'2099-01-01T00:00:00Z',catalog:items,rows:items.map((p,i)=>[p.sku,1000,i===64?10:0,0,[]])});await new Promise(r=>originalTimer(r,20));
  const next=root.querySelectorAll('button').find(n=>n.textContent==='Xem thêm sản phẩm')!;await next.fire('click');
  const last=calls.filter(p=>p.startsWith('/pos/catalog')).at(-1)!;assert.ok(last.includes('&q=lhc32'));assert.ok(last.includes('offset=60'));assert.ok(last.includes('searchVersion=version-one'));assert.ok(!last.includes('skus='));
  const cards=()=>root.querySelectorAll('button').filter(n=>n.className==='pos-product');assert.equal(new Set(cards().map(n=>n.dataset.sku)).size,65);assert.equal(cards()[0]!.dataset.sku,'LHC32-0','background refresh keeps IDs in place');
  // Start another API-only search, then model a changed ordering response.
  // The response must discard old pages and notify rather than append duplicates.
  changed=true;
  await next.fire('click');
  assert.ok(messages.some(m=>m.includes('làm mới từ trang đầu')));
 }finally{release({});for(const timer of timers)clearTimeout(timer);Object.assign(globalThis,{document:prevDoc,window:prevWin,setTimeout:originalTimer});}
});
