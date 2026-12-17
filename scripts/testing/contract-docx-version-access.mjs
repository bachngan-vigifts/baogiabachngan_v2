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
  const line={sku:'A',name:'Sản phẩm trùng',unit:'Bộ',qty:1,unitPrice:100000,amount:100000,taxRate:8};
  const detail={order:{id:'o',quoteId:'q',quoteType:brand==='VG'?'VIGIFTS':'B2B',quoteNo:'BG_TEST',customerName:'KHÁCH THỬ',address:'Đồng Tháp',subtotal:200000,tax:16000,total:216000},contract:{id:'k',contractNo:'LOCAL-LEGACY',legalEntity:brand,canEdit:true,canEditFinancial:false,canChangeDocumentVersion:false,revision:1,status:'draft',signedDate:null,depositRate:50,paymentDays:5,data:{plannedSigningDate:'2026-12-09'}},lines:[{...line},{...line,name:"Mẫu thứ hai"}]};
  const api=async(path,method,body)=>{if(path==='/quotes/q')return {data:{rows:[{...detail.lines[1],printDescription:'Logo thứ hai'},{...detail.lines[0],printDescription:'Logo thứ nhất'}]}};if(method==='PUT'){globalThis.writes=(globalThis.writes||0)+1;globalThis.saved=structuredClone(body);detail.contract.data=structuredClone(body.details);return {};}return {};};
  globalThis.toasts=[];globalThis.fixture={detail,api,toast:message=>toasts.push(message)};globalThis.reopen=()=>openContractDocs(fixture);await reopen();
 },brand);
 const ready=()=>page.waitForFunction(()=>document.querySelector('.contract-docs')?.getAttribute('aria-busy')==='false'&&document.querySelector('.cd-frame')?.contentDocument.querySelector('[data-word-index]'),null,{timeout:60000});
 await ready();assert.equal(await page.locator('[data-d="documentQualityVersion"]').isDisabled(),true);
 await page.locator('[data-d="representativeTitle"]').fill('Chức vụ được phép sửa');await page.locator('[data-save]').click();await page.waitForFunction(()=>globalThis.saved);
 assert.equal(await page.evaluate(()=>saved.details.details.documentQualityVersion),0);
 await page.locator('[data-x]').last().click();await page.evaluate(()=>reopen());await ready();
 assert.equal(await page.locator('[data-d="representativeTitle"]').inputValue(),'Chức vụ được phép sửa');
 const check=(bytes,type)=>{const xml=strFromU8(unzipSync(bytes)['word/document.xml']);new SaxesParser({xmlns:true}).write(xml).close();if(type!=='TAM_UNG'){assert.match(xml,/Logo thứ nhất/);assert.match(xml,/Logo thứ hai/);}return xml;};
 for(const type of ['HDKT','TAM_UNG','BBNT']){
  await page.locator(`[data-doc="${type}"]`).click();await ready();
  if(type!=='TAM_UNG'){const text=await page.frameLocator('.cd-frame').locator('body').innerText();assert.match(text,/Logo thứ nhất/);assert.match(text,/Logo thứ hai/);}
  const downloading=page.waitForEvent('download');await page.locator('[data-one]').click();check(await readFile(await(await downloading).path()),type);
 }
 const downloading=page.waitForEvent('download');await page.locator('[data-zip]').click();const zip=unzipSync(await readFile(await(await downloading).path()));for(const type of ['HDKT','TAM_UNG','BBNT'])check(zip[type+'.docx'],type);
 // Draft legacy rows with different notes must also fail closed in the original version.
 // Inject the ambiguity only for the rejection scenario.
 await page.locator('[data-x]').last().click();await page.evaluate(()=>{fixture.detail.contract.canChangeDocumentVersion=true;fixture.detail.lines[1].name=fixture.detail.lines[0].name;return reopen();});
 await page.locator('[data-status]').filter({hasText:'Cần đối chiếu'}).waitFor();
 assert.equal(await page.locator('[data-notes] select').count(),2);
 assert.equal(await page.locator('[data-d="documentQualityVersion"]').isDisabled(),false);
 await page.locator('[data-d="representativeTitle"]').fill('Nháp chưa lưu vẫn giữ');
 const previousWrites=await page.evaluate(()=>writes);
 await page.locator('[data-d="documentQualityVersion"]').selectOption('1');await page.locator('[data-refresh]').click();await page.waitForFunction(()=>document.querySelector('.contract-docs').getAttribute('aria-busy')==='false');
 assert.match(await page.locator('[data-status]').innerText(),/Cần đối chiếu/);
 await page.evaluate(()=>{toasts=[];});await page.locator('[data-save]').click();
 await page.waitForFunction(()=>toasts.some(t=>/Cần đối chiếu/.test(t))&&document.querySelector('.contract-docs').getAttribute('aria-busy')==='false');
 assert.equal(await page.evaluate(()=>writes),previousWrites,'failed preflight must not send PUT');
 assert.equal(await page.evaluate(()=>fixture.detail.contract.data.details.documentQualityVersion),0);
 assert.equal(await page.locator('[data-d="representativeTitle"]').inputValue(),'Nháp chưa lưu vẫn giữ');
 await page.locator('[data-d="documentQualityVersion"]').selectOption('0');await page.locator('[data-save]').click();
 await page.waitForFunction(n=>writes===n+1,previousWrites);
 await page.evaluate(()=>{fixture.detail.lines[1].name='Mẫu thứ hai';});
 await page.locator('[data-x]').last().click();await page.evaluate(()=>reopen());await ready();
 assert.equal(await page.locator('[data-d="documentQualityVersion"]').inputValue(),'0');
 assert.equal(await page.locator('[data-d="representativeTitle"]').inputValue(),'Nháp chưa lưu vẫn giữ');
 const wordAgain=page.waitForEvent('download');await page.locator('[data-one]').click();check(await readFile(await(await wordAgain).path()),'HDKT');
 const zipAgain=page.waitForEvent('download');await page.locator('[data-zip]').click();const reopened=unzipSync(await readFile(await(await zipAgain).path()));for(const type of ['HDKT','TAM_UNG','BBNT'])check(reopened[type+'.docx'],type);

 assert.deepEqual(errors,[]);await page.close();console.log(`PASS ${brand} ${width}px employee draft/save/reopen, legacy Word/ZIP and Manager opt-in guard`);
}}finally{await browser.close();await new Promise(r=>server.close(r));}
