// Real CRM router + DOCX renderer, fake records and split-run templates; local requests only.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';import {readFile} from 'node:fs/promises';
import {unzipSync,zipSync,strFromU8,strToU8} from 'fflate';import {eq} from 'drizzle-orm';
import {setupLiquidation} from '../../tests/helpers/liquidation-fixture.ts';
import {orderLinesFromQuote,orderTotals} from '../../src/modules/sales/domain/sales.ts';
import {salesOrders,salesContracts,salesOrderLines} from '../../src/modules/sales/schema.ts';
import {customers,customerContacts} from '../../src/modules/customers/schema.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'/opt/codex/cua_node/lib/node_modules/playwright/index.mjs');
const f=await setupLiquidation(),root=new URL('../../trial-ui/',import.meta.url).pathname;
await f.db.insert(customers).values({id:'test-customer',name:'Khách giả',contact:'',phone:'',email:'',address:'',search:'',sourceVersion:1,syncedAt:f.stamp,createdAt:f.stamp});
await f.db.insert(customerContacts).values(['An','Bình'].map((name,i)=>({id:'person'+i,customerId:'test-customer',name,title:i?'Kế toán':'Giám đốc',createdBy:'mgr',createdAt:f.stamp,updatedAt:f.stamp})));
await f.db.update(salesOrders).set({customerId:'test-customer',contact:'An',subtotal:300,tax:24,total:324}).where(eq(salesOrders.id,'liq-order'));
await f.db.update(salesOrderLines).set({sku:'SAME',name:'Sản phẩm thứ nhất',unit:'Cái',qty:1,unitPrice:100,amount:100,taxRate:8}).where(eq(salesOrderLines.id,'liq-service'));
await f.db.insert(salesOrderLines).values({id:'second',orderId:'liq-order',lineNo:2,sku:'SAME',name:'Sản phẩm thứ hai',unit:'Bộ',qty:2,unitPrice:100,amount:200,taxRate:8});
const card={manualLine:true,sku:'LEGACY-CARD',name:'Thiệp cảm ơn',unit:'Tờ',qty:1,price:100,tax:8,manualDescription:'Giấy kem đặc biệt'};
const cup={sku:'CUP',name:'Ly',unit:'Cái',qty:1,price:100,tax:8,printDescription:'Logo riêng trên ly'};
const manualFixtures=[[card],[card,cup],[card,{...card,name:'Thiệp khác',manualDescription:'Giấy trắng khác'}],[card,{...card,manualDescription:'Giấy đỏ khác'}]].map(rows=>{const lines=orderLinesFromQuote({type:'B2B',rows}).reverse();return{rows,lines,totals:orderTotals(lines)};});
const html=`<html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><button id="open">Mở hồ sơ HĐKT</button><script type="module">import{openContractDocs,contractDetails}from'/contract-ui.js';window.manualFixtures=${JSON.stringify(manualFixtures)};window.notices=[];window.api=async(path,method='GET',body)=>{if(path==='/quotes/fixture-source')return{data:{rows:window.sourceRows}};const r=await fetch('/api'+path,{method,headers:{'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});const d=await r.json();if(!r.ok)throw Error(d.error);return d;};document.querySelector('#open').onclick=async()=>{window.detail=await api('/orders/liq-order');if(window.sourceRows){detail.order.quoteId='fixture-source';if(window.ambiguous)detail.lines=detail.lines.map(l=>({...l,sku:'SAME',name:'Trùng tên',unit:'Cái',qty:1,unitPrice:100}));}if(window.manualFixture){detail.lines=window.manualFixture.lines;Object.assign(detail.order,window.manualFixture.totals);}if(window.noLines)detail.lines=[];if(window.missingLines)delete detail.lines;await openContractDocs({detail,api,toast:m=>notices.push(m)});};window.ready=true;</script></html>`;
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://local');if(u.pathname.startsWith('/api/')){const chunks=[];for await(const c of req)chunks.push(c);const r=await f.call(u.pathname.slice(4),f.mgr,req.method,chunks.length?JSON.parse(Buffer.concat(chunks)):undefined);res.writeHead(r.status,{'Content-Type':'application/json'}).end(JSON.stringify(r.data));return;}
 if(u.pathname==='/'){res.end(html);return;}let bytes=await readFile(root+u.pathname);
 if(u.pathname.endsWith('.docx')){const files=unzipSync(bytes);files['word/document.xml']=strToU8(strFromU8(files['word/document.xml']).replaceAll('Related Chi tiết đơn hàngs','Related Chi</w:t></w:r><w:r><w:t xml:space="preserve"> tiết đơn hàngs'));bytes=zipSync(files);}
 res.setHeader('Content-Type',u.pathname.endsWith('.js')?'text/javascript':u.pathname.endsWith('.css')?'text/css':'application/octet-stream');res.end(bytes);
}catch(e){res.writeHead(500).end(e.message);}});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin=`http://127.0.0.1:${server.address().port}`,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
const ready=async p=>{await p.locator('.contract-docs[aria-busy=false]').waitFor();assert.equal(await p.locator('[data-status]').textContent(),'');};
const xml=b=>strFromU8(unzipSync(b)['word/document.xml']);
try{for(const width of [390,1280])for(const brand of ['BN','VG'])for(const signed of [false,true]){
 await f.db.update(salesContracts).set({legalEntity:brand,status:signed?'signed':'draft',signedDate:signed?'2026-12-12':null,data:JSON.stringify(signed?{details:{representativeName:'An',representativeTitle:'Chức vụ đã ký'}}:{})}).where(eq(salesContracts.id,'liq-contract'));
 const page=await browser.newPage({viewport:{width,height:1000},acceptDownloads:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());await page.goto(origin+'/#/contracts/liq-order');await page.waitForFunction(()=>window.ready);await page.locator('#open').click();await ready(page);
 assert.equal(await page.locator('[data-d="representativeTitle"]').inputValue(),signed?'Chức vụ đã ký':'Giám đốc');
 if(!signed){await page.locator('[data-d="representativeName"]').fill('Bình');assert.equal(await page.locator('[data-d="representativeTitle"]').inputValue(),'Kế toán');await page.locator('[data-d="representativeTitle"]').fill('Chức vụ riêng');await page.locator('[data-d="representativeName"]').fill('An');assert.equal(await page.locator('[data-d="representativeTitle"]').inputValue(),'Chức vụ riêng');await page.locator('[data-contact]').selectOption('person1');assert.equal(await page.locator('[data-d="representativeTitle"]').inputValue(),'Kế toán');await page.locator('[data-d="representativeTitle"]').fill('');await page.locator('[data-save]').click();await ready(page);await page.locator('[data-x]').first().click();await page.locator('#open').click();await ready(page);assert.equal(await page.locator('[data-d="representativeTitle"]').inputValue(),'','intentional clear survives save/reopen');}
 else assert.equal(await page.locator('[data-contact]').count(),0);
 const preview=await page.locator('.cd-frame').evaluate(fr=>fr.contentDocument.body.textContent);for(const name of ['Sản phẩm thứ nhất','Sản phẩm thứ hai'])assert.ok(preview.includes(name));assert.ok(preview.includes('324'));
 const download=page.waitForEvent('download');await page.locator('[data-one]').click();const word=await download;const content=xml(await readFile(await word.path()));for(const name of ['Sản phẩm thứ nhất','Sản phẩm thứ hai'])assert.ok(content.includes(name));
 await page.locator('.cd-frame').evaluate(fr=>{fr.contentWindow.print=()=>{fr.dataset.printCalled='yes';};});await page.locator('[data-print]').click();assert.equal(await page.locator('.cd-frame').getAttribute('data-print-called'),'yes');
 const pdfPage=await browser.newPage();await pdfPage.setContent(await page.locator('.cd-frame').evaluate(fr=>fr.contentDocument.documentElement.outerHTML));const pdf=await pdfPage.pdf({format:'A4'});assert.ok(pdf.length>5000);await pdfPage.close();
 const pack=page.waitForEvent('download');await page.locator('[data-zip]').click();const zip=unzipSync(await readFile(await(await pack).path()));assert.equal(Object.keys(zip).filter(n=>n.endsWith('.docx')).length,3);
 if(!signed){for(const flag of ['noLines','missingLines']){await page.locator('[data-x]').first().click();await page.evaluate(flag=>{window.noLines=false;window.missingLines=false;window[flag]=true;},flag);await page.locator('#open').click();await page.locator('.contract-docs[aria-busy=false]').waitFor();assert.match(await page.locator('[data-status]').textContent(),flag==='noLines'?/chưa có dòng/:/Chưa tải được/);assert.equal(await page.locator('[data-print]').isDisabled(),true);}}

 await page.locator('[data-x]').first().click();
 await page.evaluate(()=>{window.noLines=false;window.missingLines=false;window.sourceRows=[{sku:'SAME',name:'Sản phẩm thứ hai',unit:'Bộ',qty:2,printDescription:'In riêng B'},{sku:'SAME',name:'Sản phẩm thứ nhất',unit:'Cái',qty:1,printDescription:'In riêng A'}];});
 await page.locator('#open').click();await ready(page);
 const mapped=await page.locator('.cd-frame').evaluate(fr=>Array.from(fr.contentDocument.querySelectorAll('tr')).map(r=>r.textContent));
 assert.ok(mapped.some(t=>t.includes('Sản phẩm thứ nhất')&&t.includes('In riêng A')&&!t.includes('In riêng B')));
 assert.ok(mapped.some(t=>t.includes('Sản phẩm thứ hai')&&t.includes('In riêng B')&&!t.includes('In riêng A')));
 const mappedDownload=page.waitForEvent('download');await page.locator('[data-one]').click();const mappedXml=xml(await readFile(await(await mappedDownload).path()));
 const mappedRows=mappedXml.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g)||[];
 assert.ok(mappedRows.some(t=>t.includes('Sản phẩm thứ nhất')&&t.includes('In riêng A')&&!t.includes('In riêng B')));
 await page.locator('.cd-frame').evaluate(fr=>{fr.contentWindow.print=()=>{fr.dataset.printCalled='yes';};});await page.locator('[data-print]').click();assert.equal(await page.locator('.cd-frame').getAttribute('data-print-called'),'yes');
 const mappedPdf=await browser.newPage();await mappedPdf.setContent(await page.locator('.cd-frame').evaluate(fr=>fr.contentDocument.documentElement.outerHTML));assert.ok((await mappedPdf.pdf()).length>5000);await mappedPdf.close();
 await page.locator('[data-x]').first().click();
 await page.evaluate(()=>{window.ambiguous=true;window.sourceRows=[{sku:'SAME',name:'Trùng tên',unit:'Cái',qty:1,price:100,printDescription:'In riêng B'},{sku:'SAME',name:'Trùng tên',unit:'Cái',qty:1,price:100,printDescription:'In riêng A'}];});
 await page.locator('#open').click();await page.locator('.contract-docs[aria-busy=false]').waitFor();
 assert.match(await page.locator('[data-status]').textContent(),/Cần đối chiếu/);assert.ok(await page.locator('[data-print]').isDisabled());
 let unexpectedDownload=false;page.on('download',()=>{unexpectedDownload=true;});
 await page.locator('[data-one]').click();await page.locator('[data-zip]').click();
 assert.ok((await page.evaluate(()=>window.notices)).some(t=>t.includes('Cần đối chiếu')));assert.equal(unexpectedDownload,false);

 if(signed){for(let scenario=0;scenario<4;scenario++){
  await page.locator('[data-x]').first().click();
  await page.evaluate(i=>{window.ambiguous=false;window.manualFixture=window.manualFixtures[i];window.sourceRows=window.manualFixture.rows;},scenario);
  await page.locator('#open').click();await page.locator('.contract-docs[aria-busy=false]').waitFor();
  assert.equal(await page.locator('[data-d="representativeTitle"]').inputValue(),'Chức vụ đã ký');
  if(scenario===3){assert.match(await page.locator('[data-status]').textContent(),/Cần đối chiếu/);assert.ok(await page.locator('[data-print]').isDisabled());continue;}
  await ready(page);
  const text=await page.locator('.cd-frame').evaluate(fr=>fr.contentDocument.body.textContent);
  assert.ok(text.includes('Giấy kem đặc biệt'));if(scenario===1)assert.ok(text.includes('Logo riêng trên ly'));if(scenario===2)assert.ok(text.includes('Giấy trắng khác'));
  const dl=page.waitForEvent('download');await page.locator('[data-one]').click();const doc=xml(await readFile(await(await dl).path()));assert.ok(doc.includes('Giấy kem đặc biệt'));
  if(scenario===1)assert.ok(doc.includes('Logo riêng trên ly'));if(scenario===2)assert.ok(doc.includes('Giấy trắng khác'));
  await page.locator('.cd-frame').evaluate(fr=>{fr.contentWindow.print=()=>{fr.dataset.printCalled='yes';};});await page.locator('[data-print]').click();assert.equal(await page.locator('.cd-frame').getAttribute('data-print-called'),'yes');
  const p=await browser.newPage();await p.setContent(await page.locator('.cd-frame').evaluate(fr=>fr.contentDocument.documentElement.outerHTML));assert.ok((await p.pdf()).length>5000);await p.close();
  assert.deepEqual(await page.evaluate(()=>[detail.order.subtotal,detail.order.tax,detail.order.total]),await page.evaluate(()=>[manualFixture.totals.subtotal,manualFixture.totals.tax,manualFixture.totals.total]));
 }}
 const check=await f.call('/orders/liq-order',f.mgr);assert.deepEqual([check.data.order.subtotal,check.data.order.tax,check.data.order.total],[300,24,324]);assert.deepEqual(check.data.lines.map(l=>[l.qty,l.unitPrice,l.amount,l.taxRate]),[[1,100,100,8],[2,100,200,8]]);
 assert.deepEqual(errors,[]);console.log(`PASS ${width}px ${brand} ${signed?'signed':'draft'} preview/Word/ZIP/print/PDF, role and missing lines`);await page.close();
}}finally{await browser.close();await new Promise(r=>server.close(r));}
