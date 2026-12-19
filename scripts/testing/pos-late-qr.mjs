/** Local-only Late QR review with a different basket. All APIs are fixtures. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url));
const html=`<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/pos.css"><section id="pos"></section><script type="module">
import {initPos} from '/pos.js';window.calls=[];window.notices=[];
const sample={lines:[{name:'Bộ trà thử nghiệm',sku:'SP1',qty:1,listUnitPrice:773280,listAmount:773280,total:773280}],subtotal:716000,tax:57280,total:773280};
const api=async(path,method='GET',body)=>{calls.push({path,method,body});
 if(path.startsWith('/pos/sepay-deposit-candidates?'))return {candidates:[],qrHints:[{orderNo:'POS_LOCK_008_01012026',reason:window.reason||'review'}]};
 if(path.startsWith('/pos/qr-recovery?'))return {orderNo:'POS_LOCK_008_01012026',id:'fixture',qrId:'qr8',providerId:'fake',transactionAt:'2026-01-01T01:00:00Z',rows:[{sku:'TEST',qty:1}],amount:773280,account:'0000',register:'Quầy thử'};
 if(path.startsWith('/pos/options'))return {canSelectSepayDeposit:true,registers:[{id:'r',name:'Quầy thử nghiệm',pricePolicyId:'retail'}],current:{id:'s',registerId:'r',memberId:'emp'},policies:[],shifts:[],templates:[]};
 if(path.startsWith('/pos/catalog'))return {products:[{sku:'SP1',name:'Bộ trà thử nghiệm',price:773280,available:10}],nextOffset:null};
 if(path.startsWith('/pos/customers'))return {canListRetail:true,customers:[{id:'test-customer',name:'Khách thử nghiệm',phone:'0900000000'}]};
 if(path.startsWith('/pos/orders'))return {orders:[],counts:{all:0}};
 if(path==='/pos/preview')return sample;
 throw Error('Unexpected API '+path);
};
window.ui=initPos({root:document.querySelector('#pos'),api,user:()=>({id:'emp',role:'manager'}),toast:m=>notices.push(m),confirmBox:async()=>false,go(){}});await ui.load();window.ready=true;
</script>`;
const server=createServer(async(req,res)=>{try{const path=new URL(req.url,'http://local').pathname;if(path.includes('..'))throw Error('path');res.setHeader('content-type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html');res.end(path==='/'?html:await readFile(root+path.slice(1)));}catch{res.writeHead(404).end();}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const base='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
try{for(const width of [390,1280]){
 const context=await browser.newContext({viewport:{width,height:932}});
 await context.route("**/*",r=>r.request().url().startsWith(base+"/")?r.continue():r.abort());
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(base);await page.waitForFunction(()=>window.ready);
 page.setDefaultTimeout(3000);
 const search=page.locator('input[placeholder*=barcode]:visible,input[placeholder*=vạch]:visible').first();await search.fill('SP1');await page.locator('.pos-product:visible').first().click();await page.locator('.pos-customer-trigger').click();await page.getByRole('combobox',{name:'Tìm khách hàng',exact:true}).fill('Khách');await page.locator('.pos-customer-option').first().click();
 await page.waitForFunction(()=>calls.some(c=>c.path==="/pos/preview"),null,{timeout:3000});
 if(width===390)await page.getByRole('button',{name:'Thanh toán',exact:true}).click();
 await page.locator('[data-method="transfer"]:visible').first().click();
 await page.locator('.pos-counter-sepay:visible').click();
 await page.getByText('Xem giỏ gốc',{exact:true}).click();
 await page.getByText(/Chỉ xem. Giỏ hiện tại/).waitFor();
 assert.equal(await page.getByText('Tạo đơn và ghi thu một lần',{exact:true}).count(),0);
 await page.keyboard.press('Escape');
 await page.evaluate(()=>window.reason='other-shift');
 await page.locator('.pos-counter-sepay:visible').click();
 await page.getByText(/QR thuộc ca khác/).waitFor();
 assert.equal(await page.getByText('Xem giỏ gốc',{exact:true}).count(),0);
 assert.equal(await page.evaluate(()=>calls.some(c=>c.path==='/pos/checkout')),false);
 assert.equal(await page.evaluate(()=>calls.some(c=>c.path.includes('qrReview=1'))),true);
 assert.deepEqual(errors,[]);console.log('OK',width);await context.close();
 }}finally{await browser.close();server.close();}
