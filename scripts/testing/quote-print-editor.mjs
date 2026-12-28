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
const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
// Keep the same manager, origin and storage throughout each viewport.
await f.db.update(employees).set({role:'manager',positionId:'manager'}).where(eq(employees.id,'emp'));
const second={user:(await f.call('/me',f.emp)).data.user,token:f.emp.split('=')[1]};
assert.equal(second.user.role,'manager');assert.notEqual(second.user.id,user.id);
try{for(const width of [390,1280]){
 let saleUrl;
 const context=await browser.newContext({viewport:{width,height:844}});await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await context.addInitScript(({first,second})=>{const {token,user}=localStorage.getItem('test-account')?second:first;localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{first:{token,user},second});
 for(const [type,template] of [['B2B','sale'],['B2B',''],['HRC',''],['VIGIFTS','']]) for(const sample of [paymentCases[0]]){
 const owner=type==='VIGIFTS'?'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI QUẢNG CÁO VIGIFTS':'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI BÁCH NGÂN';
 const other=type==='VIGIFTS'?'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI BÁCH NGÂN':'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI QUẢNG CÁO VIGIFTS';
 const tax=type==='VIGIFTS'?'1801291722':'1801686576';
 const notes=sample.notes(owner)+'\n'+sample.customer(other)+(process.env.TEST_NOTES_TAX==='1'?'\n- Mã số thuế: '+tax:'');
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
  await dlg.locator('[name=format]').selectOption(format);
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
  await dlg.locator('[name=title]').fill(format==='quick'?quickTitle:title);
  await dlg.locator('[name=intro]').fill('Cảm ơn quý khách');
  await dlg.locator('[name=lead]').fill('');
  await dlg.locator('[name=signer]').fill('Đại diện công ty');
  await dlg.locator('[name=color]').selectOption('#11644e');
  assert.equal(await dlg.locator('article small').textContent(),'Đại diện công ty');
  await save();
 }
 await page.reload();await page.locator('#line-list tr').first().waitFor();
 await edit(kind);
 assert.equal(await dlg.locator('[name=title]').inputValue(),title);
 await dlg.locator('.reset').click();await dlg.locator('.cancel').click();
 await page.evaluate(()=>{window.print=()=>{window.dispatchEvent(new Event('beforeprint'));window.printed=document.querySelector('#print-sheet').textContent;window.dispatchEvent(new Event('afterprint'));};});
 await clickExport('#print-quote');await page.waitForFunction(()=>window.printed);
 const quick=await page.evaluate(()=>window.printed);
 for(const word of [quickTitle,'Đại diện công ty',owner,'108.000'])assert.ok(quick.includes(word),word);
 const checkPdf=async (id,custom)=>{
  const download=page.waitForEvent('download',{timeout:12000});await clickExport(id);
  const file=await download;
  const text=execFileSync('pdftotext',[await file.path(),'-'],{encoding:'utf8'}).replace(/\s+/g,' ');
  assert.equal(text.includes(title),custom,text.slice(0,240));
  assert.ok(text.includes(owner)&&text.includes(tax)&&text.includes('108.000'),text.slice(0,500));
  if(custom)assert.ok(text.includes('Cảm ơn quý khách')&&text.includes('Đại diện công ty'));
 };
 const id=template?'#pdf-quote-sale':'#pdf-quote';
 await checkPdf(id,true);
 if(!template&&type!=='VIGIFTS')await checkPdf('#pdf-quote-nock',true);
 await edit(kind);await dlg.locator('.reset').click();await save();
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
