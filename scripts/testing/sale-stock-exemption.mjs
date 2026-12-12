/** Local real router/DB, synthetic records, no production writes or external traffic. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {setupSaleStock} from '../../tests/helpers/sale-stock-exemption-fixture.ts';
import {eq} from 'drizzle-orm';
import {salesOrderLines} from '../../src/modules/sales/schema.ts';
import {products} from '../../src/modules/catalog/schema.ts';
import {stockMoves} from '../../src/modules/inventory/schema.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
let f=await setupSaleStock();const out=process.env.REVIEW_DIR||'/tmp/packing-adjustment';await mkdir(out,{recursive:true});
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url)),requests=[];let loseReply=false;
const server=createServer(async(req,res)=>{try{
 const u=new URL(req.url,'http://localhost');
 if(u.pathname.startsWith('/api/staff/')){
  requests.push({path:u.pathname,method:req.method});const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const token=req.headers.authorization?.replace(/^Bearer /,'')||'';
  const r=await f.call(u.pathname.slice('/api/staff'.length)+u.search,token?'__Host-bn-session='+token:'',req.method,chunks.length?JSON.parse(Buffer.concat(chunks).toString()):undefined);
  if(loseReply&&u.pathname.endsWith('/adjust-quantities')&&r.status===200){loseReply=false;res.writeHead(502,{'content-type':'application/json'}).end(JSON.stringify({message:'Kết nối gián đoạn sau xử lý, chưa rõ kết quả. Gửi lại cùng mã thao tác.',code:'OUTCOME_UNKNOWN'}));return;}
  res.writeHead(r.status,{'content-type':'application/json'}).end(JSON.stringify(r.data));return;
 }
 const path=u.pathname==='/'?'/index.html':u.pathname;let bytes=await readFile(root+path);
 if(path.endsWith('.html'))bytes=Buffer.from(bytes.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));
 const type=path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.png')?'image/png':'text/html';res.writeHead(200,{'content-type':type}).end(bytes);
}catch{res.writeHead(404).end('Fixture resource unavailable');}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']}),results=[];
try{
 for(const width of [390,1440]){
  if(width===1440){await f.client.close();f=await setupSaleStock();}
  await f.db.update(salesOrderLines).set({qty:54}).where(eq(salesOrderLines.id,'liq-service'));
  const user=(await f.call('/me',f.mgr)).data.user,token=f.mgr.split('=')[1],context=await browser.newContext({viewport:{width,height:1000},locale:'vi-VN'});
  await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await context.addInitScript(({user,token})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{user,token});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await f.db.update(products).set({brand:'',name:'Bình giữ nhiệt 500 ml'}).where(eq(products.sku,'GIFT'));
  await page.goto(origin+'/#/orders/liq-order');await page.locator('#order-pack').click();await page.locator('#pack-dialog[open]').waitFor();
  assert.doesNotMatch(await page.locator('#pack-lines').innerText(),/Không quản lý tồn/);
  assert.ok(await page.locator('#pack-lines .pack-warn:visible').count()>0);
  assert.equal((await f.confirm()).data.code,'STOCK_SHORT');
  await page.keyboard.press('Escape');await page.locator('#pack-dialog').waitFor({state:'hidden'});
  await f.db.update(products).set({brand:'Thiên Long'}).where(eq(products.sku,'GIFT'));
  await page.reload();await page.locator('#order-pack').click();await page.locator('#pack-dialog[open]').waitFor();
  assert.match(await page.locator('#pack-lines').innerText(),/Không quản lý tồn/);
  assert.equal(await page.locator('#pack-lines .pack-warn:visible').count(),0);
  assert.equal(await page.locator('#pack-lines [data-wh]').inputValue(),'27');
  await page.keyboard.press('Escape');await page.locator('#pack-dialog').waitFor({state:'hidden'});
  await page.goto(origin+'/#/packing/sale-slip');await page.locator('.pick-tick').check();
  await page.getByText('Sale · Không quản lý tồn',{exact:true}).waitFor();
  assert.match(await page.locator('#packing-body').innerText(),/Sale · Không quản lý tồn/);
  await page.locator('#slip-photo-input').setInputFiles({name:'fake.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aG9kAAAAASUVORK5CYII=','base64')});
  await page.locator('#slip-confirm-wh').selectOption('vig');
  await page.waitForFunction(()=>!document.querySelector('#slip-confirm').disabled);
  await page.locator('#slip-confirm').click();await page.locator('#slip-confirm').waitFor({state:'detached'});
  assert.equal((await f.db.select().from(stockMoves).where(eq(stockMoves.sku,'GIFT'))).length,0);
  await page.getByText('Sale · Không quản lý tồn',{exact:true}).waitFor();
  assert.match(await page.locator('#packing-body').innerText(),/Sale · Không quản lý tồn/);
  assert.equal(await page.locator('[data-packed-adjust]').count(),0);
  assert.deepEqual(errors,[]);console.log('PASS Sale stock exemption '+width+'px request + confirm, no stock move');await context.close();
 }
}finally{await browser.close();await new Promise(r=>server.close(r));await f.client.close();}
