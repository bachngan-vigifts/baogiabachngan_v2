import assert from 'node:assert/strict';
import {createServer} from 'node:http';import {readFile} from 'node:fs/promises';
import {setupWarehouseOps} from '../../tests/helpers/warehouse-approval-fixture.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
import {PASSWORD} from '../../tests/helpers/staff-fixture.ts';
import {hashPassword} from '../../src/core/auth/password.ts';
import {employees,credentials} from '../../src/modules/staff/schema.ts';
const f=await setupWarehouseOps(), docs=new Map();
await f.db.insert(employees).values({id:'admin-b',name:'Admin B',email:'admin-b@x.vn',role:'employee',positionId:'sale-admin',createdAt:new Date().toISOString()});
await f.db.insert(credentials).values({memberId:'admin-b',passwordHash:await hashPassword(PASSWORD,1000),version:0});
const second=(await f.call('/login','','POST',{email:'admin-b@x.vn',password:PASSWORD})).cookie;
for(const contract of [false,true]){
const q=await f.call('/quotes',f.emp,'POST',{type:'HRC',quoteNo:contract?'UI_HANDOFF_CONTRACT':'UI_HANDOFF_ORDER',date:'2026-11-21',customer:'Khách thử UI',customerTaxCode:'1800000001',vat:8,rows:[{sku:'00123',name:'Ly',unit:'Cái',qty:2,price:1000}]});assert.equal(q.status,201);assert.equal((await f.call('/quotes/'+q.data.id+'/approve',f.mgr,'POST',{revision:1})).status,200);
const doc=await f.call(contract?'/contracts':'/orders',f.emp,'POST',{quoteId:q.data.id,warehouseId:'pos-wh',pushSapo:false,...(contract?{legalEntity:'BN'}:{})});
assert.equal(doc.status,201);
docs.set(contract?'contracts':'orders',doc.data.orderId||doc.data.id);
assert.equal((await f.call('/orders/'+(doc.data.orderId||doc.data.id)+'/sale-admin-assignment',f.emp,'POST',{assigneeId:'ops-admin',revision:0})).status,200);
}
const root=new URL('../../trial-ui/',import.meta.url).pathname,writes=[];
const server=createServer(async(req,res)=>{try{const url=new URL(req.url,'http://localhost');if(url.pathname.startsWith('/api/staff/')){const chunks=[];for await(const c of req)chunks.push(c);const body=chunks.length?JSON.parse(Buffer.concat(chunks).toString()):undefined;const bearer=req.headers.authorization?.replace(/^Bearer /,'')||'';const r=await f.call(url.pathname.slice('/api/staff'.length)+url.search,bearer?'__Host-bn-session='+bearer:'',req.method,body);if(req.method!=='GET')writes.push({path:url.pathname,method:req.method,status:r.status});res.writeHead(r.status,{'content-type':'application/json'}).end(JSON.stringify(r.data));return;}let data=await readFile(root+(url.pathname==='/'?'index.html':url.pathname));if(url.pathname==='/'||url.pathname==='/index.html')data=Buffer.from(data.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));res.setHeader('content-type',url.pathname.endsWith('.js')?'text/javascript':url.pathname.endsWith('.css')?'text/css':'text/html');res.end(data);}catch(e){res.writeHead(404).end(e.message);}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});const errors=[];
async function openSession(cookie,width){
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
  return page;
}
try {
 for (const [cookie,width] of [[f.sa,1280],[f.sa,390],[f.mgr,1280],[f.mgr,390]]) {
  const page=await openSession(cookie,width);
  await page.goto(origin+'/#/contracts');
  await page.locator('#contracts-list').getByText('Sale Admin: Sale Admin kiểm thử').first().waitFor();
  await page.locator('#view-contracts [data-assigned-link]').click();
  const rows=page.locator('.assigned-row');
  await rows.nth(1).waitFor();
  assert.equal(await rows.count(),2);
  assert.equal(await rows.locator(".assigned-next strong").count(),2);
  assert.ok(await rows.evaluateAll(rs=>rs.every(r=>r.scrollWidth<=r.clientWidth+1)));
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
  console.log('PASS',cookie===f.sa?'admin':'manager',width);
  await page.context().close();
 }
 for (const width of [1280,390]) {
  const [a,b,manager] = await Promise.all([f.sa,second,f.mgr].map(cookie=>openSession(cookie,width)));
  for (const [key,id] of docs) {
    const route = origin+'/#/'+key;
    const list = manager.locator('#'+key+'-list');
    const label = name=>list.getByText('Sale Admin: '+name,{exact:true}).first().waitFor();
    const change = async assigneeId=>{
      const path='/orders/'+id+'/sale-admin-assignment';
      const {revision}=(await f.call(path,f.mgr)).data;
      assert.equal((await f.call(path,f.mgr,'POST',{assigneeId,revision})).status,200);
    };
    const mine = async (page,expected)=>{
      await page.goto(origin+'/#/assigned');
      await page.locator('#assigned-count').getByText(expected+' hồ sơ',{exact:true}).waitFor();
      assert.equal(await page.locator('.assigned-row[href$="'+id+'"]').count(),expected===2 || page===b && expected===1 ? 1 : 0);
      await page.goto(origin+'/#/'+key);
    };
    await manager.goto(route);
    await label('Sale Admin kiểm thử');
    await manager.fill('#'+key+'-search','UI_HANDOFF');
    const pattern=new RegExp('/api/staff/'+key+'\\?.*q=UI_HANDOFF');
    await manager.waitForResponse(pattern);
    await label('Sale Admin kiểm thử');
    await mine(a,2); await mine(b,0);
    const captured=Promise.withResolvers(), release=Promise.withResolvers(), done=Promise.withResolvers();
    let calls=0;
    await manager.route(pattern, async r=>{
      if (++calls!==1) return r.continue();
      const response=await r.fetch();
      captured.resolve();
      await release.promise;
      await r.fulfill({response});
      done.resolve();
    });
    await manager.goto(origin+'/#/assigned');
    await manager.goto(route);
    await captured.promise;
    await change('admin-b');
    await mine(a,1); await mine(b,1);
    await manager.goto(origin+'/#/assigned');
    await manager.goto(route);
    await label('Admin B');
    release.resolve();
    await done.promise;
    await manager.waitForTimeout(300);
    assert.equal(calls,2);
    assert.equal(await manager.inputValue('#'+key+'-search'),'UI_HANDOFF');
    assert.ok((await list.textContent()).includes('Sale Admin: Admin B'));
    await change(null);
    await mine(b,0);
    await manager.goto(origin+'/#/assigned');
    await manager.goto(route);
    await label('Chưa giao');
    await manager.unroute(pattern);
    await change('ops-admin');
    console.log('PASS reassignment, stale response, removal',key,width);
  }
  await Promise.all([a,b,manager].map(page=>page.context().close()));
 }
 assert.deepEqual(errors,[]);
} finally { await browser.close();server.close();await f.client.close(); }
