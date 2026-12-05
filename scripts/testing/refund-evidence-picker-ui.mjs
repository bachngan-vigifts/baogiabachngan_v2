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
      const { refundEvidencePicker, bindRefundEvidence } = await import(url);
      window.bindRefundEvidence = bindRefundEvidence;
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
    const guardChecks=await page.evaluate(async()=>{
      let order='a', amount='100', ready={version:1,mode:'active'}, release;
      const delayed=new Promise(resolve=>{release=resolve;});
      const rows=id=>({version:1,mode:'active',allowExternal:true,candidates:[{id,label:id}]});
      const api=async path=>{
        if(path==='/refund-evidence/readiness'){if(!ready)throw Error('404');return ready;}
        if(path.includes('amount=100'))return delayed;
        return rows('current');
      };
      const input=document.createElement('input');
      const bind=()=>bindRefundEvidence(api,'/pos/returns/'+order,()=>({amount}),[input]);
      const guard=bind();document.body.replaceChildren(guard.box);
      await new Promise(resolve=>setTimeout(resolve,0));
      amount='50';input.dispatchEvent(new Event('input'));
      await new Promise(resolve=>setTimeout(resolve,0));
      release(rows('stale'));await new Promise(resolve=>setTimeout(resolve,0));
      const ids=[...guard.box.querySelectorAll('select')[1].options].map(o=>o.value);
      const kind=guard.box.querySelector('select');
      kind.value='external';
      ready={version:2,mode:'active'};
      let writes=0;
      try{await guard.submit(()=>{writes++;});}catch{}
      const blocked=()=>{try{guard.values();return false;}catch{return true;}};
      const versionBlocked=blocked();
      ready=null;guard.box.querySelector('button').click();
      await new Promise(resolve=>setTimeout(resolve,0));
      const offlineBlocked=blocked();
      ready={version:1,mode:'legacy'};guard.box.querySelector('button').click();
      await new Promise(resolve=>setTimeout(resolve,0));
      const downgradeBlocked=blocked();
      order='b';const other=bind();document.body.replaceChildren(other.box);
      await new Promise(resolve=>setTimeout(resolve,0));
      const legacy=await other.submit(fields=>fields);
      return {ids,writes,versionBlocked,offlineBlocked,downgradeBlocked,legacy};
    });
    assert.deepEqual(guardChecks,{ids:['','current'],writes:0,versionBlocked:true,offlineBlocked:true,downgradeBlocked:true,legacy:{}});
    await page.close();
    console.log('PASS', width);
  }
} finally { await browser.close(); }
