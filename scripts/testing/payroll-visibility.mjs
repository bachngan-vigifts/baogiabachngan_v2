/** Local browser regression against actual CRM/router + PostgreSQL WASM, never production. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {setupSalesPayroll} from '../../tests/helpers/sales-payroll-fixture.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const f=await setupSalesPayroll(),root=fileURLToPath(new URL('../../trial-ui/',import.meta.url));
await f.call('/hr/members/emp/salary',f.mgr,'PUT',{effectiveMonth:'2026-09',baseSalary:5200000,capacityCoef:6});
await f.salary({baseSalary:5200000,capacityCoef:7,kpiEnabled:false,contractBonusEnabled:false});
const server=createServer(async(req,res)=>{try{
 const u=new URL(req.url,'http://localhost');
 if(u.pathname.startsWith('/api/staff/')){
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const body=chunks.length?JSON.parse(Buffer.concat(chunks).toString()):undefined,token=req.headers.authorization?.replace(/^Bearer /,'');
  const r=await f.call(u.pathname.slice('/api/staff'.length)+u.search,token?'__Host-bn-session='+token:'',req.method,body);
  res.writeHead(r.status,{'content-type':'application/json'}).end(JSON.stringify(r.data));return;
 }
 const path=u.pathname==='/'?'/index.html':u.pathname;let bytes=await readFile(root+path);
 if(path.endsWith('.html'))bytes=Buffer.from(bytes.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));
 res.setHeader('content-type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.ttf')?'font/ttf':'text/html;charset=utf-8');res.end(bytes);
}catch(e){res.writeHead(500).end(e.message);}}).listen(0,'127.0.0.1');
await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port,out='/workspace/scratch/payroll-visibility';await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']}),results=[];
try{
 assert.equal((await f.confirm()).status,201);
 for(const width of [1440,390]){
  for(const role of ['mgr','emp']){
   const context=await browser.newContext({viewport:{width,height:1000},locale:'vi-VN'});
   await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
   const cookie=f[role],user=(await f.call('/me',cookie)).data.user;
   await context.addInitScript(({user,token})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{user,token:cookie.split('=')[1]});
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   if(role==='mgr'){
    await page.goto(origin+'/#/payroll?month=2026-10');
    const row=page.locator('[data-quick-row="emp"]');await row.waitFor();
    assert.match(await row.getAttribute('class'),/pr-payroll-locked/);
    assert.equal(await row.locator('input:enabled').count(),0);
    assert.equal(await row.locator('td').first().evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(231, 243, 238)');
    await page.screenshot({path:out+'/locked-'+width+'.png'});
   }else{
    await page.goto(origin+'/#/members/emp?month=2026-10&tab=payroll');
    await page.getByRole('button',{name:'In phiếu lương',exact:true}).waitFor();
    await page.screenshot({path:out+'/published-'+width+'.png'});
    await page.goto(origin+'/#/members/emp?month=2026-09&tab=payroll');
    await page.getByText('Phiếu lương tháng này chưa được chốt.',{exact:false}).first().waitFor();
    assert.equal(await page.getByRole('button',{name:'In phiếu lương',exact:true}).count(),0);
    await page.screenshot({path:out+'/hidden-'+width+'.png'});
   }
   assert.deepEqual(errors,[]);results.push({width,role,passed:true});await context.close();
  }
 }
 await writeFile(out+'/results.json',JSON.stringify(results,null,2));console.log(results);
}finally{await browser.close();server.close();await f.client.close();}
