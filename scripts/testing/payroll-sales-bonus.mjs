/** Real member payroll UI against local fixture only. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {setupPayroll,configureStores} from '../../tests/helpers/payroll-fixture.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright'),f=await setupPayroll();
await configureStores(f,'2026-11');
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url));
const r=await f.call('/hr/members/emp/salary',f.mgr,'PUT',{effectiveMonth:'2026-11',payrollGroup:'lock',positionLabel:'NVBH',teamBonus:true});assert.equal(r.status,200,JSON.stringify(r.data));

const get=async M=>(await f.call('/members/emp/overview?month='+M,f.mgr)).data.payroll;
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost');if(u.pathname.startsWith('/api/staff/')){const chunks=[];for await(const c of req)chunks.push(c);const token=req.headers.authorization?.replace(/^Bearer /,'');const r=await f.call(u.pathname.slice(10)+u.search,token?'__Host-bn-session='+token:'',req.method,chunks.length?JSON.parse(Buffer.concat(chunks).toString()):undefined);res.writeHead(r.status,{'content-type':'application/json'}).end(JSON.stringify(r.data));return;}
 const path=u.pathname==='/'?'/index.html':u.pathname;let bytes=await readFile(root+path);if(path.endsWith('.html'))bytes=Buffer.from(bytes.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));res.setHeader('content-type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.ttf')?'font/ttf':'text/html;charset=utf-8');res.end(bytes);
}catch(e){res.writeHead(404).end(e.message);}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']}),user=(await f.call('/me',f.mgr)).data.user,results=[];
try{for(const width of [1447,390])for(const M of ['2026-11','2027-01']){
 const context=await browser.newContext({viewport:{width,height:1100},locale:'vi-VN'});await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());await context.addInitScript(({user,token})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{user,token:f.mgr.split('=')[1]});
 const page=await context.newPage();await page.goto(origin+'/#/members/emp?month='+M+'&tab=payroll');
 const before=await get(M),amount=before.groupMonth.lockRevenue+300000000;
 await page.getByRole('button',{name:/Thưởng DS.*Đối soát doanh số cửa hàng/}).click();
 const editor=page.locator('[data-store-revenue-editor]');
 assert.equal(await page.locator('[data-sales-bonus-editor]').count(),0);
 assert.equal(await editor.locator('[data-store]').textContent(),'Lock');
 await editor.locator('[name=storeRevenue]').fill(String(amount));
 await editor.locator('[name=reconcileReason]').fill('Đối soát tại fixture');
 const saved=page.waitForResponse(r=>r.request().method()==='PUT'&&r.url().endsWith('/months/'+M+'/store-revenue/lock'));
 await editor.locator('[data-save]').click();assert.equal((await saved).status(),200);
 await editor.waitFor({state:'detached'});const changed=await get(M);
 assert.equal(changed.groupMonth.lockRevenue,amount);
 assert.equal(changed.input.salesBonusOverride,before.input.salesBonusOverride);
 console.log(JSON.stringify({width,month:M,store:'Lock',amount}));
 await context.close();
}}finally{await browser.close();server.close();await f.client.close();}
