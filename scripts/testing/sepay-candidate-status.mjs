// Local-only fixtures: exercise the allocation screen at desktop and mobile sizes.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const server=createServer(async(req,res)=>{
 const file=req.url==='/module.js'?'sepay-allocations.js':req.url==='/sepay-allocations.css'?'sepay-allocations.css':null;
 res.setHeader('Content-Type',file?.endsWith('.js')?'text/javascript':file?'text/css':'text/html');
 res.end(file?await readFile(new URL('../../trial-ui/'+file,import.meta.url)):'<meta name="viewport" content="width=device-width"><div id="root"></div>');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
try {
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900}});
  await page.goto(`http://127.0.0.1:${server.address().port}/#/sepay?allocation=fixture`);
  await page.evaluate(async()=>{
   const c=(targetId,paid,outstanding,extra={})=>({targetId,orderNo:targetId,customerName:'Fixture customer',total:100000,paid,outstanding,...extra});
   const candidates=[c('unpaid',0,100000),c('partial',30000,70000),c('paid',100000,0),c('overpaid',110000,-10000),c('receipt',100000,0,{existingPayments:[{id:'existing',amount:100000,source:'manual'}]}),c('unknown',null,null,{paymentReviewRequired:true})];
   window.writes=[];
   const api=async(path,method,body)=>{
    if(method){window.writes.push(body);throw Error('No writes allowed');}
    if(path==='/me')return {user:{id:'fixture'}};
    if(path.includes('allocation-candidates'))return {candidates,hasMore:false};
    if(path.endsWith('/allocations'))return {amount:100000,remaining:100000,allocated:0,revision:0,allocations:[]};
    return {transaction:{content:'Fixture'}};
   };
   const {initSepayAllocations}=await import('/module.js');
   window.ui=initSepayAllocations({api,root:document.querySelector('#root'),go(){}});
   await window.ui.show('fixture');
  });
  for(const id of ['unpaid','partial','unknown'])assert.equal(await page.locator(`[data-add="${id}"]`).isVisible(),true);
  for(const id of ['paid','overpaid'])assert.equal(await page.locator(`[data-add="${id}"]`).count(),0);
  assert.equal(await page.locator('[data-add="receipt"]').isVisible(),false);
  const colors=await page.locator('.sa-candidates').first().locator('article').evaluateAll(es=>es.map(e=>getComputedStyle(e).borderLeftColor));
  assert.equal(new Set(colors).size,3);
  await page.locator('[data-add="partial"]').click();
  await page.locator('[data-full]').click();
  assert.equal(await page.locator('[data-amount]').inputValue(),'70000');
  await page.locator('[data-remove]').click();
  await page.locator('.sa-paid-receipts summary').click();
  await page.locator('[data-add="receipt"]').click();
  assert.equal(await page.locator('[data-review]').isEnabled(),false);
  await page.locator('[data-receipt]').selectOption('existing');
  assert.equal(await page.locator('[data-amount]').inputValue(),'100000');
  assert.equal(await page.locator('[data-review]').isEnabled(),true);
  assert.equal(await page.evaluate(()=>window.writes.length),0);
  await page.close();console.log(`PASS ${width}px: hidden settled orders, payment colours, partial amount and existing receipt flow`);
 }
}finally{await browser.close();await new Promise(r=>server.close(r));}
