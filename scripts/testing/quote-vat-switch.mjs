/** Local real CRM router/PGlite; never edits a production quote. */
import assert from 'node:assert/strict';
import {paymentCases} from '../../tests/helpers/quote-payment-cases.mjs';

import {execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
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

try{for(const width of [390,1280]){
 const context=await browser.newContext({viewport:{width,height:900},hasTouch:width===390});
 await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await context.addInitScript(({token,user})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{token,user});
 for(const [type,template] of [['B2B',''],['HRC',''],['VIGIFTS',''],['B2B','sale']]) {
 const sample=paymentCases[0], example=type==='B2B'&&!template;
 const owner=type==='VIGIFTS'?'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI QUẢNG CÁO VIGIFTS':'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI BÁCH NGÂN';
 const other=type==='VIGIFTS'?'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI BÁCH NGÂN':'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI QUẢNG CÁO VIGIFTS';
 const tax=type==='VIGIFTS'?'1801291722':'1801686576';
 const custom='\n- Thời gian giao hàng: Trước 20/01/2027.\n- Thanh toán: Cọc 50% là 14.499.000 đồng.';
 const notes=(example?custom+'\n':'')+sample.notes(owner)+'\n'+sample.customer(other)+(process.env.TEST_NOTES_TAX==='1'?'\n- Mã số thuế: '+tax:'');
 const q=await f.call('/quotes',f.mgr,'POST',{type,...(template?{template}:{}),quoteNo:'IDENTITY_'+width+'_'+type+'_'+template+'_'+paymentCases.indexOf(sample),date:'2026-12-09',customer:'Khách kiểm thử',vat:8,notes,...(example?{paymentNotesManual:true,paymentTerms:{depositRate:50,balanceTerm:'5'}}:{}),rows:[{name:'Hàng thử',qty:1,taxRate:8,price:100000,...(example?{qty:30,price:900000,discount:10,printFee:85000}:{}),costPrice:100,supplierInfo:'NCC thử',designImage:true,image:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='}]});assert.equal(q.status,201,JSON.stringify(q.data));
 const saved=(await f.call('/quotes/'+q.data.id,f.mgr)).data;if(saved.approvalStatus!=='approved'){const approved=await f.call('/quotes/'+q.data.id+'/approve',f.mgr,'POST',{revision:saved.revision});assert.equal(approved.status,200,JSON.stringify(approved.data));}
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/#/quotes/'+q.data.id);await page.locator('#line-list tr').first().waitFor({state:'attached'});
 const clickExport=async id=>{
  if(!await page.locator('#quote-download').isVisible())await page.locator('#quote-mobile-more').click();
  await page.locator('#quote-download').click();await page.locator(id).click();
 };


 page.setDefaultTimeout(30000);
 const review=async()=>{
  if(await page.locator('[data-quote-step=review]').isVisible())await page.locator('[data-quote-step=review]').click();
  await page.locator('[data-quote-vat="10"]:enabled').waitFor();
 };
 await review();
 const btn=n=>page.locator('[data-quote-vat="'+n+'"]');
 const sum=async()=>Number((await page.locator('#sum-total').innerText()).replace(/\D/g,''));
 assert.equal(await sum(),example?28998000:108000);
 page.once('dialog',d=>d.dismiss());await btn(10).click();
 assert.equal(await sum(),example?28998000:108000);
 page.once('dialog',d=>d.accept());await btn(10).click();
 assert.equal(await sum(),example?29535000:110000);
 assert.equal(await btn(10).getAttribute('aria-pressed'),'true');
 assert.ok(await btn(10).evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
 if(example){
  assert.match(await page.locator('#sum-tax').innerText(),/2\.685\.000/);
  assert.ok(await page.locator('#vat-payment-warning').isVisible());
  assert.match(await page.locator('#vat-breakdown').innerText(),/14\.767\.500.*Còn lại 14\.767\.500/);
  assert.match(await page.locator('#words-total').innerText(),/hai mươi chín triệu năm trăm ba mươi lăm nghìn/i);
  const notesField=page.locator('#quote-form [name=notes]');
  assert.match(await notesField.inputValue(),/14\.499\.000/);
  await page.locator('#vat-check-terms').click();
  await page.getByRole('dialog').getByRole('button',{name:'Áp dụng'}).click();
  assert.match(await notesField.inputValue(),/14\.767\.500/);
  assert.doesNotMatch(await notesField.inputValue(),/14\.499\.000/);
  assert.match(await notesField.inputValue(),/Trước 20\/01\/2027/);
 }
 page.on('dialog',d=>d.accept());
 const savedResponse=page.waitForResponse(r=>r.request().method()==='PUT'&&r.url().endsWith('/quotes/'+q.data.id));
 await page.locator(width===390?'#save-quote-m':'#save-quote').click();
 const result=await (await savedResponse).json();
 assert.equal(result.revision,2,JSON.stringify(result.error));
 assert.equal(result.data.rows[0].taxRate,10);
 await page.reload();await page.locator('#line-list tr').first().waitFor({state:'attached'});await review();
 assert.equal(await sum(),example?29535000:110000);
 const [download]=await Promise.all([page.waitForEvent('download',{timeout:45000}),clickExport(template?'#pdf-quote-sale':'#pdf-quote')]);
 const text=execFileSync('pdftotext',[await download.path(),'-'],{encoding:'utf8'}).replace(/\s+/g,' ');
 if(example){
  for(const number of ['895.000','26.850.000','2.685.000','29.535.000','14.767.500']) assert.ok(text.includes(number),number+' '+text.slice(-850));
  assert.ok(!text.includes('14.499.000'));
 }else assert.ok(text.includes('110.000') && /\b10\.000\b/.test(text),text.slice(-650));
 await btn(8).click();assert.equal(await sum(),example?28998000:108000);
 assert.deepEqual(errors,[]);console.log('PASS',width,template||type,'approved, cancel, save, reload, PDF, revert');
 await page.close();
 }
 await context.close();
}}finally{await browser.close();server.close();await f.client.close();}
