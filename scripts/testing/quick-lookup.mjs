/** Local real CRM router/PGlite; never edits a production quote. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {eq} from 'drizzle-orm';
import {employees} from '../../src/modules/staff/schema.ts';
import {setup} from '../../tests/helpers/pos-fixture.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
import {fixture,sku} from '../../tests/helpers/warehouse-lifecycle-fixture.ts';
import {postMoves} from '../../src/modules/inventory/api/ledger.ts';
import {syncIncomingStock} from '../../src/modules/suppliers/api/incoming-stock.ts';
const docs=process.argv.includes('--docs');
const f=docs?await fixture():await setup();
if(docs){
 await postMoves(f.db,'mgr',[{sku,warehouseId:'vig',qty:8,kind:'adjust',refType:'adjustment',refId:'stock-8'}]);
 await f.hold();
 await syncIncomingStock(f.db,[sku]);
} else
await f.db.update(employees).set({positionId:'warehouse'}).where(eq(employees.id,'emp'));
import {products,productPrices} from '../../src/modules/catalog/schema.ts';
if(process.argv.includes('--quote')){
 await f.db.insert(products).values({sku:'00234',name:'Đĩa sứ',unit:'bộ',updatedAt:new Date().toISOString()});
 await f.db.insert(productPrices).values({sku:'00234',policyId:'retail',price:70000});
}
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url));let writes=0;
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),path=u.pathname;
 if(path.startsWith('/api/staff/')){let body;const chunks=[];for await(const chunk of req)chunks.push(chunk);if(chunks.length)body=JSON.parse(Buffer.concat(chunks).toString());
 if(req.method!=='GET'&&path.startsWith('/api/staff/quotes'))writes++;
 const bearer=req.headers.authorization?.replace(/^Bearer /,'')||'';const r=await f.call(path.slice('/api/staff'.length)+u.search,bearer?'__Host-bn-session='+bearer:'',req.method,body);
 res.writeHead(r.status,{'content-type':'application/json'}).end(JSON.stringify(r.data));return;}
 let data=await readFile(root+(path==='/'?'index.html':path));if(path==='/'||path==='/index.html')data=Buffer.from(data.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));
 res.setHeader('content-type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.ttf')?'font/ttf':'text/html');res.end(data);
 }catch(e){res.writeHead(500).end(e.message);}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
try{for(const [width,warehouse] of [[390,false],[1280,false],[390,true]]){
 const token=(docs?(warehouse?f.cookies.kho:f.cookies.mgr):(warehouse?f.emp:f.mgr)).split('=')[1];
 const context=await browser.newContext({viewport:{width,height:844}});
 await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await context.addInitScript(token=>localStorage.setItem('bn-v2-session',token),token);
 const page=await context.newPage(),errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
 page.setDefaultTimeout(30000);
 await page.goto(origin+'/#/home');
 let finishOld;
 if(!warehouse && process.argv.includes('--quote')){
   await page.locator('#quick-lookup').waitFor();
   const delayed=async id=>{
     let release;
     const gate=new Promise(resolve=>{release=resolve;});
     const path='**/api/staff/quotes/'+id;
     await page.route(path,async route=>{
       await gate;
       await route.fulfill({json:{id,revision:1,data:{type:'B2B',customer:'STALE',rows:[]}}});
     });
     const started=page.waitForRequest(path);
     await page.evaluate(id=>{location.hash='#/quotes/'+id;},id);
     await started;
     return async()=>{
       const done=page.waitForResponse(path);
       release();await (await done).finished();
       await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
     };
   };
   const first=await delayed('slow-first');
   finishOld=await delayed('slow-second');
   await first();
   assert.ok(await page.locator('#view-editor form').first().evaluate(e=>e.inert));
   await page.evaluate(()=>history.go(-2));
   await page.locator('#view-home').waitFor();
   assert.ok(await page.locator('#quick-lookup').isVisible());
 }
 await page.click('#quick-lookup');
 assert.ok(await page.locator('#lookup-query').evaluate(e=>document.activeElement===e));
 if(docs){
   await page.fill('#lookup-query',sku);
   const held=page.locator('#lookup-results [data-docs=held]');
   await held.filter({hasText:/5$/}).waitFor();
   await held.click();
   const panel=page.locator('#lookup-results section');
   await panel.getByText('Đang giao dịch · 5').waitFor();
   assert.equal(await panel.locator('a').count(),warehouse?0:1);
   if(!warehouse){
     assert.equal(await panel.locator('a').getAttribute('href'),'#/orders/'+f.order.id);
     await page.click('[data-docs=stock][data-wh=other]');
     await panel.getByText(/Chứng từ tạm giữ tại Kho khác/).waitFor();
     assert.equal(await panel.locator('a').count(),0);
   }
   const incoming=page.locator('#lookup-results [data-docs=incoming]');
   await incoming.click();
   await panel.getByText(/Đơn mua chờ về/).waitFor();
   if(!warehouse){
     assert.equal(await panel.locator('a').count(),3);
     assert.match(await panel.innerText(),/PO-a1[\s\S]*PO-a2[\s\S]*PO-b1/);
   }
   assert.ok(await page.locator('#lookup-dialog').evaluate(e=>e.scrollWidth<=e.clientWidth&&e.clientWidth<=innerWidth));
   await incoming.click();
   assert.equal(await panel.count(),0);
   let finish;
   const slow=new Promise(resolve=>{finish=resolve;});
   await page.route('**/inventory/lookup?q=*',async route=>{
     await slow;
     await route.fulfill({json:{products:[{sku,incoming:{qty:1,orders:[{orderId:'late',ticketNumber:'LATE',qty:1}]}}]}});
   });
   const request=page.waitForRequest(r=>r.url().includes('/inventory/lookup?q='));
   await incoming.click();
   await request;
   await page.fill('#lookup-query','missing-1234');
   await page.getByText('Không tìm thấy sản phẩm.',{exact:true}).first().waitFor();
   const done=page.waitForResponse(r=>r.url().includes('/inventory/lookup?q='));
   finish();await (await done).finished();
   assert.equal(await panel.count(),0);
   assert.equal(await page.locator('#lookup-results article').count(),0);
   await page.keyboard.press('Escape');
   assert.equal(writes,0);assert.deepEqual(errors,[]);
   await context.close();console.log(width,warehouse?'warehouse':'manager','docs OK');
   continue;
 }
 await page.fill('#lookup-query','00123');
 await page.locator('#lookup-results article').waitFor();
 assert.match(await page.innerText('#lookup-results'),/Ly sứ/);
 if(warehouse){
   assert.equal(await page.locator('#lookup-policy').isVisible(),false);
   assert.equal(await page.locator('#lookup-results strong').count(),0);
   assert.equal(await page.innerText('#lookup-title'),'Tra tồn kho');
 }else{
 await page.selectOption('#lookup-policy','retail');
 assert.match(await page.innerText('#lookup-results'),/100\.000/);
 await page.selectOption('#lookup-policy','retail-vat');
 assert.match(await page.innerText('#lookup-results'),/108\.000/);
 }
 assert.match(await page.innerText('#lookup-results'),/Kho POS\s+10\b/);
 const qty=page.locator('#lookup-results .lookup-stock b').filter({hasText:/^10$/}).first();
 assert.equal(await qty.evaluate(el=>getComputedStyle(el).color),'rgb(8, 116, 67)');
 assert.notEqual(await qty.evaluate(el=>getComputedStyle(el.parentElement).color),'rgb(8, 116, 67)');
 assert.ok(await page.locator('#lookup-dialog').evaluate(e=>e.scrollWidth<=e.clientWidth&&e.clientWidth<=innerWidth));
 if(process.env.SHOT_DIR)await page.screenshot({path:process.env.SHOT_DIR+'/lookup-'+width+(warehouse?'-warehouse':'')+'.png'});
 if(warehouse)assert.equal(await page.locator('[data-add-quote]').count(),0);
 else if(process.argv.includes('--quote')) {
   const add=page.locator('[data-add-quote]');
   assert.equal(await page.locator('#lookup-results article [data-add-quote="00123"]').innerText(),'+ Báo giá');
   await add.click();
   assert.equal(await page.locator('[data-drop]').count(),0);
   await page.selectOption('#lookup-policy','retail');
   await add.click();
   assert.ok(await add.isDisabled());
   await page.click('[data-lookup-close]');
   await page.locator('#lookup-dialog').waitFor({state:'hidden'});
   await page.click('#quick-lookup');
   assert.equal(await page.locator('[data-drop]').count(),0);
   await page.fill('#lookup-query','00123');
   await add.waitFor();
   await page.selectOption('#lookup-policy','retail');
   await add.click();
   await page.fill('#lookup-query','Ly sứ');
   await add.waitFor();
   assert.ok(await add.isDisabled());
   assert.equal(await page.locator('[data-drop]').count(),1);
   await page.click('[data-drop]');
   assert.ok(await add.isEnabled());
   await page.selectOption('#lookup-policy','retail');
   await add.click();
   await page.fill('#lookup-query','00234');
   await page.click('[data-add-quote="00234"]');
   assert.equal(await page.locator('[data-drop]').count(),2);
   await page.click('[data-open-quote]');
   await page.waitForURL('**/#/quotes/new',{timeout:5000});
   const lines=page.locator('#line-list tr[data-i]'), item=lines.first();
   await item.waitFor({state:'attached'});
   assert.equal(await item.locator('[data-k=sku]').inputValue(),'00123');
   assert.equal(await item.locator('[data-k=qty]').inputValue(),'1');
   assert.equal((await item.locator('[data-k=price]').inputValue()).replace(/\D/g,''),'100000');
   assert.equal(writes,0);
   assert.equal(await lines.count(),2);
   assert.equal(await item.locator('[data-k=unit]').inputValue(),'cái');
   assert.equal(await lines.nth(1).locator('[data-k=unit]').inputValue(),'bộ');
   assert.equal(await lines.nth(1).locator('[data-k=sku]').inputValue(),'00234');
   assert.equal((await lines.nth(1).locator('[data-k=price]').inputValue()).replace(/\D/g,''),'70000');
   await finishOld();
   assert.equal(await lines.count(),2);
   assert.equal(await item.locator('[data-k=sku]').inputValue(),'00123');
   {
     assert.ok(await page.locator('#quick-lookup').isVisible());
     await page.click('#quick-lookup');
     assert.equal(await page.locator('[data-drop]').count(),0);
     await page.fill('#lookup-query','00123');
     await add.waitFor();
     await page.selectOption('#lookup-policy','retail');
     await add.click();
     await page.click('[data-open-quote]');
     await lines.nth(2).waitFor({state:'attached'});
     assert.equal(await lines.count(),3);
     await page.evaluate(()=>{location.hash='#/home';});
     await page.click('#confirm-cancel');
     await page.waitForURL('**/#/quotes/new');
     assert.equal(await lines.count(),3);
   }
   assert.equal(writes,0);assert.deepEqual(errors,[]);
   await context.close();console.log(width,'quick quote OK');
   continue;
 }
 let release;
 const gate=new Promise(resolve=>{release=resolve;});
 await page.route('**/products?limit=30&q=slow',async route=>{
   await gate;
   await route.fulfill({json:{products:[{name:'Stale item',sku:'slow'}],warehouses:[]}});
 });
 const pending=page.waitForRequest(r=>r.url().endsWith('q=slow'));
 await page.fill('#lookup-query','slow');
 await pending;
 await page.fill('#lookup-query','missing-1234');
 await page.getByText('Không tìm thấy sản phẩm.',{exact:true}).first().waitFor();
 const done=page.waitForResponse(r=>r.url().endsWith('q=slow'));
 release();await (await done).finished();
 assert.equal(await page.locator('#lookup-results article').count(),0);
 await page.keyboard.press('Escape');
 await page.click('#chat-launcher');
 await page.click('#quick-chat');
 await page.locator('#view-chat').waitFor();
 assert.equal(writes,0);assert.deepEqual(errors,[]);
 await context.close();console.log(width,warehouse?'warehouse':'manager','OK');
}}finally{await browser.close();server.close();await f.client.close();}
