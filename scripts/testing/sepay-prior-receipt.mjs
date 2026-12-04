/** Real UI and router, isolated PGlite receipts; block all external requests. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {setupSepay} from '../../tests/helpers/sepay-fixture.ts';
import {customerPayments} from '../../src/modules/sales/schema.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const f=await setupSepay(),shift=await f.open();f.env.nowSec=()=>Date.parse('2026-11-09T03:10:00Z')/1000;
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url)),out='/tmp/sepay-prior-receipt';await mkdir(out,{recursive:true});
const calls=[];
const server=createServer(async(req,res)=>{try{
 const u=new URL(req.url,'http://local');
 if(u.pathname.startsWith('/api/')){const chunks=[];for await(const c of req)chunks.push(c);const body=chunks.length?JSON.parse(Buffer.concat(chunks).toString()):undefined;const path=u.pathname.slice(4)+u.search;calls.push({path,method:req.method,body});const r=await f.call(path,f.mgr,req.method,body);res.writeHead(r.status,{'content-type':'application/json'}).end(JSON.stringify(r.data));return;}
 if(u.pathname==='/'){res.setHeader('content-type','text/html');res.end(`<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/typography.css"><main style="padding:16px"><section id="root"></section></main><script type="module">import {initSepay} from '/sepay.js';const api=async(path,method='GET',body)=>{const r=await fetch('/api'+path,{method,headers:{'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const d=await r.json();if(!r.ok)throw Object.assign(Error(d.error),{status:r.status});return d;};window.ui=initSepay({api,root:document.querySelector('#root'),go:hash=>ui.show(hash.split('?')[1]||'')});await ui.show(location.hash.split('?')[1]||'from=2026-11-08&to=2026-11-08');window.ready=true;</script>`);return;}
 res.setHeader('content-type',u.pathname.endsWith('.js')?'text/javascript':u.pathname.endsWith('.css')?'text/css':'application/octet-stream');res.end(await readFile(root+u.pathname.slice(1)));
}catch(e){res.writeHead(500).end(e.message);}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
async function seed(no){const o=await f.order(no,{channel:'pos',shiftId:shift.id,fulfillmentMode:'cod',createdAt:'2026-11-09T03:00:00Z',orderDate:'2026-11-09'});const id=crypto.randomUUID();await f.db.insert(customerPayments).values({id,orderId:o.id,customerId:f.customerId,shiftId:shift.id,amount:100000,method:'transfer',paymentSource:'pos_cod_deposit',paidAt:'2026-11-09',createdAt:'2026-11-09T03:00:00Z',createdBy:'emp'});return {...o,receiptId:id};}
try{for(const width of [1440,390]){
 const event=await f.incoming('Chuyen truoc UI '+width),order=await seed('PRIOR_UI_'+width),multi=await f.incoming('Chuyen truoc nhieu don UI '+width,200000),a=await seed('MULTI_UI_'+width+'_A'),b=await seed('MULTI_UI_'+width+'_B');
 const before=await f.db.select().from(customerPayments);
 const context=await browser.newContext({viewport:{width,height:1000},locale:'vi-VN'});await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(10000);
 await page.goto(origin);await page.waitForFunction(()=>window.ready);await page.locator(`[data-open="${event.id}"]`).click();
 await page.locator('[name=orderQuery]').fill(order.orderNo);await page.locator(`[data-choose="${order.id}"]`).click();
 const form=page.locator('[data-approval-form]');await form.waitFor();assert.equal(await form.locator('[name=existingPaymentId]').inputValue(),order.receiptId);
 assert.match(await form.innerText(),/2026-11-08/);await form.locator('[name=reason]').fill('Đã đối chiếu đúng khách chuyển tối hôm trước và tài khoản nhận.');await form.locator('[name=verified]').check();
 await form.locator('button[type=submit]').click();assert.equal(await page.locator('[data-confirm]').count(),0);
 await form.locator('[name=receiptDateConfirmed]').check();await form.locator('button[type=submit]').click();
 await page.screenshot({path:out+'/'+width+'-single-review.png'});await page.locator('[data-confirm]').click();await page.locator('[data-notice] .sp-success').waitFor();
 assert.equal(calls.filter(c=>c.path.endsWith('/confirm')).at(-1).body.receiptDateConfirmed,true);
 await page.goto(origin+'/#/sepay?allocation='+multi.id);await page.reload();await page.waitForFunction(()=>window.ready);
 await page.locator('[data-search] [name=q]').fill('MULTI_UI_'+width);const searched=page.waitForResponse(r=>r.url().includes('/allocation-candidates?')&&r.url().includes('q=MULTI_UI_'));await page.locator('[data-search] button').click();await searched;
 for(const o of [a,b]){if(!await page.locator(`[data-add="${o.id}"]`).isVisible())await page.locator('.sa-paid-receipts summary').click();await page.locator(`[data-add="${o.id}"]`).click();const row=page.locator(`[data-line="${o.id}"]`);await row.locator('[data-receipt]').selectOption(o.receiptId);assert.equal(await page.locator('[data-review]').isDisabled(),true);await row.locator('[data-receipt-date-reason]').fill('Đã kiểm tra đúng khách và khoản chuyển khác ngày trên sao kê.');await row.locator('[data-receipt-date-confirmed]').check();}
 await page.locator('[data-review]').click();await page.locator('[data-verified]').check();await page.screenshot({path:out+'/'+width+'-multi-review.png'});await page.locator('[data-confirm]').click();await page.locator('.sa-history').first().waitFor();
 const post=calls.filter(c=>c.method==='POST'&&c.path.endsWith('/allocations')).at(-1);assert.equal(post.body.lines.length,2);assert.ok(post.body.lines.every(l=>l.receiptDateConfirmed&&l.receiptDateReason.length>=10));
 assert.deepEqual(await f.db.select().from(customerPayments),before);assert.deepEqual(errors,[]);
 console.log(JSON.stringify({width,single:true,multiple:true,explicitConfirmation:true,receiptsUnchanged:true}));await context.close();
}}finally{await browser.close();await new Promise(r=>server.close(r));}
