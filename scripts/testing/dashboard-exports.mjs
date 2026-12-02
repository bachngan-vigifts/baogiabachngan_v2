/** Full dashboard + authenticated API/PGlite; synthetic documents, external network blocked. */
import assert from 'node:assert/strict';import {createServer} from 'node:http';import {readFile,mkdir} from 'node:fs/promises';import {fileURLToPath} from 'node:url';
import {setupLiquidation} from '../../tests/helpers/liquidation-fixture.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright'),f=await setupLiquidation(),month=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'}).slice(0,7);
await f.client.query("update sales_orders set order_date=$1 where id='liq-order'",[month+'-01']);
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url)),out='/tmp/dashboard-exports';await mkdir(out,{recursive:true});
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost');if(u.pathname.startsWith('/api/staff/')){
 const chunks=[];for await(const c of req)chunks.push(c);const token=req.headers.authorization?.replace(/^Bearer /,'');const r=await f.call(u.pathname.slice(10)+u.search,token?'__Host-bn-session='+token:'',req.method,chunks.length?JSON.parse(Buffer.concat(chunks).toString()):undefined);
 res.writeHead(r.status,{'content-type':'application/json','server-timing':'region;desc="ap-northeast-2"'}).end(JSON.stringify(r.data));return;}
 const p=u.pathname==='/'?'/index.html':u.pathname;let b=await readFile(root+p);if(p.endsWith('.html'))b=Buffer.from(b.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));
 res.setHeader('content-type',p.endsWith('.js')?'text/javascript':p.endsWith('.css')?'text/css':p.endsWith('.ttf')?'font/ttf':'text/html;charset=utf-8');res.end(b);
}catch(e){res.writeHead(404).end(e.message);}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']}),user=(await f.call('/me',f.mgr)).data.user;
try{for(const width of [1440,390]){
 const context=await browser.newContext({viewport:{width,height:1100},locale:'vi-VN',acceptDownloads:true});await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await context.addInitScript(({user,token})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{user,token:f.mgr.split('=')[1]});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/#/dashboard');
 try{await page.getByRole('button',{name:'Xuất báo cáo Toàn bộ',exact:true}).waitFor();}catch(e){await page.screenshot({path:out+'/failed-'+width+'.png'});console.log(await page.locator('body').innerText(),errors);throw e;}
 for(const label of width===1440?['Nhân viên','Chi nhánh / quầy POS','Thời gian','Sản phẩm','Toàn bộ']:['Toàn bộ']){
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'Xuất báo cáo '+label,exact:true}).click();const file=await download;await file.saveAs(out+'/'+width+'-'+file.suggestedFilename());assert.equal(await file.failure(),null);
  const bytes=await readFile(await file.path());const book=await page.evaluate(bytes=>{const w=XLSX.read(new Uint8Array(bytes),{type:'array'});return {names:w.SheetNames,rows:XLSX.utils.sheet_to_json(w.Sheets['Chi tiết chứng từ'],{header:1})};},[...bytes]);
  assert.equal(book.rows.length,2);assert.equal(book.rows[1][2],'HDKT-DEMO');assert.equal(book.rows[1][13],100);assert.equal(book.names.length,label==='Toàn bộ'?7:4);
 }
 await page.locator('.dash-export').screenshot({path:out+'/exports-'+width+'.png'});assert.deepEqual(errors,[]);console.log('PASS '+width+'px: real dashboard buttons downloaded valid XLSX with numeric totals and contract label');await context.close();
}
}finally{await browser.close();server.close();await f.client.close();}
