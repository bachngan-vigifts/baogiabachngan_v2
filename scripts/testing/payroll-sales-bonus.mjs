/** Real member payroll UI against local fixture only. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {setup} from '../../tests/helpers/pos-fixture.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright'),f=await setup();
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url)),M='2026-09';
const r=await f.call('/hr/members/emp/salary',f.mgr,'PUT',{effectiveMonth:M,payrollGroup:'bn',positionLabel:'NVBH',teamBonus:true});assert.equal(r.status,200,JSON.stringify(r.data));
await f.call('/hr/members/emp/inputs/'+M,f.mgr,'PUT',{workDays:22});
const get=async()=>(await f.call('/members/emp/overview?month='+M,f.mgr)).data.payroll;
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost');if(u.pathname.startsWith('/api/staff/')){const chunks=[];for await(const c of req)chunks.push(c);const token=req.headers.authorization?.replace(/^Bearer /,'');const r=await f.call(u.pathname.slice(10)+u.search,token?'__Host-bn-session='+token:'',req.method,chunks.length?JSON.parse(Buffer.concat(chunks).toString()):undefined);res.writeHead(r.status,{'content-type':'application/json'}).end(JSON.stringify(r.data));return;}
 const path=u.pathname==='/'?'/index.html':u.pathname;let bytes=await readFile(root+path);if(path.endsWith('.html'))bytes=Buffer.from(bytes.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));res.setHeader('content-type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.ttf')?'font/ttf':'text/html;charset=utf-8');res.end(bytes);
}catch(e){res.writeHead(404).end(e.message);}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']}),user=(await f.call('/me',f.mgr)).data.user,results=[];
try{for(const width of [1447,390]){
 const context=await browser.newContext({viewport:{width,height:1100},locale:'vi-VN'});await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());await context.addInitScript(({user,token})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{user,token:f.mgr.split('=')[1]});
 const page=await context.newPage();await page.goto(origin+'/#/members/emp?month='+M+'&tab=payroll');
 const before=await get(),prior=before.payslip.income.find(l=>l.key==='salesBonus').amount;
 await page.locator('[data-act=sales-bonus]').click();const editor=page.locator('[data-sales-bonus-editor]');
 await editor.locator('[name=salesBonus]').fill('1.500,50');await editor.locator('[data-save]').click();await editor.getByRole('alert').filter({hasText:'số đồng nguyên'}).waitFor();assert.equal((await get()).input.salesBonusOverride??null,null);
 await editor.locator('[name=salesBonus]').fill('1500000');await editor.locator('[name=salesBonusReason]').fill('Đối soát tại fixture');await editor.screenshot({path:'/tmp/payroll-bonus-'+width+'.png'});await editor.locator('[data-save]').click();await editor.waitFor({state:'detached'});
 const changed=await get();assert.equal(changed.input.salesBonusOverride,1500000);assert.equal(changed.payslip.net,before.payslip.net-prior+1500000);
 await page.reload();await page.locator('[data-act=sales-bonus]').click();assert.equal(await editor.locator('[name=salesBonus]').inputValue(),'1500000');
 await editor.locator('[name=salesBonus]').fill('0');await editor.locator('[data-save]').click();await editor.waitFor({state:'detached'});assert.equal((await get()).input.salesBonusOverride,0);
 await page.locator('[data-act=sales-bonus]').click();await editor.locator('[name=salesBonusReason]').fill('Khôi phục tự tính sau thử');await editor.locator('[data-auto]').click();await editor.waitFor({state:'detached'});assert.equal((await get()).input.salesBonusOverride,null);
 console.log(JSON.stringify({width,inline:true,saved:true,reopened:true,zero:true,restore:true,invalidDecimalBlocked:true}));await context.close();
}}finally{await browser.close();server.close();}
