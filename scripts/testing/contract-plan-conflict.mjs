/** Local editor with conflicting dates, no external calls. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url));
const server=createServer(async(req,res)=>{try{const path=new URL(req.url,'http://localhost').pathname;res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript;charset=utf-8':path.endsWith('.css')?'text/css;charset=utf-8':'text/html;charset=utf-8');res.end(path==='/'?'<!doctype html><body></body>':await readFile(root+path));}catch{res.writeHead(404).end();}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
try{for(const width of [1440,390])for(const brand of ['BN','VG']){
 const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port);
 for(const f of ['style.css','typography.css','mobile-design.css'])await page.addStyleTag({url:'/'+f});await page.addScriptTag({url:'/hrc-pdf.js'});
 await page.evaluate(async brand=>{
  const {openContractDocs}=await import('/contract-ui.js');
  globalThis.calls=[];globalThis.notices=[];
  const contract={id:'k',contractNo:'TEST',legalEntity:brand,revision:8,status:'draft',signedDate:null,canEdit:true,
    dateConflict:true,calendarDate:null,depositRate:30,paymentDays:5,
    data:{plannedSigningDate:'2028-03-02',details:{signedDate:'2028-02-29',advanceRequestDate:'2028-02-19',documentQualityVersion:1}}};
  globalThis.show=manager=>openContractDocs({
    detail:{contract:{...structuredClone(contract),canEditFinancial:manager},order:{id:'o',customerName:'Thử',total:100},lines:[]},
    toast:m=>notices.push(m),api:async(path,method,body)=>{
      if(method==='PUT')calls.push({path,body:structuredClone(body)});
      return {};
    }
  });
  await show(false);
 },brand);
 const wait=()=>page.waitForFunction(()=>document.querySelector('.contract-docs')?.getAttribute('aria-busy')==='false');
 await wait();
 assert.equal(await page.locator('[data-plan-confirm]').count(),0);
 await page.locator('[data-x]').last().click();
 await page.evaluate(()=>show(true));await wait();
 const message=await page.locator('[data-plan-conflict]').innerText();
 assert.match(message,/29\/02\/2028/);assert.match(message,/02\/03\/2028/);
 assert.ok(await page.locator('[data-print]').isDisabled());
 let downloads=0;page.on('download',()=>downloads++);
 for(const key of ['data-one','data-zip']){
   await page.locator('['+key+']').click();await wait();
   assert.match(await page.evaluate(()=>notices.at(-1)),/không khớp/);
 }
 assert.equal(downloads,0);
 await page.locator('[data-d="representativeTitle"]').fill('Giám đốc');
 await page.locator('[data-save]').click();await wait();
 const saved=await page.evaluate(()=>calls[0].body);
 assert.equal(saved.details.details.representativeTitle,'Giám đốc');
 for(const key of ['depositRate','paymentDays','plannedSigningDate','confirmPlannedDate'])assert.ok(!(key in saved));
 assert.ok(!('signedDate' in saved.details.details));
 const choice=page.locator('[data-plan-choice]');
 assert.equal(await choice.inputValue(),'');
 const confirm=page.locator('[data-plan-confirm]');
 await confirm.click();assert.match(await page.evaluate(()=>notices.at(-1)),/hợp lệ/);
 await choice.fill('2028-02-29');
 page.once('dialog',d=>d.dismiss());await confirm.click();
 assert.equal(await page.evaluate(()=>calls.length),1);
 page.once('dialog',d=>d.accept());await confirm.click();
 await page.locator('.contract-docs').waitFor({state:'detached'});
 assert.deepEqual(await page.evaluate(()=>calls.slice(1)),[{path:'/contracts/k',body:{
   revision:9,confirmPlannedDate:true,plannedSigningDate:'2028-02-29',returnDetail:true}}]);
 assert.deepEqual(errors,[]);await page.close();console.log('PASS date conflict',brand,width);
}}finally{await browser.close();await new Promise(r=>server.close(r));}
