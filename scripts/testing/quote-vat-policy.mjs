/** Local real CRM router/PGlite; never edits a production quote. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {setup} from '../../tests/helpers/pos-fixture.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const f=await setup({productBrand: 'Minh Long'}),user=(await f.call('/me',f.mgr)).data.user,token=f.mgr.split('=')[1];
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
 const context=await browser.newContext({viewport:{width,height:900}});
 await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await context.addInitScript(({token,user})=>{localStorage.setItem('bn-api-region-manual-off','1');localStorage.setItem('bn-price-policy','retail-vat');localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{token,user});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'/#/quotes/new');await page.locator('#line-head .col-price').waitFor({state:'attached'});
 assert.match(await page.locator('#line-head .col-price').textContent(),/Đơn giá \(-VAT\)/);
 assert.match(await page.locator('#line-head .col-after').textContent(),/\(-VAT\)/);
 assert.match(await page.locator('#line-head .col-total').textContent(),/\(-VAT\)/);
 for(const template of ['B2B','VIGIFTS','SALE','HRC']){
  await page.locator('#type-seg [data-value="'+template+'"]').click();
  assert.match(await page.locator('#line-head .col-price').textContent(),/\(-VAT\)/);
  assert.match(await page.locator('#line-head .col-total').textContent(),/\(-VAT\)/);
  if(template!=='SALE')assert.match(await page.locator('#line-head .col-after').textContent(),/\(-VAT\)/);
 }
 await page.locator('[data-add-first]').click();await page.locator('#picker-dialog').waitFor();
 await page.locator('#picker-policy option[value="retail"]').waitFor({state:'attached'});
 assert.equal(await page.locator('#picker-policy option[value="retail-vat"]').count(),0);
 assert.equal(await page.locator('#picker-policy').inputValue(),'retail','remembered VAT policy falls back to allowed policy');
 await page.locator('#picker-list [data-sku="00123"] [data-add]').click();
 await page.locator('#picker-dialog [data-close]').first().click();
 assert.equal(await page.locator('#line-list [data-k=price]').first().inputValue(),'100.000');
 assert.equal(await page.locator('#line-list .line-total').first().getAttribute('data-label'),'Thành tiền (-VAT)');
 await mkdir('/tmp/quote-vat-review',{recursive:true});await page.screenshot({path:'/tmp/quote-vat-review/'+width+'.png'});
 assert.deepEqual(errors,[]);console.log(JSON.stringify({width,vatLabels:true,retailVatExcluded:true,netPrice:100000}));await context.close();
}}finally{await browser.close();server.close();await f.client.close();}
