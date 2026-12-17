// Back trên trình duyệt đóng popup trên cùng, không đổi trang (dialog-history.js).
// Chạy: node scripts/testing/dialog-back.mjs   (PLAYWRIGHT_MODULE nếu playwright không nằm trong node_modules)
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = new URL('../../trial-ui/', import.meta.url).pathname, origin = 'http://crm.test';
const html = `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<main id="page"></main><button id="open1">Mở 1</button>
<dialog id="d1"><button id="x1">×</button><button id="open2">Mở 2</button><button id="go">Mở đơn</button><button id="next">Bước sau</button></dialog>
<dialog id="d2"><button id="x2">×</button></dialog><dialog id="d3"><button id="x3">×</button></dialog>
<script type="module">
import { installDialogHistory } from '/dialog-history.js';
const $ = s => document.querySelector(s);
const render = () => { $('#page').textContent = location.hash; };
addEventListener('hashchange', render); render();
$('#open1').onclick = () => $('#d1').showModal();
$('#open2').onclick = () => $('#d2').showModal();
$('#x1').onclick = () => $('#d1').close();
$('#x2').onclick = () => $('#d2').close();
$('#x3').onclick = () => $('#d3').close();
$('#go').onclick = () => { $('#d1').close(); location.hash = '#/c'; };
$('#next').onclick = () => { $('#d1').close(); $('#d3').showModal(); };
$('#d1').addEventListener('cancel', e => { if ($('#d1').dataset.busy) e.preventDefault(); });
installDialogHistory();
window.ready = true;
</script>`;

const browser = await chromium.launch();
try {
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    const context = await browser.newContext({ viewport: { width, height }, ...(width < 500 ? { isMobile: true, hasTouch: true } : {}) });
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: html });
      return route.fulfill({ contentType: 'text/javascript', body: await readFile(root + url.pathname.slice(1)) });
    });
    const page = await context.newPage(); const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const state = () => page.evaluate(() => ({ hash: location.hash, open: [...document.querySelectorAll('dialog[open]')].map(d => d.id) }));
    const back = async () => { await page.goBack({ waitUntil: 'commit' }).catch(() => {}); await page.waitForTimeout(150); };
    const click = async selector => { await page.click(selector); await page.waitForTimeout(150); };
    const at = `[${width}]`;
    // Lịch sử trang: #/a -> #/b.
    await page.goto(origin + '/#/a'); await page.waitForFunction(() => window.ready);
    await page.evaluate(() => { location.hash = '#/b'; }); await page.waitForTimeout(100);

    // 1. Mở popup -> Back: popup đóng, URL trang không đổi; Back nữa lùi về #/a.
    await click('#open1'); await back();
    assert.deepEqual(await state(), { hash: '#/b', open: [] }, at + ' Back đóng popup');
    await back();
    assert.equal((await state()).hash, '#/a', at + ' Back tiếp theo lùi đúng 1 trang');
    await page.goForward(); await page.waitForTimeout(150);
    assert.deepEqual(await state(), { hash: '#/b', open: [] }, at + ' Forward về #/b, không mở lại popup');

    // 2. Đóng bằng × rồi Back: trang lùi đúng 1 bước.
    await click('#open1'); await click('#x1');
    assert.deepEqual(await state(), { hash: '#/b', open: [] });
    await back();
    assert.deepEqual(await state(), { hash: '#/a', open: [] }, at + ' × rồi Back lùi đúng 1 bước');
    await page.goForward(); await page.waitForTimeout(150);

    // 3. Esc rồi Back.
    await click('#open1'); await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    assert.deepEqual((await state()).open, [], at + ' Esc đóng popup');
    await back();
    assert.equal((await state()).hash, '#/a', at + ' Esc rồi Back lùi đúng 1 bước');
    await page.goForward(); await page.waitForTimeout(150);

    // 4. Popup chồng popup: mỗi lần Back đóng một lớp.
    await click('#open1'); await click('#open2');
    assert.deepEqual((await state()).open, ['d1', 'd2']);
    await back();
    assert.deepEqual(await state(), { hash: '#/b', open: ['d1'] }, at + ' Back đóng lớp trên');
    await back();
    assert.deepEqual(await state(), { hash: '#/b', open: [] }, at + ' Back đóng lớp dưới');
    await back();
    assert.equal((await state()).hash, '#/a', at + ' sau khi đóng hết, Back lùi trang');
    await page.goForward(); await page.waitForTimeout(150);
    // Chồng popup, đóng lớp trên bằng ×: Back đóng lớp dưới, không đổi trang.
    await click('#open1'); await click('#open2'); await click('#x2'); await back();
    assert.deepEqual(await state(), { hash: '#/b', open: [] }, at + ' × lớp trên rồi Back đóng lớp dưới');
    await back(); assert.equal((await state()).hash, '#/a'); await page.goForward(); await page.waitForTimeout(150);

    // 5. Popup đang bận chặn đóng: Back không đóng, không đổi trang.
    await click('#open1'); await page.evaluate(() => { document.querySelector('#d1').dataset.busy = '1'; });
    await back();
    assert.deepEqual(await state(), { hash: '#/b', open: ['d1'] }, at + ' popup bận không bị Back đóng');
    await page.evaluate(() => { delete document.querySelector('#d1').dataset.busy; });
    await back();
    assert.deepEqual(await state(), { hash: '#/b', open: [] }, at + ' hết bận thì Back đóng');
    await back(); assert.equal((await state()).hash, '#/a'); await page.goForward(); await page.waitForTimeout(150);

    // 6. Đóng popup rồi đổi trang ngay (điều hướng thật): giữ trang mới; Back về #/b.
    await click('#open1'); await click('#go');
    assert.deepEqual(await state(), { hash: '#/c', open: [] }, at + ' đổi trang từ popup');
    await back();
    assert.deepEqual(await state(), { hash: '#/b', open: [] }, at + ' Back từ trang mới về trang trước');
    await back();
    assert.equal((await state()).hash, '#/a', at + ' không kẹt ở mục popup cũ');
    await page.goForward(); await page.waitForTimeout(150);

    // 7. Popup chuyển bước (đóng cái này, mở cái khác): Back đóng bước hiện tại, Back nữa lùi trang.
    await click('#open1'); await click('#next');
    assert.deepEqual((await state()).open, ['d3']);
    await back();
    assert.deepEqual(await state(), { hash: '#/b', open: [] }, at + ' Back đóng popup bước sau');
    await back();
    assert.equal((await state()).hash, '#/a', at + ' chuyển bước không để lại mục history thừa');
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`ok ${width}: Back đóng popup, × / Esc rồi Back lùi 1 trang, chồng popup, popup bận, đổi trang, chuyển bước`);
  }
} finally { await browser.close(); }
