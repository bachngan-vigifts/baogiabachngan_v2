/** Local real-page export check; no production requests. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {setup} from '../../tests/helpers/pos-fixture.ts';
import {salesOrders,deliveries} from '../../src/modules/sales/schema.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright'),f=await setup();
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url)),stamp='2026-11-06T01:00:00Z';
await f.db.insert(salesOrders).values({id:'ghn-export',orderNo:'GHN-EXPORT',quoteType:'HRC',customerName:'Fixture',ownerId:'mgr',createdBy:'mgr',orderDate:'2026-11-06',status:'confirmed',total:108000,createdAt:stamp,updatedAt:stamp});
await f.db.insert(deliveries).values(['001234','GHN-SECOND'].map((code,i)=>({id:'shipment-'+i,deliveryNo:'shipment-'+i,orderId:'ghn-export',trackingCode:code,carrier:'GHN',plannedDate:'2026-11-06',address:'Fixture',createdBy:'mgr',createdAt:stamp,updatedAt:stamp})));
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost');if(u.pathname.startsWith('/api/staff/')){const chunks=[];for await(const c of req)chunks.push(c);const token=req.headers.authorization?.replace(/^Bearer /,'');const r=await f.call(u.pathname.slice(10)+u.search,token?'__Host-bn-session='+token:'',req.method,chunks.length?JSON.parse(Buffer.concat(chunks).toString()):undefined);res.writeHead(r.status,{'content-type':'application/json'}).end(JSON.stringify(r.data));return;}
 const path=u.pathname==='/'?'/index.html':u.pathname;let bytes=await readFile(root+path);if(path.endsWith('.html'))bytes=Buffer.from(bytes.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));res.setHeader('content-type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.ttf')?'font/ttf':'text/html;charset=utf-8');res.end(bytes);
}catch(e){res.writeHead(404).end(e.message);}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']}),user=(await f.call('/me',f.mgr)).data.user,results=[];
try{for(const width of [1447,390]){
 const context=await browser.newContext({viewport:{width,height:1100},locale:'vi-VN'});await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());await context.addInitScript(({user,token})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{user,token:f.mgr.split('=')[1]});
 const page=await context.newPage();await page.goto(origin+'/#/orders');await page.locator('#orders-search').fill('GHN-EXPORT');await page.locator('#orders-list').getByText('GHN-EXPORT',{exact:true}).waitFor();
 const downloaded=page.waitForEvent('download');await page.locator('#orders-export').click();const download=await downloaded;assert.match(download.suggestedFilename(),/^danh-sach-don-hang.*xlsx$/);
 const bytes=await readFile(await download.path());const rows=await page.evaluate(bytes=>{const X=globalThis.XLSX,wb=X.read(new Uint8Array(bytes),{type:'array'});return X.utils.sheet_to_json(wb.Sheets['Đơn hàng'],{header:1,defval:''});},[...bytes]);
 const col=rows[0].indexOf('Mã vận đơn GHN');assert.ok(col>0);assert.equal(rows.length,2);assert.deepEqual(rows[1][col].split('\n').sort(),['001234','GHN-SECOND']);assert.equal(rows[1][rows[0].indexOf('Tổng khách phải trả (gồm VAT và phí)')],108000);
 console.log(JSON.stringify({width,downloaded:true,codes:rows[1][col],totalUnchanged:true}));await context.close();
}}finally{await browser.close();server.close();}
