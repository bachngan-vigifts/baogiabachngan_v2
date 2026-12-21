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
try{for(const width of process.env.WIDTH?[Number(process.env.WIDTH)]:[1440,390])for(const brand of ['BN','VG']){
 const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port);
 for(const f of ['style.css','typography.css','mobile-design.css'])await page.addStyleTag({url:'/'+f});await page.addScriptTag({url:'/hrc-pdf.js'});
 await page.evaluate(async brand=>{
  const {openContractDocs}=await import('/contract-ui.js');
  const detail={order:{id:'o',quoteId:'q',quoteType:brand==='VG'?'VIGIFTS':'B2B',quoteNo:'BG_TEST',customerName:'CÔNG TY THỬ',contact:'Nguyễn An',address:'123 Đường thử, Đồng Tháp',subtotal:2775000,tax:222000,total:2997000},contract:{id:'k',contractNo:'LOCAL/2026',legalEntity:brand,canEdit:true,canEditFinancial:true,canManageTemplates:false,canChangeDocumentVersion:true,revision:1,status:'draft',signedDate:null,depositRate:30,paymentDays:5,data:{details:{signedDate:'2026-12-09'}}},lines:[{sku:'A',name:'Sản phẩm thử',unit:'Bộ',qty:2.5,unitPrice:1110000,amount:2775000,taxRate:8}]};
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
 await page.locator('[data-d="documentQualityVersion"]').selectOption('1');await page.locator('[data-refresh]').click();await ready();
 await page.locator('[data-d="advanceRequestDate"]').fill('2026-12-13');
 await page.locator('[data-d="issuePlace"]').fill('Cần Thơ');await page.locator('[data-d="handoverYear"]').fill('2026');
 const desc=page.frameLocator('.cd-frame').locator('[data-word-index]').filter({hasText:'Bộ gồm:'}).first();
 assert.equal(await desc.locator('br').count(),2);await desc.fill('Sản phẩm thử\nBộ gồm: Tô 20 cm 01 Cái\nIn ấn: Nội dung riêng đã lưu\nĐóng gói: Hộp giấy');
 page.once('dialog',dialog=>dialog.accept());
 await page.locator('[data-save]').click();await page.waitForFunction(()=>globalThis.saved);await page.locator('[data-x]').last().click();await page.evaluate(()=>reopen());await ready();
 assert.equal(await page.locator('[data-d="handoverYear"]').inputValue(),'2026');
 for(const type of ['HDKT','TAM_UNG','BBNT']){
  await page.locator(`[data-doc="${type}"]`).click();await ready();const preview=await page.frameLocator('.cd-frame').locator('body').innerText();
  if(type==='TAM_UNG')await page.screenshot({path:`/tmp/docx-quality-${brand}-${width}.png`});
  const downloading=page.waitForEvent('download');await page.locator('[data-one]').click();const download=await downloading;const bytes=await readFile(await download.path());const xml=strFromU8(unzipSync(bytes)['word/document.xml']);new SaxesParser({xmlns:true}).write(xml).close();
  const text=[...xml.matchAll(/<w:t\b[^>]*>([^<]*)<\/w:t>/g)].map(m=>m[1]).join('');
  if(type==='TAM_UNG'){assert.match(text,/dự thảo chưa ký/);assert.match(text,/Cần Thơ, ngày 13 tháng 12 năm 2026/);assert.match(text,/giữa CÔNG TY THỬ/);assert.match(preview,/Cần Thơ, ngày 13 tháng 12 năm 2026/);}
  else{assert.match(text,/Nội dung riêng đã lưu/);assert.match(preview,/Nội dung riêng đã lưu/);assert.match(text,/2,5 Bộ/);assert.doesNotMatch(text,/1\.110\.000,00/);assert.match(text,/2\.997\.000/);}
  if(type==='BBNT'){assert.match(text,/Đồng Tháp, ngày .... tháng .... năm 2026/);assert.doesNotMatch(text,/02 bản bản|tại Theo/);}
 }
 await page.locator('[data-x]').last().click();
 await page.evaluate(()=>{Object.assign(fixture.detail.contract,{status:'signed',signedDate:'2026-12-11'});return reopen();});
 await ready();
 const signedFiles=async()=>{
   assert.equal(await page.locator('[data-d="documentQualityVersion"]').isDisabled(),true);
   assert.equal(await page.locator('[data-save]').isVisible(),false);
   await page.locator('[data-doc="TAM_UNG"]').click();await ready();
   const preview=await page.frameLocator('.cd-frame').locator('body').innerText();
   assert.match(preview,/ngày 13 tháng 12 năm 2026/);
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
 await page.locator('[data-update-collection]').evaluate(el=>el.scrollIntoView({block:'center'}));
 await page.locator('[data-update-collection]').click();
 await page.waitForFunction(()=>globalThis.scheduleRequest);
 assert.deepEqual(await page.evaluate(()=>scheduleRequest),{revision,depositRate:40,paymentDays:7,returnDetail:true});
 await page.locator('[data-x]').last().click();await page.evaluate(()=>reopen());await ready();
 assert.equal(await page.locator('[data-rate]').inputValue(),'40');
 assert.equal(await page.locator('[data-days]').inputValue(),'7');
 assert.equal(await page.locator('[data-d="depositRate"]').inputValue(),'30');
 assert.equal(await page.locator('[data-d="paymentDays"]').inputValue(),'5');
 assert.deepEqual(await signedFiles(),issued);
 assert.deepEqual(errors,[]);await page.close();console.log(`PASS ${brand} ${width}px preview/save/reopen/three DOCX downloads`);
}}finally{await browser.close();await new Promise(r=>server.close(r));}
