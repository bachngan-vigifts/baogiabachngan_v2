/** Real local editor, saved edits, previews and downloaded DOCX; no production calls. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {unzipSync,strFromU8} from 'fflate';
import {SaxesParser} from 'saxes';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url));
const server=createServer(async(req,res)=>{try{const path=new URL(req.url,'http://localhost').pathname;res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript;charset=utf-8':path.endsWith('.css')?'text/css;charset=utf-8':'text/html;charset=utf-8');res.end(path==='/'?'<!doctype html><body></body>':await readFile(root+path));}catch{res.writeHead(404).end();}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
try{for(const width of [1440,390])for(const brand of ['BN','VG']){
 const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port);
 for(const f of ['style.css','typography.css','mobile-design.css'])await page.addStyleTag({url:'/'+f});await page.addScriptTag({url:'/hrc-pdf.js'});
 await page.evaluate(async brand=>{
  const {openContractDocs}=await import('/contract-ui.js');
  const detail={order:{id:'o',quoteId:'q',quoteType:brand==='VG'?'VIGIFTS':'B2B',quoteNo:'BG_TEST',customerName:'CÔNG TY THỬ',contact:'Nguyễn An',address:'123 Đường thử, Đồng Tháp',subtotal:2775000,tax:222000,total:2997000},contract:{id:'k',contractNo:'LOCAL/2026',legalEntity:brand,canEdit:true,canEditFinancial:true,canManageTemplates:false,revision:1,status:'signed',signedDate:'2026-12-11',depositRate:30,paymentDays:5,data:{confirmedTermsVersion:1,details:{documentQualityVersion:1,advanceRequestDate:'2026-12-13'},plannedSigningDate:'2026-12-09'}},lines:[{sku:'A',name:'Sản phẩm thử',unit:'Bộ',qty:2.5,unitPrice:1110000,amount:2775000,taxRate:8}]};
  const api=async(path,method,body)=>{if(path==='/quotes/q')return {data:{rows:[{sku:'A',name:'Sản phẩm thử',unit:'Bộ',qty:2.5,bundleContents:'Tô 20 cm 01 Cái',printDescription:'In logo A & B',packagingDescription:'Hộp giấy'}]}};if(method==='PUT'&&detail.contract.status==='signed'){
    const k=detail.contract;
    globalThis.scheduleRequest=structuredClone(body);
    k.data.collectionChanges=[{before:{depositRate:k.depositRate,paymentDays:k.paymentDays}}];
    k.depositRate=body.depositRate;k.paymentDays=body.paymentDays;k.revision++;
    return {detail:structuredClone(detail)};
  }if(method==='PUT'){detail.contract.data=structuredClone(body.details);detail.contract.revision++;globalThis.saved=structuredClone(body);return {};}return {};};
  globalThis.fixture={detail,api,toast:()=>{}};globalThis.reopen=()=>openContractDocs(fixture);await reopen();
 },brand);
 const ready=()=>page.waitForFunction(()=>document.querySelector('.contract-docs')?.getAttribute('aria-busy')==='false'&&document.querySelector('.cd-frame')?.contentDocument.querySelector('section.docx'),null,{timeout:60000});
 await ready().catch(async e=>{console.error(await page.locator('body').innerText(),errors);throw e;});
 const signedFiles=async()=>{
   assert.equal(await page.locator('[data-save]').isVisible(),false);
   await page.locator('[data-doc="TAM_UNG"]').click();await ready();
   const preview=await page.frameLocator('.cd-frame').locator('body').innerText();
   assert.match(preview,/Cần Thơ, ngày 13 tháng 12 năm 2026/);
   assert.match(preview,/ký ngày\s+11(?:\/12\/| tháng 12 năm )2026/);
   const one=page.waitForEvent('download');await page.locator('[data-one]').click();
   const xml=bytes=>strFromU8(unzipSync(bytes)['word/document.xml']);
   const single=xml(await readFile(await(await one).path()));
   const archive=page.waitForEvent('download');await page.locator('[data-zip]').click();
   const zip=unzipSync(await readFile(await(await archive).path()));
   assert.equal(xml(zip['TAM_UNG.docx']),single);
   return ['HDKT','TAM_UNG','BBNT'].map(type=>xml(zip[type+'.docx']));
 };
 const issued=await signedFiles();
 const revision=await page.evaluate(()=>fixture.detail.contract.revision);
 await page.locator('[data-rate]').fill('40');
 await page.locator('[data-days]').fill('7');
 await page.locator('[data-update-collection]').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 await page.locator('[data-update-collection]').click();
 await page.waitForFunction(()=>globalThis.scheduleRequest);
 assert.deepEqual(await page.evaluate(()=>scheduleRequest),{revision,depositRate:40,paymentDays:7,returnDetail:true});
 await page.locator('[data-x]').last().click();await page.evaluate(()=>reopen());await ready();
 assert.equal(await page.locator('[data-rate]').inputValue(),'40');
 assert.equal(await page.locator('[data-days]').inputValue(),'7');
 assert.equal(await page.locator('[data-d="depositRate"]').inputValue(),'30');
 assert.equal(await page.locator('[data-d="paymentDays"]').inputValue(),'5');
 assert.deepEqual(await signedFiles(),issued);
 await page.locator('[data-x]').last().click();
 await page.evaluate(()=>{
   Object.assign(fixture.detail.contract,{status:'draft',signedDate:null,data:{plannedSigningDate:'2027-02-31',details:{documentQualityVersion:1}}});
   globalThis.warnings=[]; fixture.toast=msg=>warnings.push(msg);
   return reopen();
 });
 await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('không hợp lệ'));
 assert.ok(await page.locator('[data-print]').isDisabled());
 for(const button of ['data-save','data-one','data-zip']){
   const count=await page.evaluate(()=>warnings.length);
   await page.locator('['+button+']').click();
   await page.waitForFunction(n=>warnings.length>n && warnings.at(-1).includes('không hợp lệ'),count);
 }
 assert.equal(await page.evaluate(()=>globalThis.saved),undefined);
 await page.locator('[data-d="signedDate"]').fill('2028-02-29');
 await page.locator('[data-refresh]').click();await ready();
 const leap=await page.frameLocator('.cd-frame').locator('body').innerText();
 assert.match(leap,/29 tháng 02 năm 2028/);
 await page.locator('[data-save]').click();
 await page.waitForFunction(()=>globalThis.saved?.plannedSigningDate==='2028-02-29');
 assert.equal(await page.evaluate(()=>fixture.detail.contract.signedDate),null);
 for (const legacy of [undefined,'2027-02-29','2028-02-29']){
   await page.locator('[data-x]').last().click();
   await page.evaluate(date=>{
     Object.assign(fixture.detail.contract,{calendarDate:date==='2028-02-29'?date:null,sourceTerms:{signedDate:'2026-01-01'},
       data:{details:{signedDate:date,advanceRequestDate:'2028-02-18',documentQualityVersion:1}}});
     return reopen();
   },legacy);
   if(legacy!=='2028-02-29'){
     await page.waitForFunction(()=>document.querySelector('[data-status]')?.textContent.includes('không hợp lệ'));
     assert.ok(await page.locator('[data-print]').isDisabled());
     assert.equal(await page.locator('[data-d="signedDate"]').inputValue(),'');
     continue;
   }
   await ready();
   assert.equal(await page.locator('[data-d="signedDate"]').inputValue(),legacy);
   const one=page.waitForEvent('download');await page.locator('[data-one]').click();
   const xml=bytes=>strFromU8(unzipSync(bytes)['word/document.xml']).replace(/<[^>]*>/g,'');
   const single=xml(await readFile(await(await one).path()));
   assert.match(single,/29 tháng 02 năm 2028/);
   const archive=page.waitForEvent('download');await page.locator('[data-zip]').click();
   const zip=unzipSync(await readFile(await(await archive).path()));
   assert.equal(xml(zip['HDKT.docx']),single);
   assert.match(xml(zip['TAM_UNG.docx']),/18 tháng 02 năm 2028/);
   assert.doesNotMatch(xml(zip['TAM_UNG.docx']),/ký ngày\s+29/);
 }
 assert.deepEqual(errors,[]);await page.close();console.log(`PASS ${brand} ${width}px signed collection amendment and Word/ZIP parity`);
}}finally{await browser.close();await new Promise(r=>server.close(r));}
