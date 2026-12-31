/** Local real CRM router/PGlite; never edits a production quote. */
import assert from 'node:assert/strict';
import {paymentCases} from '../../tests/helpers/quote-payment-cases.mjs';

import {execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {eq} from 'drizzle-orm';
import {employees} from '../../src/modules/staff/schema.ts';
import {setup} from '../../tests/helpers/pos-fixture.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const f=await setup(),user=(await f.call('/me',f.mgr)).data.user,token=f.mgr.split('=')[1];
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url));let writes=0;
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),path=u.pathname;
 if(path.startsWith('/api/staff/')){let body;const chunks=[];for await(const chunk of req)chunks.push(chunk);if(chunks.length)body=JSON.parse(Buffer.concat(chunks).toString());
 if(req.method==='PUT'&&path.startsWith('/api/staff/quotes/'))writes++;
 const bearer=req.headers.authorization?.replace(/^Bearer /,'')||'';const r=await f.call(path.slice('/api/staff'.length)+u.search,bearer?'__Host-bn-session='+bearer:'',req.method,body);
 res.writeHead(r.status,{'content-type':'application/json'}).end(JSON.stringify(r.data));return;}
 let data=await readFile(root+(path==='/'?'index.html':path));if(path==='/'||path==='/index.html')data=Buffer.from(data.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));
 res.setHeader('content-type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.ttf')?'font/ttf':'text/html');res.end(data);
 }catch(e){res.writeHead(500).end(e.message);}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
