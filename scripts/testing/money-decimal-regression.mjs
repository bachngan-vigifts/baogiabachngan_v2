/** Local real CRM router/PGlite; never edits a production quote. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {setup} from '../../tests/helpers/pos-fixture.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const f=await setup({productBrand: 'Minh Long'}),user=(await f.call('/me',f.mgr)).data.user,token=f.mgr.split('=')[1];
const entity=(await f.call('/accounting/entities',f.mgr,'POST',{name:'Fixture',taxCode:'0123456789',confirmed:true})).data;
assert.equal((await f.call('/accounting/books/accounting-vigifts',f.mgr,'PUT',{name:'Fixture',entityId:entity.id,invoiceProvider:'viettel',revision:1})).status,200);
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url));
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),path=u.pathname;
 if(path.startsWith('/api/staff/')){let body;const chunks=[];for await(const chunk of req)chunks.push(chunk);if(chunks.length)body=JSON.parse(Buffer.concat(chunks).toString());
 const bearer=req.headers.authorization?.replace(/^Bearer /,'')||'';const r=await f.call(path.slice('/api/staff'.length)+u.search,bearer?'__Host-bn-session='+bearer:'',req.method,body);
 res.writeHead(r.status,{'content-type':'application/json'}).end(JSON.stringify(r.data));return;}
 let data=await readFile(root+(path==='/'?'index.html':path));if(path==='/'||path==='/index.html')data=Buffer.from(data.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));
 res.setHeader('content-type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.ttf')?'font/ttf':'text/html');res.end(data);
 }catch(e){res.writeHead(500).end(e.message);}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
const clear=async el=>{await el.focus();await el.press('Control+a');await el.press('Backspace');};
const paste=async (el,text)=>el.evaluate((e,text)=>{const d=new DataTransfer();d.setData('text/plain',text);e.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}));},text);
try{for(const width of [1440,390]){
 const q=await f.call('/quotes',f.mgr,'POST',{type:'HRC',date:'2026-11-30',customer:'Fixture',quoteNo:'DEC-'+width,vat:8,rows:[{sku:'00123',name:'Fixture',qty:1,price:1000,perCarton:1,cartonWeight:20,cartonLength:10,cartonWidth:10,cartonHeight:10}]});assert.equal(q.status,201);
 const context=await browser.newContext({viewport:{width,height:900}});await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());await context.addInitScript(({token,user})=>{localStorage.setItem('bn-api-region-manual-off','1');localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{token,user});
 const page=await context.newPage();await page.goto(origin+'/#/quotes/'+q.data.id);await page.locator('#line-list tr[data-i="0"]').waitFor();await page.locator('#shipping-card').evaluate(e=>e.open=true);
 const rate=page.locator('#ship-rate').locator('..').locator('[data-money-proxy]'),extra=page.locator('#ship-extra').locator('..').locator('[data-money-proxy]');
 for(const input of [rate,extra]){
  await clear(input);await input.pressSequentially('1500.5');assert.equal(await input.inputValue(),'1500.5');await input.press('Tab');assert.equal(await input.inputValue(),'1.500,5');
  await input.focus();await input.press('Control+a');await input.press('Backspace');await paste(input,'1.500,50');await input.press('Tab');assert.equal(await input.inputValue(),'1.500,50');
 }
 await clear(extra);await extra.press('Tab');assert.equal(await page.locator('#ship-rate').inputValue(),'1500.50');assert.equal((await page.locator('#ship-fee').innerText()).replace(/\D/g,''),'30010');
 await clear(extra);await extra.pressSequentially('0.5');await extra.press('Tab');assert.equal((await page.locator('#ship-fee').innerText()).replace(/\D/g,''),'30011');
 const saved=page.waitForResponse(r=>r.url().includes('/quotes/'+q.data.id)&&r.request().method()==='PUT');await page.keyboard.press('Control+s');await saved;
 const data=(await f.call('/quotes/'+q.data.id,f.mgr)).data.data;assert.equal(data.shipping.rate,1500.5);assert.equal(data.shipping.extra,0.5);
 await page.reload();await page.locator('#line-list tr[data-i="0"]').waitFor();await page.locator('#shipping-card').evaluate(e=>e.open=true);await rate.waitFor();
 // Save before blur: first PUT must contain the value currently being typed.
 for(const [input,key,value,shortcut] of [[rate,'rate',2876.25,'Control+s'],[extra,'extra',4321.75,'Meta+s']]){
  await clear(input);await input.pressSequentially(String(value));assert.equal(await input.evaluate(e=>document.activeElement===e),true);
  const firstPut=page.waitForRequest(r=>r.url().includes('/quotes/'+q.data.id)&&r.method()==='PUT');
  const done=page.waitForResponse(r=>r.url().includes('/quotes/'+q.data.id)&&r.request().method()==='PUT');
  await page.keyboard.press(shortcut);const request=await firstPut;assert.equal(request.postDataJSON().data?.shipping?.[key]??request.postDataJSON().shipping?.[key],value,'first PUT uses focused '+key);
  assert.equal((await done).status(),200);assert.equal((await f.call('/quotes/'+q.data.id,f.mgr)).data.data.shipping[key],value);
  await page.reload();await page.locator('#line-list tr[data-i="0"]').waitFor();await page.locator('#shipping-card').evaluate(e=>e.open=true);await page.locator('#ship-'+key).waitFor({state:'attached'});assert.equal(Number(await page.locator('#ship-'+key).inputValue()),value);
 }
 await clear(rate);await paste(rate,'1,2,3');assert.equal(await page.locator('#ship-rate').inputValue(),'');assert.equal(await rate.evaluate(e=>e.checkValidity()),false);assert.match(await page.locator('#ship-rate').locator('..').innerText(),/không hợp lệ/);
 let writes=0;page.on('request',r=>{if(r.method()==='PUT'&&r.url().includes('/quotes/'+q.data.id))writes++;});await page.keyboard.press('Control+s');await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));assert.equal(writes,0,'invalid pasted amount cannot save old/incorrect shipping');
 const acc=await context.newPage(),ledgerPayloads=[];acc.on('request',r=>{if(r.method()==='POST'&&r.url().endsWith('/documents'))ledgerPayloads.push(r.postDataJSON());});await acc.goto(origin+'/#/accounting');
 const book=acc.locator('#view-accounting [name=bookId]');await book.waitFor({state:'attached'});if(!await book.isVisible())await acc.locator('#view-accounting .crm-inline-filter-toggle').click();await book.selectOption('accounting-vigifts');await acc.locator('#view-accounting .ac-filters button[type=submit]').click();await acc.locator('[data-action=document]').click();const dlg=acc.locator('dialog.ac-dialog');await dlg.locator('[data-key=netValue]').first().waitFor({state:'attached'});
 for(const [key,value]of Object.entries({sku:'FIXTURE',name:'Fixture',unit:'Cái',quantity:'1'}))await dlg.locator('[data-key='+key+']').first().fill(value);await dlg.locator('[name=reference]').fill('DEC-'+width);await dlg.locator('[name=note]').fill('Fixture only');
 const net=dlg.locator('[data-key=netValue]').first(),money=net.locator('..').locator('[data-money-proxy]');
 await clear(money);await money.pressSequentially('1500.5');await money.press('Tab');assert.equal(await net.inputValue(),'1500.5');assert.equal(await money.evaluate(e=>e.checkValidity()),false);assert.match(await net.locator('..').innerText(),/số nguyên đồng/);await dlg.locator('[type=submit]').click();assert.equal(ledgerPayloads.length,0,'fraction rejected before sending accounting payload');
 await clear(money);await paste(money,'1.500,50');assert.equal(await net.inputValue(),'1500.50');assert.equal(await money.evaluate(e=>e.checkValidity()),false);
 await clear(money);await money.pressSequentially('1500');await money.press('Tab');assert.equal(await money.inputValue(),'1.500');assert.equal(await net.inputValue(),'1500');assert.equal(await money.evaluate(e=>e.checkValidity()),true);const accountingSaved=acc.waitForResponse(r=>r.url().endsWith('/documents')&&r.request().method()==='POST');await dlg.locator('[type=submit]').click();assert.equal((await accountingSaved).status(),201);assert.equal(ledgerPayloads[0].lines[0].netValue,'1500');
 console.log(JSON.stringify({width,shipping:30010,shippingWithExtra:30011,accountingFractionRejected:true}));await context.close();
}}finally{await browser.close();server.close();await f.client.close();}
