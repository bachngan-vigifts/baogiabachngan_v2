/** Real CRM UI + local router/PGlite. No production writes. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { setup } from '../../tests/helpers/pos-fixture.ts';
import { products, productPrices } from '../../src/modules/catalog/schema.ts';
import { postMoves } from '../../src/modules/inventory/api/ledger.ts';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const f = await setup(), shift = await f.open(), user = (await f.call('/me', f.mgr)).data.user, token = f.mgr.split('=')[1];
await f.db.insert(products).values({ sku: 'B', name: 'Bộ trà mới', unit: 'Bộ', updatedAt: new Date().toISOString() });
await f.db.insert(productPrices).values({ sku: 'B', policyId: 'retail-vat', price: 216000 });
await postMoves(f.db, 'mgr', [{ sku: 'B', warehouseId: 'pos-wh', qty: 5, kind: 'opening', refType: 'opening', refId: 'B-opening' }]);
const root = fileURLToPath(new URL('../../trial-ui/', import.meta.url)), dir = '/workspace/scratch/pos-saved-order'; await mkdir(dir, { recursive: true });
let writes = 0;
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://localhost'), path = u.pathname;
    if (path.startsWith('/api/staff/')) {
      const chunks = []; for await (const chunk of req) chunks.push(chunk);
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
      if(req.method!=='GET')writes++;
      const bearer = req.headers.authorization?.replace(/^Bearer /, '') || '';
      const r = await f.call(path.slice('/api/staff'.length) + u.search, bearer ? '__Host-bn-session=' + bearer : '', req.method, body);
      res.writeHead(r.status, { 'content-type': 'application/json' }).end(JSON.stringify(r.data)); return;
    }
    let data = await readFile(root + (path === '/' ? 'index.html' : path));
    if (path === '/' || path === '/index.html') data = Buffer.from(data.toString().replace('<head>', '<head><meta name="bn-api" content="/api/staff">'));
    res.setHeader('content-type', path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : path.endsWith('.ttf') ? 'font/ttf' : 'text/html'); res.end(data);
  } catch (e) { res.writeHead(500).end(e.message); }
}).listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
const origin = 'http://127.0.0.1:' + server.address().port, browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] }), results = [];
try {
 const cases=[];
 for(const [mode,extra] of [['scan',{}],['grid',{saleFlow:'deposit'}],['delivery',{fulfillmentMode:'cod',delivery:{address:'Kho khách',receiverName:'Khách',receiverPhone:'0900000000'}}]]){const sale=await f.call('/pos/checkout',f.emp,'POST',f.cart(shift.id,extra));assert.equal(sale.status,201,JSON.stringify(sale.data));cases.push({mode,sale});}
 for(const width of [1280,390]){
  const context=await browser.newContext({viewport:{width,height:1000}});
  await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await context.addInitScript(({token,user})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{token,user});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  for(const {mode,sale} of cases){
   await page.goto(origin+'/#/orders');await page.reload();const link=page.locator('#orders-list a').filter({hasText:sale.data.orderNo}).first();await link.waitFor({timeout:10000}).catch(async e=>{await page.screenshot({path:dir+'/failure.png'});console.log(await page.locator('body').innerText());throw e;});
   assert.equal(await link.getAttribute('href'),'#/pos?orderId='+sale.data.id);const before=writes;await link.click();
   await page.locator('.pos-saved-order.pos-mode-'+mode).waitFor();await page.getByRole('button',{name:'In lại bill',exact:true}).waitFor();
   assert.equal(writes,before,'opening existing order must not write');
   await page.screenshot({path:dir+'/'+mode+'-'+width+'.png',fullPage:true});
   const snapshot=await f.call('/orders/'+sale.data.id,f.mgr);assert.equal(snapshot.data.order.id,sale.data.id);
   results.push({width,mode,opened:true,noWrite:true});
  }
  assert.deepEqual(errors,[]);await context.close();
 }
 console.log(results);
}finally{await writeFile(dir+'/results.json',JSON.stringify(results,null,2));await browser.close();server.close();await f.client.close();}