// Keep the same manager, origin and storage throughout each viewport.
await f.db.update(employees).set({role:'manager',positionId:'manager'}).where(eq(employees.id,'emp'));
const second={user:(await f.call('/me',f.emp)).data.user,token:f.emp.split('=')[1]};
assert.equal(second.user.role,'manager');assert.notEqual(second.user.id,user.id);
// WIDTHS=390 or WIDTHS=1280 runs one viewport, so the two can run side by side.
try{for(const width of (process.env.WIDTHS||'390,1280').split(',').map(Number)){
 let saleUrl;
 const context=await browser.newContext({viewport:{width,height:844}});await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await context.addInitScript(({first,second})=>{const {token,user}=localStorage.getItem('test-account')?second:first;localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{first:{token,user},second});
 // Toasts disappear by themselves; keep them (across reloads) so a missing download explains itself.
 await context.addInitScript(()=>{window.toastLog=[];document.addEventListener('DOMContentLoaded',()=>new MutationObserver(list=>list.forEach(x=>x.addedNodes.forEach(n=>toastLog.push(n.textContent)))).observe(document.querySelector('#toasts'),{childList:true}));});
 for(const [type,template] of [['B2B','sale'],['B2B',''],['HRC',''],['VIGIFTS','']]) for(const sample of [paymentCases[0]]){
 const owner=type==='VIGIFTS'?'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI QUẢNG CÁO VIGIFTS':'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI BÁCH NGÂN';
 const other=type==='VIGIFTS'?'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI BÁCH NGÂN':'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI QUẢNG CÁO VIGIFTS';
 const tax=type==='VIGIFTS'?'1801291722':'1801686576';
 const notes=sample.notes(owner)+'\n'+sample.customer(other)+'\n- Mã số thuế: '+tax;
 const q=await f.call('/quotes',f.mgr,'POST',{type,...(template?{template}:{}),quoteNo:'IDENTITY_'+width+'_'+type+'_'+template+'_'+paymentCases.indexOf(sample),date:'2026-12-09',customer:'Khách kiểm thử',vat:8,notes,rows:[{name:'Hàng thử',qty:1,price:100000,costPrice:100,supplierInfo:'NCC thử',designImage:true,image:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='}]});assert.equal(q.status,201,JSON.stringify(q.data));
 const saved=(await f.call('/quotes/'+q.data.id,f.mgr)).data;if(saved.approvalStatus!=='approved'){const approved=await f.call('/quotes/'+q.data.id+'/approve',f.mgr,'POST',{revision:saved.revision});assert.equal(approved.status,200,JSON.stringify(approved.data));}
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/#/quotes/'+q.data.id);await page.locator('#line-list tr').first().waitFor();
 const clickExport=async id=>{
  if(!await page.locator('#quote-download').isVisible())await page.locator('#quote-mobile-more').click();
  await page.locator('#quote-download').click();await page.locator(id).click();
 };

 const before=writes,dlg=page.locator('.quote-print-editor');
 const edit=async format=>{
  await clickExport('#edit-quote-print');
  await dlg.locator(`[data-format=${format}]`).click();
  await dlg.locator('.qpe-spot[data-spot=title]').first().waitFor();
 };
 const save=async()=>{await dlg.locator('[type=submit]').click();await dlg.waitFor({state:'detached'});await page.waitForFunction(()=>!history.state?.crmPopup);};
 const kind=template==='sale'?'sale':'a4';
 const title='BÁO GIÁ MỚI '+(template?'SALE':type);
 const quickTitle='IN NHANH '+(template?'SALE':type);
 const printTitle=async()=>{
  await page.evaluate(()=>{window.testTitle=null;window.print=()=>{window.dispatchEvent(new Event('beforeprint'));window.testTitle=document.querySelector('#print-sheet h1')?.textContent;window.dispatchEvent(new Event('afterprint'));};});
  await clickExport('#print-quote');await page.waitForFunction(()=>window.testTitle);
  return page.evaluate(()=>window.testTitle);
 };
 const reopen=async url=>{
  if(page.url()!==url)await page.goto(url);
  await page.reload();await page.locator('#line-list tr').first().waitFor();
 };
 if(template)saleUrl=page.url();
 assert.equal(await printTitle(),'BẢNG BÁO GIÁ',width+' '+type+' '+template+' must start with default quick print');
 if(type==='VIGIFTS'){
  await edit(kind);
  await dlg.locator('[name=title]').fill('Chưa lưu');
  await page.reload();await page.locator('#line-list tr').first().waitFor();
 }
 for(const format of [kind,'quick']){
  await edit(format);
  assert.notEqual(await dlg.locator('[name=title]').inputValue(),'Chưa lưu');
  assert.ok(await dlg.evaluate(d=>d.scrollWidth<=d.clientWidth));
  // The page shows this quote itself, not a mock layout.
  if(format==='quick')assert.ok((await dlg.locator('.qpe-quick').textContent()).includes('108.000'));
  else assert.ok(await dlg.locator('.qpe-page canvas').first().evaluate(c=>c.width>=620&&Math.abs(c.height/c.width-297/210)<.01));
  await dlg.locator('[name=title]').fill(format==='quick'?quickTitle:title);
  await dlg.locator('[name=intro]').fill('Cảm ơn quý khách');
  await dlg.locator('[name=lead]').fill('');
  await dlg.locator('[name=signer]').fill('Đại diện công ty');
  await dlg.locator('[name=color]').selectOption('#11644e');
  // Click a label on the page: wide screens type in place, phones go to the large field.
  await dlg.locator('.qpe-spot[data-spot=intro]').click();
  if(width>=900){
   await dlg.locator('.qpe-inline').fill('Cảm ơn quý khách thân thiết');await dlg.locator('.qpe-inline').press('Enter');
   assert.equal(await dlg.locator('.qpe-inline').count(),0);
   assert.equal(await dlg.locator('[name=intro]').inputValue(),'Cảm ơn quý khách thân thiết');
  }else assert.equal(await page.evaluate(()=>document.activeElement.name),'intro');
  assert.equal(await dlg.locator('[data-target]').inputValue(),'intro');
  await dlg.locator('[data-toggle=italic]').click();await dlg.locator('[data-align]').selectOption('center');
  assert.equal(await dlg.locator('[data-toggle=italic]').getAttribute('aria-pressed'),'true');
  if(format==='quick')await page.waitForFunction(()=>{const p=document.querySelector('[data-pages]').shadowRoot.querySelector('.qpe-quick [data-qpe=intro]');return p&&getComputedStyle(p).fontStyle==='italic'&&getComputedStyle(p).textAlign==='center'&&/Times/.test(getComputedStyle(p).fontFamily);});
  if(process.env.SHOTS)await page.screenshot({path:`${process.env.SHOTS}/${width}-${type}-${template||'thuong'}-${format}.png`});
  await save();
 }
 await page.reload();await page.locator('#line-list tr').first().waitFor();
 await edit(kind);
 assert.equal(await dlg.locator('[name=title]').inputValue(),title);
 assert.equal(await dlg.locator('[data-toggle=italic]').getAttribute('aria-pressed'),'false');
 await dlg.locator('[data-target]').selectOption('intro');
 assert.equal(await dlg.locator('[data-toggle=italic]').getAttribute('aria-pressed'),'true');
 await dlg.locator('.reset').click();
 page.once('dialog',d=>d.dismiss());await dlg.locator('.cancel').click();assert.ok(await dlg.isVisible(),'keep unsaved edits');
 page.once('dialog',d=>d.accept());await dlg.locator('.cancel').click();await dlg.waitFor({state:'detached'});await page.waitForFunction(()=>!history.state?.crmPopup);
 await page.evaluate(()=>{window.print=()=>{window.dispatchEvent(new Event('beforeprint'));window.printed=document.querySelector('#print-sheet').textContent;window.dispatchEvent(new Event('afterprint'));};});
 await clickExport('#print-quote');await page.waitForFunction(()=>window.printed);
 const quick=await page.evaluate(()=>window.printed);
 for(const word of [quickTitle,'Đại diện công ty',owner,'108.000'])assert.ok(quick.includes(word),word);
 const checkPdf=async (id,custom)=>{
  const attempt=async()=>{const download=page.waitForEvent('download',{timeout:8000}).catch(()=>null);await clickExport(id);return download;};
  let file=await attempt();
  // The menu may meet a background refresh of the quote; it then asks the user to try again.
  if(!file){assert.match(await page.evaluate(()=>window.toastLog.at(-1)||''),/đã thay đổi/);file=await attempt();}
  assert.ok(file,'PDF download');
  const text=execFileSync('pdftotext',['-enc','UTF-8',await file.path(),'-'],{encoding:'utf8'}).replace(/\s+/g,' ');
  assert.equal(text.includes(title),custom,text.slice(0,240));
  assert.ok(text.includes(owner)&&text.includes(tax)&&!text.includes(' · MST ')&&text.includes('108.000'),text.slice(0,500));
  if(custom)assert.ok(text.includes('Cảm ơn quý khách')&&text.includes('Đại diện công ty'));
 };
 const id=template?'#pdf-quote-sale':'#pdf-quote';
 await checkPdf(id,true);
 if(!template&&type!=='VIGIFTS')await checkPdf('#pdf-quote-nock',true);
 // Export straight from the form saves first and downloads the same file as the menu.
 await edit(kind);
 {const download=page.waitForEvent('download',{timeout:12000}).catch(async e=>{throw Error(e.message+' · '+JSON.stringify(await page.evaluate(()=>({toasts:window.toastLog,form:document.querySelector('.quote-print-editor [role=alert]')?.textContent,open:[...document.querySelectorAll('dialog[open]')].map(d=>d.className)})))+' · '+errors);});await dlg.locator('[data-export-now]').click();
  const text=execFileSync('pdftotext',['-enc','UTF-8',await (await download).path(),'-'],{encoding:'utf8'}).replace(/\s+/g,' ');assert.ok(text.includes(title)&&text.includes('108.000'));}
 // Other staff's changes refresh the open quote once no form is open; exporting must not race with that.
 assert.ok(await dlg.isVisible());await dlg.locator('.reset').click();await save();
 await checkPdf(id,false);
 if(type==='B2B'&&!template){
  const regular=page.url();
  await reopen(saleUrl);
  assert.equal(await printTitle(),'IN NHANH SALE');
  await page.evaluate(()=>localStorage.setItem('test-account','2'));await reopen(saleUrl);
  assert.equal(await printTitle(),'BẢNG BÁO GIÁ');
  await page.evaluate(()=>localStorage.removeItem('test-account'));await reopen(saleUrl);
  assert.equal(await printTitle(),'IN NHANH SALE');
  await edit('quick');await dlg.locator('.reset').click();await save();
  assert.equal(await printTitle(),'BẢNG BÁO GIÁ');
  await reopen(regular);assert.equal(await printTitle(),quickTitle);
  await edit('quick');await dlg.locator('.reset').click();await save();
  assert.equal(await printTitle(),'BẢNG BÁO GIÁ');
  console.log(width,'Sale/B2B independent quick print, reset, reload, manager switch OK');
 }
 assert.equal(writes,before);
 assert.deepEqual(errors,[]);
 console.log(width,type,kind,'OK');await page.close();
 }await context.close();
}}finally{await browser.close();server.close();await f.client.close();}
