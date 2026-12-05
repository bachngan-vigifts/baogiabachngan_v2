import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const source = await readFile(new URL('../../trial-ui/refund-evidence-picker.js', import.meta.url), 'utf8');
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
try {
  for (const width of [1366, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 860 } });
    await page.route('**/*', route => route.abort());
    await page.evaluate(async source => {
      const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      const { refundEvidencePicker } = await import(url);
      window.picker = refundEvidencePicker();
      document.body.append(picker.box);
    }, source);
    const kind = page.getByLabel('Nguồn chứng từ');
    const debit = page.getByLabel('Giao dịch tiền ra SePay');
    assert(await kind.isDisabled());
    const values = () => page.evaluate(() => picker.values());
    await assert.rejects(values, /Chưa chọn/);
    await page.evaluate(() => picker.setOptions({allowExternal:true,candidates:[{id:'test',label:'05/12 · 100.000 đ · KH thử'}]}));
    await assert.rejects(values, /Chưa chọn/);
    await kind.selectOption('sepay');
    await assert.rejects(values, /Chưa chọn/);
    await debit.selectOption('test');
    assert.deepEqual(await values(), {evidenceKind:'sepay',sepayDebitId:'test'});
    await kind.selectOption('external');
    assert.deepEqual(await values(), {evidenceKind:'external'});
    await page.evaluate(() => picker.reset());
    await assert.rejects(values, /Chưa chọn/);
    assert.equal(await debit.locator('option').count(), 1);
    await page.evaluate(() => picker.setOptions({allowExternal:true,candidates:[]}));
    assert(await kind.locator('option[value=sepay]').isDisabled());
    await kind.selectOption('external');
    assert.deepEqual(await values(), {evidenceKind:'external'});
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.close();
    console.log('PASS', width);
  }
} finally { await browser.close(); }
