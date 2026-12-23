/** Local real CRM router/PGlite; never edits a production quote. */
import assert from 'node:assert/strict';
import {paymentCases} from '../../tests/helpers/quote-payment-cases.mjs';
const matrix=process.env.PAYMENT_ALIAS_MATRIX==='1';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {PASSWORD} from '../../tests/helpers/staff-fixture.ts';
import {setup} from '../../tests/helpers/pos-fixture.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const f=await setup(),user=(await f.call('/me',f.mgr)).data.user,token=f.mgr.split('=')[1];
const second=(await f.call('/login','','POST',{email:'mgr@x.vn',password:PASSWORD})).cookie;
assert.ok(second && second!==f.mgr);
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
try{for(const width of [390,1280])for(const [type,template] of (matrix?[['VIGIFTS','']]:[['HRC',''],['VIGIFTS',''],['B2B','sale'],['B2B','']]))for(const sample of (matrix?paymentCases:[paymentCases[0]])){
 const q=await f.call('/quotes',f.mgr,'POST',{type,...(template?{template}:{}),quoteNo:'IDENTITY_'+width+'_'+type+'_'+template+'_'+paymentCases.indexOf(sample),date:'2026-12-09',customer:'Khách kiểm thử',vat:8,notes:'Ghi chú riêng của khách',rows:[{name:'Hàng thử',qty:1,price:100000,costPrice:100,supplierInfo:'NCC thử',designImage:true,image:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='}]});assert.equal(q.status,201,JSON.stringify(q.data));
 const context=await browser.newContext({viewport:{width,height:844}});await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await context.addInitScript(({token,user})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{token,user});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/#/quotes/'+q.data.id);await page.locator('#line-list tr').first().waitFor();
 const owner=type==='VIGIFTS'?'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI QUẢNG CÁO VIGIFTS':'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI BÁCH NGÂN';
 const other=type==='VIGIFTS'?'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI BÁCH NGÂN':'CÔNG TY TNHH SẢN XUẤT THƯƠNG MẠI QUẢNG CÁO VIGIFTS';
 const tax=type==='VIGIFTS'?'1801291722':'1801686576';
 const notes=sample.notes(owner)+'\n'+sample.customer(other)+(process.env.TEST_NOTES_TAX==='1'?'\n- Mã số thuế: '+tax:'');
 await page.locator('#quote-form [name=notes]').fill(notes);
 const response=page.waitForResponse(r=>r.url().includes('/api/staff/quotes/'+q.data.id)&&r.request().method()==='PUT');await page.keyboard.press('Control+s');assert.equal((await response).status(),200);
 const saved=(await f.call('/quotes/'+q.data.id,f.mgr)).data;if(saved.approvalStatus!=='approved'){const approved=await f.call('/quotes/'+q.data.id+'/approve',f.mgr,'POST',{revision:saved.revision});assert.equal(approved.status,200,JSON.stringify(approved.data));}
 await page.reload();await page.locator('#line-list tr').first().waitFor();assert.equal(await page.locator('#quote-form [name=notes]').inputValue(),notes);
 await page.evaluate(()=>{window.__prints=0;window.print=()=>{window.dispatchEvent(new Event('beforeprint'));window.__header=document.querySelector('#print-sheet .ps-brand')?.textContent;window.__prints++;window.dispatchEvent(new Event('afterprint'));};});
 const clickExport=async id=>{
  if(!await page.locator('#quote-download').isVisible())await page.locator('#quote-mobile-more').click();
  await page.locator('#quote-download').click();await page.locator(id).click();
 };
 await clickExport('#print-quote');await page.waitForFunction(()=>window.__prints===1);
 const header=await page.evaluate(()=>window.__header);assert.ok(header.includes(owner));assert.ok(header.includes(type==='VIGIFTS'?'1801291722':'1801686576'));
 // Native print during delayed cleanup must not receive the previous quote.
 await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
 assert.equal(await page.locator('#print-sheet > *').count(),0);
 const download=page.waitForEvent('download');await clickExport(template==='sale'?'#pdf-quote-sale':'#pdf-quote');const file=await download;assert.ok((await file.suggestedFilename()).endsWith('.pdf'));
 if(process.env.TEST_PDF_DIR)await file.saveAs(process.env.TEST_PDF_DIR+'/'+width+'-'+(template||type)+'.pdf');
 const pdfTask=getDocument({data:new Uint8Array(await readFile(await file.path())),useSystemFonts:false,useWasm:false});try{const pdf=await pdfTask.promise;const text=(await(await pdf.getPage(1)).getTextContent()).items.map(x=>x.str||'').join(' ');assert.ok(text.includes(owner));assert.ok(text.includes(tax));
  if(type==='HRC')assert.ok(text.indexOf('MST '+tax)>=0 && text.indexOf('MST '+tax)<text.indexOf('BẢNG BÁO GIÁ'));}finally{await pdfTask.destroy();}
 if(type==='HRC'){
  const fallback=await page.evaluate(async state=>{
   const banner=new Image();banner.src='hrc-letterhead.jpg';await banner.decode();
   const drawn=[];
   const pages=window.HrcPdf.createPages({state:{...state,rows:window.EditableQuotePdf.hrcRows(state)},images:[],banner,createCanvas:(width,height)=>{
    const canvas=Object.assign(document.createElement('canvas'),{width,height});
    const ctx=canvas.getContext('2d'),draw=ctx.fillText.bind(ctx);
    ctx.fillText=(...args)=>{drawn.push(args[0]);draw(...args);};return canvas;
   }});
   return {drawn,header:pages[0].toDataURL()};
  },saved.data);
  assert.ok(fallback.drawn.includes(owner+' · MST '+tax));
  if(process.env.TEST_PDF_DIR)await writeFile(process.env.TEST_PDF_DIR+'/'+width+'-fallback.png',Buffer.from(fallback.header.split(',')[1],'base64'));
 }
 if(!matrix && type==='VIGIFTS'){
  const path='/quotes/'+q.data.id,url=origin+'/api/staff'+path,before=writes;
  let leaks=0;
  const watch=()=>leaks++;
  page.on('download',watch);
  for(const mode of ['denied','offline','changed-during-build']){
   let reads=0;
   const intercept=async route=>{
    reads++;
    if(mode==='offline')return route.abort('internetdisconnected');
    if(mode==='denied')return route.fulfill({status:403,json:{error:'Không có quyền'}});
    if(reads===2){
     const prior=(await f.call(path,second)).data;
     const updated=await f.call(path,second,'PUT',{revision:prior.revision,data:{...prior.data,notes:'STK: 579268'}});
     assert.equal(updated.status,200);
     if(updated.data.approvalStatus!=='approved')assert.equal((await f.call(path+'/approve',second,'POST',{revision:updated.data.revision})).status,200);
    }
    return route.continue();
   };
   await page.route(url,intercept);
   await page.evaluate(()=>document.querySelector('#toasts').replaceChildren());
   await clickExport(mode==='denied'?'#print-quote':'#excel-quote');
   await page.locator('#toasts .err').first().waitFor();
   assert.match(await page.locator('#toasts').textContent(),/Tải lại báo giá/);
   await page.unroute(url,intercept);
   assert.ok(reads>=1);
   if(mode==='changed-during-build')assert.equal(reads,2);
   assert.equal(await page.evaluate(()=>window.__prints),1);
   assert.equal(await page.locator('#quote-form [name=notes]').inputValue(),notes);
   assert.equal(writes,before);
   assert.equal(leaks,0,mode);
  }
  page.off('download',watch);
 }
 // Stored custom/legacy exact-template bank numbers must survive reload and block actual buttons.
 for(const bad of (matrix?[sample.notes(other)]:[sample.notes(other),'Chủ tài khoản: CÔNG TY KHÁC', 'Số tài khoản: '+(type==='VIGIFTS'?'579268 tại Ngân hàng TMCP Á Châu - Chi Nhánh Cần Thơ':'159063909 tại Ngân Hàng TMCP Á Châu, CN Cần Thơ.')])){  const stored=(await f.call('/quotes/'+q.data.id,f.mgr)).data;
  const update=await f.call('/quotes/'+q.data.id,second,'PUT',{revision:stored.revision,data:{...stored.data,notes:bad}});assert.equal(update.status,200);
  const current=(await f.call('/quotes/'+q.data.id,second)).data;if(current.approvalStatus!=='approved')assert.equal((await f.call('/quotes/'+q.data.id+'/approve',second,'POST',{revision:current.revision})).status,200);
  if(!matrix && bad===sample.notes(other)){
   const before=writes;
   let leaked=0;
   const watch=()=>leaked++;
   page.on('download',watch);
   const buttons=['#excel-quote','#pdf-quote','#pdf-quote-nock','#print-quote'];
   if(template==='sale')buttons.push('#excel-quote-sale','#pdf-quote-sale');
   for(const button of buttons){
    if(type==='VIGIFTS' && button==='#pdf-quote-nock')continue;
    await page.evaluate(()=>document.querySelector('#toasts').replaceChildren());
    await clickExport(button);
    await page.waitForFunction(()=>document.querySelector('#toasts .err')||document.querySelector('#toasts')?.textContent.includes('Đã tải')||window.__prints>1);
    assert.equal(leaked,0,button);
    assert.match(await page.locator('#toasts').textContent(),/Tải lại báo giá/,button);
    assert.equal(await page.evaluate(()=>window.__prints),1);
   }
   page.off('download',watch);
   assert.equal(writes,before);
   assert.equal(await page.locator('#quote-form [name=notes]').inputValue(),notes);
  }
  await page.reload();await page.locator('#line-list tr').first().waitFor();assert.equal(await page.locator('#quote-form [name=notes]').inputValue(),bad);
  await page.evaluate(()=>{window.__prints=0;window.print=()=>{window.__prints++;};});
  let downloads=0;const record=()=>downloads++;page.on('download',record);
  await clickExport('#print-quote');await page.getByText(/Chưa thể in\/xuất báo giá:/).last().waitFor();assert.equal(await page.evaluate(()=>window.__prints),0);
  await clickExport(template==='sale'?'#pdf-quote-sale':'#pdf-quote');await page.getByText(/Chưa thể in\/xuất báo giá:/).last().waitFor();await page.waitForTimeout(200);assert.equal(downloads,0);page.off('download',record);
 }
 if(!matrix){
  // A legacy number is only replaced after explicit confirmation, even if it
  // matches the former template. Persist the new source through the CRM API.
  if(await page.locator('[data-quote-step=review]').isVisible())await page.locator('[data-quote-step=review]').click();
  const reset=page.locator('#quote-bank-reset'),area=page.locator('#quote-form [name=notes]');
  const original=await area.inputValue();
  if(type==='VIGIFTS'){
   const before=writes;
   await page.evaluate(()=>window.scrollTo(0,0));
   await clickExport('#excel-quote');
   await page.locator('#quote-bank-reset:visible').waitFor();
   assert.ok(await reset.evaluate(b=>b.getBoundingClientRect().top<innerHeight && b.getBoundingClientRect().bottom>0));
   assert.equal(await page.getByText('Đang tạo file Excel…').count(),0);
   assert.equal(writes,before);
   assert.equal(await area.inputValue(),original);
  }
  await reset.click();await page.locator('#quote-bank-keep').click();
  assert.equal(await area.inputValue(),original);
  await reset.click();await page.locator('#quote-bank-apply').click();
  const key=type==='VIGIFTS'?'VG':'BN',corrected=await area.inputValue();
  assert.ok(corrected.includes(key==='VG'?'159063909':'579268'));
  const put=page.waitForResponse(r=>r.request().method()==='PUT'&&r.url().endsWith('/quotes/'+q.data.id));
  await page.keyboard.press('Control+s');assert.equal((await put).status(),200);
  const fresh=(await f.call('/quotes/'+q.data.id,f.mgr)).data;
  assert.equal(fresh.data.defaultBankSource,key);
  await page.reload();await page.locator('#line-list tr').first().waitFor();
  assert.equal(await area.inputValue(),corrected);
  if(type==='VIGIFTS'){
   if(fresh.approvalStatus!=='approved'){
    assert.equal((await f.call('/quotes/'+q.data.id+'/approve',f.mgr,'POST',{revision:fresh.revision})).status,200);
    await page.reload();await page.locator('#line-list tr').first().waitFor();
   }
   const pending=page.waitForEvent('download');await clickExport('#excel-quote');
   const bytes=await readFile(await (await pending).path());
   const text=await page.evaluate(async b=>{
    const wb=new ExcelJS.Workbook();await wb.xlsx.load(new Uint8Array(b));
    return JSON.stringify(wb.worksheets[0].getSheetValues());
   },Array.from(bytes));
   assert.match(text,/159063909/);assert.doesNotMatch(text,/579268/);
  }
  await page.locator('#type-seg [data-value='+(key==='VG'?'B2B':'VIGIFTS')+']').click();
  assert.ok((await area.inputValue()).includes(key==='VG'?'579268':'159063909'));
  await page.reload();
 }
 if(type==='VIGIFTS'&&!matrix){
  await page.goto(origin+'/#/quotes/new');await page.locator('#type-seg [data-value=VIGIFTS]').waitFor();
  const note=page.locator('#quote-form [name=notes]');
  const switchTo=async choice=>page.locator('#type-seg [data-value='+choice+']').click();
  const step=async name=>{if(await page.locator('[data-quote-step='+name+']').isVisible())await page.locator('[data-quote-step='+name+']').click();};
  await step('review');
  await note.fill(await note.inputValue()+'\nGiữ điều khoản riêng');
  await step('info');
  for(const choice of ['VIGIFTS','SALE','VIGIFTS','B2B','HRC']){
   await switchTo(choice);
   const value=await note.inputValue(),vg=choice==='VIGIFTS';
   assert.ok(value.includes(vg?'159063909':'579268') && value.includes(vg?'1801291722':'1801686576') && value.includes(vg?'QUẢNG CÁO VIGIFTS':'BÁCH NGÂN'));
   assert.ok(value.includes('Giữ điều khoản riêng'));
   assert.equal(await page.locator('#quote-bank-warning').isVisible(),false);
  }
  await step('review');
  await note.fill((await note.inputValue()).replace('579268','12345678'));
  await step('info');
  await switchTo('VIGIFTS');assert.ok((await note.inputValue()).includes('12345678'));
 }
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({width,type,template,alias:sample.label,separator:sample.separator,savedReopened:true,realButtons:true}));await context.close();
}}finally{await browser.close();server.close();await f.client.close();}
