/** Full dashboard + authenticated API/PGlite; synthetic documents, external network blocked. */
import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFile,mkdir} from 'node:fs/promises';import {fileURLToPath} from 'node:url';
import {setupLiquidation} from '../../tests/helpers/liquidation-fixture.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright'),f=await setupLiquidation(),month=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'}).slice(0,7);
await f.client.query("update sales_orders set order_date=$1 where id='liq-order'",[month+'-01']);
await f.client.query("insert into synctime_receipts(id,payload,received_at) values($1,$2,$3)",['test',JSON.stringify({source:'synctime',company_id:60,logs:[{id:1,emp_code:'3',check_time:'2026-12-01 08:00:00',check_time_iso:'2026-12-01T08:00:00+07:00',punch_state:255,sn:'TEST',source:'device'}]}),'2026-12-02T00:00:00Z']);
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url)),out='/tmp/synctime-attendance';await mkdir(out,{recursive:true});
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost');if(u.pathname.startsWith('/api/staff/')){
 const chunks=[];for await(const c of req)chunks.push(c);const token=req.headers.authorization?.replace(/^Bearer /,'');const r=await f.call(u.pathname.slice(10)+u.search,token?'__Host-bn-session='+token:'',req.method,chunks.length?JSON.parse(Buffer.concat(chunks).toString()):undefined);
 res.writeHead(r.status,{'content-type':'application/json','server-timing':'region;desc="ap-northeast-2"'}).end(JSON.stringify(r.data));return;}
 const p=u.pathname==='/'?'/index.html':u.pathname;let b=await readFile(root+p);if(p.endsWith('.html'))b=Buffer.from(b.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));
 res.setHeader('content-type',p.endsWith('.js')?'text/javascript':p.endsWith('.css')?'text/css':p.endsWith('.ttf')?'font/ttf':'text/html;charset=utf-8');res.end(b);
}catch(e){res.writeHead(404).end(e.message);}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']}),user=(await f.call('/me',f.mgr)).data.user;
try{for(const width of [1440,390]){
 const context=await browser.newContext({viewport:{width,height:1100},locale:'vi-VN'});await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await context.addInitScript(({user,token})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{user,token:f.mgr.split('=')[1]});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/#/payroll?month=2026-12');

 try{await page.getByRole('button',{name:'Chấm công từ máy',exact:true}).click({timeout:5000});}catch(e){console.log(await page.locator('body').innerText());throw e;}
 await page.getByRole('button',{name:'Đọc gói đã nhận',exact:true}).click();
 if(width===1440){
 await page.getByLabel('Nhân viên cho mã 3',{exact:true}).selectOption('emp');await page.getByRole('button',{name:'Ghép nhân viên',exact:true}).click();
 const pick=page.locator('select[aria-label^="Ngày công "]');await pick.selectOption('half');await page.getByLabel('Căn cứ duyệt',{exact:true}).fill('Xác minh ca thử nghiệm');await page.getByRole('button',{name:'Duyệt ngày công',exact:true}).click();
 }
 await page.getByText('Đã có công: half — không ghi đè.',{exact:true}).waitFor();
 assert.equal((await f.client.query("select status from hr_attendance where member_id='emp' and work_date='2026-12-01'")).rows[0].status,'half');
 await page.screenshot({path:out+'/review-'+width+'.png'});assert.deepEqual(errors,[]);console.log('PASS '+width+'px: payroll → SyncTime → import/map/review, approved half day, no overwrite');await context.close();
}
}finally{await browser.close();server.close();await f.client.close();}
