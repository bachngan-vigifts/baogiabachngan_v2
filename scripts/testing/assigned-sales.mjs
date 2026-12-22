import assert from 'node:assert/strict';
import {createServer} from 'node:http';import {readFile} from 'node:fs/promises';
import {setupWarehouseOps} from '../../tests/helpers/warehouse-approval-fixture.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const f=await setupWarehouseOps();
for(const contract of [false,true]){
const q=await f.call('/quotes',f.emp,'POST',{type:'HRC',quoteNo:contract?'UI_HANDOFF_CONTRACT':'UI_HANDOFF_ORDER',date:'2026-11-21',customer:'Khách thử UI',customerTaxCode:'1800000001',vat:8,rows:[{sku:'00123',name:'Ly',unit:'Cái',qty:2,price:1000}]});assert.equal(q.status,201);assert.equal((await f.call('/quotes/'+q.data.id+'/approve',f.mgr,'POST',{revision:1})).status,200);
const doc=await f.call(contract?'/contracts':'/orders',f.emp,'POST',{quoteId:q.data.id,warehouseId:'pos-wh',pushSapo:false,...(contract?{legalEntity:'BN'}:{})});
assert.equal(doc.status,201);
assert.equal((await f.call('/orders/'+(doc.data.orderId||doc.data.id)+'/sale-admin-assignment',f.emp,'POST',{assigneeId:'ops-admin',revision:0})).status,200);
}
const root=new URL('../../trial-ui/',import.meta.url).pathname,writes=[];
const server=createServer(async(req,res)=>{try{const url=new URL(req.url,'http://localhost');if(url.pathname.startsWith('/api/staff/')){const chunks=[];for await(const c of req)chunks.push(c);const body=chunks.length?JSON.parse(Buffer.concat(chunks).toString()):undefined;const bearer=req.headers.authorization?.replace(/^Bearer /,'')||'';const r=await f.call(url.pathname.slice('/api/staff'.length)+url.search,bearer?'__Host-bn-session='+bearer:'',req.method,body);if(req.method!=='GET')writes.push({path:url.pathname,method:req.method,status:r.status});res.writeHead(r.status,{'content-type':'application/json'}).end(JSON.stringify(r.data));return;}let data=await readFile(root+(url.pathname==='/'?'index.html':url.pathname));if(url.pathname==='/'||url.pathname==='/index.html')data=Buffer.from(data.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));res.setHeader('content-type',url.pathname.endsWith('.js')?'text/javascript':url.pathname.endsWith('.css')?'text/css':'text/html');res.end(data);}catch(e){res.writeHead(404).end(e.message);}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});const errors=[];
try {
 for (const [cookie,width] of [[f.sa,1280],[f.sa,390],[f.mgr,1280],[f.mgr,390]]) {
  const user=(await f.call('/me',cookie)).data.user,token=cookie.split('=')[1];
  const ctx=await browser.newContext({viewport:{width,height:900}});
  await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await ctx.addInitScript(({token,user})=>{
    localStorage.setItem('bn-api-region-manual-off','1');
    localStorage.setItem('bn-v2-session',token);
    localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));
  },{token,user});
  const page=await ctx.newPage();
  page.setDefaultTimeout(5500);
  page.on('pageerror',e=>{errors.push(e.message); console.error(e.message);});
  await page.goto(origin+'/#/contracts');
  await page.locator('#contracts-list').getByText('Sale Admin: Sale Admin kiểm thử').first().waitFor();
  await page.locator('#view-contracts [data-assigned-link]').click();
  const rows=page.locator('.assigned-row');
  await rows.nth(1).waitFor();
  assert.equal(await rows.count(),2);
  assert.equal(await page.locator('[data-nav=assigned]').evaluate(a=>a.hidden),false);
  assert.ok(await rows.first().evaluate(r=>r.getBoundingClientRect().right<=window.innerWidth+1));
  assert.equal(await page.locator('#assigned-admin').isVisible(),cookie===f.mgr);
  if(cookie===f.mgr){
    await page.selectOption('#assigned-admin','unassigned');
    await page.locator('#assigned-empty').waitFor();
    await page.selectOption('#assigned-admin','ops-admin');
    await rows.nth(1).waitFor();
  }
  await page.selectOption('#assigned-filters [name=kind]','contract');
  await rows.nth(1).waitFor({state:'detached'});
  await rows.first().waitFor();
  assert.match(await rows.first().getAttribute('href'),/^#\/contracts\//);
  await page.locator('#assigned-filters button[type=reset]').click();
  await rows.nth(1).waitFor();
  await page.fill('#assigned-filters input','UI_HANDOFF_ORDER');
  await page.waitForFunction(()=>document.querySelectorAll('.assigned-row').length===1);
  assert.match(await rows.first().getAttribute('href'),/^#\/orders\//);
  await rows.first().click();
  await page.waitForURL(/#\/orders\//);
  await page.goto(origin+'/#/orders');
  await page.locator('#orders-list').getByText('Sale Admin: Sale Admin kiểm thử').first().waitFor();
  console.log('PASS',user.role,width);
  await ctx.close();
 }
 assert.deepEqual(errors,[]);
} finally { await browser.close();server.close();await f.client.close(); }
