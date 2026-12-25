import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleDocumentNumber, DOCUMENT_NUMBER_OUT, bundlePosCustomer, POS_CUSTOMER_OUT, bundleQuoteMath, bundleProductSearch, bundleOrderNotes, ORDER_NOTES_OUT, PRODUCT_SEARCH_OUT, QUOTE_MATH_OUT } from '../../scripts/build-trial-ui.ts';
import * as math from '../../src/modules/quotes/domain/quote-math.ts';
import {bundleEarlyOrderSources,EARLY_ORDER_SOURCES_OUT} from '../../scripts/build-trial-ui.ts';

const ui = join(import.meta.dirname, '../../trial-ui');

test('trial-ui/quote-math.js được sinh từ quote-math.ts và chưa cũ (chạy `npm run ui:build` nếu lỗi)', () => {
  assert.equal(readFileSync(DOCUMENT_NUMBER_OUT, 'utf8'), bundleDocumentNumber());
  assert.equal(readFileSync(QUOTE_MATH_OUT, 'utf8'), bundleQuoteMath());
  assert.equal(readFileSync(PRODUCT_SEARCH_OUT, 'utf8'), bundleProductSearch());
  assert.equal(readFileSync(ORDER_NOTES_OUT, 'utf8'), bundleOrderNotes());
  assert.equal(readFileSync(POS_CUSTOMER_OUT, 'utf8'), bundlePosCustomer());
  assert.equal(readFileSync(EARLY_ORDER_SOURCES_OUT, 'utf8'), bundleEarlyOrderSources());
});

test('giao diện tính tiền giống hệt máy chủ trên báo giá ngẫu nhiên', async () => {
  const js = await import(pathToFileURL(QUOTE_MATH_OUT).href);
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  for (let n = 0; n < 500; n++) {
    const doc = {
      type: (['B2B', 'HRC', 'VIGIFTS'] as const)[Math.floor(rnd() * 3)]!, vat: Math.floor(rnd() * 11),
      rows: Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => ({
        qty: Math.floor(rnd() * 500) / (rnd() < .2 ? 4 : 1), price: Math.floor(rnd() * 1e6), printFee: rnd() < .5 ? Math.floor(rnd() * 20000) : 0,
        discountType: rnd() < .5 ? 'amount' as const : 'percent' as const, discount: Math.floor(rnd() * 50), costPrice: Math.floor(rnd() * 5e5),
        ...(rnd() < .2 ? { taxRate: 10 } : {}),
      })),
    };
    assert.deepEqual(js.totals(doc), math.totals(doc));
    assert.deepEqual(js.profit(doc), math.profit(doc));
  }
});

test('trang dùng thử: mọi id mà app.js tra cứu đều có trong index.html; login.html giữ nguyên phần # khi chuyển trang', () => {
  const html = readFileSync(join(ui, 'index.html'), 'utf8'), app = readFileSync(join(ui, 'app.js'), 'utf8');
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
  const used = [...app.matchAll(/\$\('#([\w-]+)'\)/g)].map(m => m[1]!);
  assert.ok(used.length > 50);
  // work tabs are created by orderWorkTabs() and reuse the existing action nodes.
  // Validate exactly those dynamic IDs rather than exempting arbitrary missing DOM nodes.
  const workTabs=app.slice(app.indexOf('function orderWorkTabs('),app.indexOf('function syncOrderPackingButton('));
  assert.match(workTabs,/\[\['delivery','Giao hàng'\],\['packing','Đóng gói'\]\]/);
  assert.match(workTabs,/button\.id='work-tab-'\+key/);
  assert.match(workTabs,/panel\.id='work-panel-'\+key/);
  assert.match(workTabs,/card\.append\(panel\);tabs\.append\(button\)/);
  const dynamicIds=new Set(['work-tab-delivery','work-tab-packing','work-panel-delivery','work-panel-packing']);
  assert.deepEqual(used.filter(id => !ids.has(id)&&!dynamicIds.has(id)), []);
  assert.equal([...dynamicIds].some(id=>ids.has(id)),false,'IDs of dynamic tabs must not be duplicated in static markup');
  // Chuyển trang nằm ở file riêng (CSP không cho script nội tuyến).
  assert.match(readFileSync(join(ui, 'login.html'), 'utf8'), /<script src="login-redirect\.js"><\/script>/);
  assert.match(readFileSync(join(ui, 'login-redirect.js'), 'utf8'), /location\.replace\('index\.html' \+ location\.hash\)/);
});

test('index.html: thẻ mở / đóng khớp nhau và mọi trang (.view) nằm trong <main> (thừa thẻ đóng làm trang bị đẩy xuống dưới)', () => {
  const html = readFileSync(join(ui, 'index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const body = html.slice(html.indexOf('<body'));
  for (const tag of ['div', 'section', 'main', 'aside', 'nav', 'dialog', 'form', 'ul', 'table', 'label'])
    assert.equal((body.match(new RegExp(`<${tag}\\b`, 'g')) ?? []).length, (body.match(new RegExp(`</${tag}>`, 'g')) ?? []).length, `<${tag}> mở / đóng không khớp`);
  // Duyệt thẻ theo thứ tự: mỗi <section class="view"> phải nằm bên trong <main class="main">.
  const stack: string[] = [];
  for (const m of body.matchAll(/<(\/?)(div|section|main|aside|nav|dialog|form)\b([^>]*)>/g)) {
    if (m[1]) { assert.equal(stack.pop()?.split(' ')[0], m[2], `thẻ đóng </${m[2]}> sai chỗ`); continue; }
    if (m[2] === 'section' && /class="view\b/.test(m[3]!)) assert.ok(stack.includes('main main'), `${/id="([^"]+)"/.exec(m[3]!)?.[1]} nằm ngoài <main>`);
    stack.push(`${m[2]} ${/class="([\w-]+)/.exec(m[3]!)?.[1] ?? ''}`);
  }
});


test('quote editor numbering: mixed local history, global server counter and date/type isolation', async () => {
  const app = readFileSync(join(ui, 'app.js'), 'utf8');
  const code = app.slice(app.indexOf('const QUOTE_PREFIX ='), app.indexOf('/** Báo giá mới chưa lưu:'));
  const shared = await import(pathToFileURL(DOCUMENT_NUMBER_OUT).href);
  const state = {quotes:[{quoteNo:'HRC_BG20261022_007'},{quoteNo:'HRC_BG_009_22102026'}]};
  const ctx = {...shared,state,todayIso:()=> '2026-10-22',api:async()=>({quoteNo:'HRC_BG_012_22102026'})};
  const editor = runInNewContext(code+';({nextQuoteNo,refreshQuoteNo,isAutoQuoteNo})',ctx);
  assert.equal(editor.nextQuoteNo('HRC'),'HRC_BG_010_22102026');
  assert.equal(editor.nextQuoteNo('HRC',''),'HRC_BG_010_22102026','date input being cleared keeps the fallback safe');
  await editor.refreshQuoteNo('HRC','2026-10-22');
  assert.equal(editor.nextQuoteNo('HRC'),'HRC_BG_012_22102026');
  assert.equal(editor.nextQuoteNo('B2B'),'B2B_BG_001_22102026');
  assert.equal(editor.nextQuoteNo('HRC','2026-10-23'),'HRC_BG_001_23102026');
  assert.equal(editor.isAutoQuoteNo('CUSTOMER-01','HRC','2026-10-22'),false);
});
