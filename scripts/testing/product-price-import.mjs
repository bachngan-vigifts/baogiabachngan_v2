/** Local real CRM router/PGlite; never edits a production quote. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {eq} from 'drizzle-orm';
import {products,productPrices} from '../../src/modules/catalog/schema.ts';
import {setup} from '../../tests/helpers/pos-fixture.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const f=await setup({productBrand: 'Minh Long'}),user=(await f.call('/me',f.mgr)).data.user,token=f.mgr.split('=')[1];
await f.db.insert(products).values(Array.from({length:100},(_,i)=>({sku:'PAGE-'+i,name:'Fixture '+i,updatedAt:new Date().toISOString()})));
await f.db.insert(productPrices).values(Array.from({length:100},(_,i)=>({sku:'PAGE-'+i,policyId:'retail',price:1})));
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url));
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),path=u.pathname;
 if(path.startsWith('/api/staff/')){let body;const chunks=[];for await(const chunk of req)chunks.push(chunk);if(chunks.length)body=JSON.parse(Buffer.concat(chunks).toString());
 const bearer=req.headers.authorization?.replace(/^Bearer /,'')||'';const r=await f.call(path.slice('/api/staff'.length)+u.search,bearer?'__Host-bn-session='+bearer:'',req.method,body);
 res.writeHead(r.status,{'content-type':'application/json'}).end(JSON.stringify(r.data));return;}
 let data=await readFile(root+(path==='/'?'index.html':path));if(path==='/'||path==='/index.html')data=Buffer.from(data.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));
 res.setHeader('content-type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.ttf')?'font/ttf':'text/html');res.end(data);
 }catch(e){res.writeHead(500).end(e.message);}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
try{for(const width of [1440,390]){
 await f.db.update(productPrices).set({price:100000}).where(eq(productPrices.sku,'00123'));
 const context=await browser.newContext({viewport:{width,height:900},acceptDownloads:true});
 await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await context.addInitScript(({token,user})=>{localStorage.setItem('bn-api-region-manual-off','1');localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{token,user});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'/#/products');
 const template=page.locator('[data-product-action="price-template"]');
 // Product data tools may live inside a mobile popover.
 const reveal=async button=>{if(!await button.isVisible())await button.evaluate(b=>b.closest('[popover]')?.showPopover());};
 await reveal(template);const downloaded=page.waitForEvent('download');await template.click();const download=await downloaded;
 assert.equal(download.suggestedFilename(),'Mau-cap-nhat-gia.xlsx');
 const fileBytes=[...await readFile(await download.path())];
 const headers=await page.evaluate(bytes=>{const b=XLSX.read(new Uint8Array(bytes),{type:'array'});return XLSX.utils.sheet_to_json(b.Sheets[b.SheetNames[0]],{header:1})[0];},fileBytes);
 assert.deepEqual(headers,['SKU','Giá bán lẻ','Giá bán lẻ (+ VAT)','Chịu thuế','Thuế đầu vào (%)','Thuế đầu ra (%)','Chính sách thuế']);
 const open=page.locator('[data-product-action="prices"]');await reveal(open);await open.click();
 const dlg=page.getByRole('dialog',{name:'Cập nhật giá bằng Excel'});await dlg.waitFor();
 const bytes=await page.evaluate(({headers,width})=>{const x=XLSX,b=x.utils.book_new();x.utils.book_append_sheet(b,x.utils.aoa_to_sheet([headers,...Array.from({length:100},(_,i)=>['PAGE-'+i,2]),['00123',108000,'','Có',8,8,'Giá chưa bao gồm thuế']]),'Cap nhat gia');return [...new Uint8Array(x.write(b,{type:'array',bookType:'xlsx'}))];},{headers,width});
 await dlg.locator('[data-file]').setInputFiles({name:'gia.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(bytes)});
 await dlg.locator('[data-review]').click();await page.waitForFunction(()=>!document.querySelector('[data-apply]').disabled);
 assert.equal(await dlg.locator('[data-preview-rows] tr').count(),100);
 await dlg.locator('[data-preview-page]').selectOption('1');
 const cell101=dlg.locator('[data-preview-rows] tr').first();assert.match(await cell101.innerText(),/00123/);assert.equal(await cell101.locator('[data-label=Sau]').innerText(),'108000');
 await dlg.locator('[data-preview-page]').selectOption('0');await dlg.locator('[data-preview-page]').selectOption('1');
 await mkdir('/tmp/price-excel-review',{recursive:true});await page.screenshot({path:'/tmp/price-excel-review/'+width+'.png'});
 await dlg.locator('[data-apply]').click();await page.waitForFunction(()=>document.querySelector('[data-error]').textContent.includes('Đã cập nhật 101 SKU'));
 const product=(await f.call('/products/00123',f.mgr)).data.product;
 assert.equal(product.prices.find(p=>p.policyId==='retail').price,108000);assert.equal(product.prices.find(p=>p.policyId==='retail-vat').price,100000);assert.equal(product.taxOut,8);
 const quotePrice=async()=>{
  const q=await context.newPage();await q.goto(origin+'/#/quotes/new');await q.locator('[data-add-first]').click();await q.locator('#picker-search').fill('00123');await q.locator('#picker-list [data-sku="00123"] [data-add]').click();await q.locator('#picker-dialog [data-close]').first().click();const price=await q.locator('#line-list [data-k=price]').first().inputValue();await q.close();return price;
 };
 assert.equal(await quotePrice(),'108.000');
 const taxBytes=await page.evaluate(()=>{const x=XLSX,b=x.utils.book_new();x.utils.book_append_sheet(b,x.utils.aoa_to_sheet([['SKU','Chính sách thuế'],['00123','Giá đã bao gồm thuế']]),'Tax');return [...new Uint8Array(x.write(b,{type:'array',bookType:'xlsx'}))];});
 await dlg.locator('[data-file]').setInputFiles({name:'tax.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(taxBytes)});
 assert.equal(await dlg.locator('[data-apply]').isDisabled(),true);
 await dlg.locator('[data-review]').click();await dlg.locator('[role=note]').waitFor();assert.match(await dlg.locator('[role=note]').innerText(),/báo giá mới/);
 await dlg.locator('[data-apply]').click();await page.waitForFunction(()=>document.querySelector('[data-error]').textContent.includes('Đã cập nhật 1 SKU'));
 assert.equal((await f.call('/products/00123',f.mgr)).data.product.prices.find(p=>p.policyId==='retail').price,108000);
 assert.equal(await quotePrice(),'100.000');
 assert.deepEqual(errors,[]);console.log(JSON.stringify({width,template:true,preview:true,applied:true}));await context.close();
}}finally{await browser.close();server.close();await f.client.close();}
