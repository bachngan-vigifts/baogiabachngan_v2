/** Full POS delivery fixture: optional phone lookup cannot delay deposit QR or payment polling. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url)),out='/tmp/pos-deposit-qr-popup';await mkdir(out,{recursive:true});
const html=`<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/pos.css"><section id="pos"></section><script type="module">
import {initMoneyInputs} from '/money-input.js';initMoneyInputs();import {installBusyButtons,withBusy} from '/busy-buttons.js';installBusyButtons();import {initPos} from '/pos.js';window.calls=[];window.notices=[];window.printCount=0;
const sample={lines:[{name:'Bộ trà thử nghiệm',sku:'SP1',qty:1,listUnitPrice:773280,listAmount:773280,total:773280}],subtotal:716000,tax:57280,total:773280};
window.paid=false;window.shareWait=new Promise(r=>window.releaseShare=r);const mockApi=async(path,method='GET',body)=>{calls.push({path,method,body});
 if(path.startsWith('/pos/options'))return {registers:[{id:'r',name:'Quầy thử nghiệm',pricePolicyId:'retail'}],current:{id:'s',registerId:'r',memberId:'emp'},policies:[],shifts:[],templates:[]};
 if(path.startsWith('/pos/catalog'))return {products:[{sku:'SP1',name:'Bộ trà thử nghiệm',price:773280,available:10}],nextOffset:null};
 if(path.startsWith('/pos/customers'))return {canListRetail:true,customers:[{id:'test-customer',name:'Khách thử nghiệm',phone:'0900000000'}]};
 if(path.startsWith('/pos/orders'))return {orders:[],counts:{all:0}};
 if(path==='/pos/preview')return sample;
 if(path==='/pos/qr')return {id:'qr1',amount:body.depositAmount,content:'Thanh toán đơn POS_TEST',url:'https://qr.example.test/payment.svg',expiresAt:new Date(Date.now()+600000).toISOString()};
 if(path==='/pos/qr/qr1/status')return {paid:window.paid,consumed:false,requiresReconciliation:!!window.review};
 if(path.endsWith('/share-options'))return await window.shareWait;
 if(path.includes('/ghn/'))return {provinces:[],districts:[],wards:[]};
 throw Error('Unexpected API '+path);
};
const api=(path,method='GET',body)=>withBusy(method,mockApi(path,method,body),path);window.ui=initPos({root:document.querySelector('#pos'),api,user:()=>({id:'emp',role:'manager'}),toast:m=>notices.push(m),confirmBox:async()=>false,go(){}});await ui.load();window.ready=true;
new MutationObserver(records=>{for(const record of records)for(const frame of record.addedNodes){if(frame.tagName==='IFRAME'){frame.contentWindow.print=()=>{window.printCount++;frame.dataset.printed='true';};}}}).observe(document.body,{childList:true});
</script>`;
const server=createServer(async(req,res)=>{try{const path=new URL(req.url,'http://local').pathname;if(path.includes('..'))throw Error('path');res.setHeader('content-type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html');res.end(path==='/'?html:await readFile(root+path.slice(1)));}catch{res.writeHead(404).end();}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const base='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']}),results=[];
try{for(const width of [1280,390,1366]){
 const context=await browser.newContext({viewport:{width,height:900},isMobile:width===390,hasTouch:width===390});
 await context.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
 await context.route('https://qr.example.test/**',r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="black"/></svg>'}));
 const page=await context.newPage(),errors=[];page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/#/pos');await page.waitForFunction(()=>window.ready);
 if(width>850)await page.getByRole('button',{name:'Bán thường',exact:true}).click();
 else await page.getByRole('searchbox',{name:'Tìm hoặc quét sản phẩm'}).fill('SP1');
 await page.locator('.pos-product:visible').first().click();
 await page.locator('.pos-customer-trigger').click();await page.getByRole('combobox',{name:'Tìm khách hàng',exact:true}).fill('Khách');await page.locator('.pos-customer-option').first().click();
 await page.waitForFunction(()=>window.calls.some(c=>c.path==='/pos/preview'));
 if(width>850)await page.getByRole('button',{name:'Bán giao hàng',exact:true}).click();
 else {
   await page.locator('.pos-open-payment').click();
   await page.locator('.pos-payment-method[data-method=cod]').click();
   await page.getByRole('button',{name:/tiếp tục tạo đơn cod/i}).click();
 }
 await page.getByRole('button',{name:'30%',exact:true}).click();
 await page.getByRole('button',{name:'Tạo / gửi mã thanh toán',exact:true}).click();
 const qr=page.getByRole('dialog',{name:'QR thanh toán tiền cọc',exact:true});await qr.waitFor();
 await qr.locator('img').evaluate(img=>img.decode());assert.match(await qr.innerText(),/231.984/);
 assert.equal(await qr.getByRole('button',{name:'Gửi QR sang điện thoại NVBH'}).isDisabled(),true);
 assert.equal(await page.evaluate(()=>calls.filter(c=>c.path==='/pos/qr').length),1);
 await page.screenshot({path:out+'/'+width+'-pending-destinations.png'});
 assert.match(await page.locator('.pos-deposit-controls').first().innerText(),/Đang chờ/);
 if(width!==1366){
   await page.evaluate(()=>window.review=true);
   await qr.waitFor({state:'hidden'});
   await page.getByText(/Cần đối soát tiền cọc/).first().waitFor();
   assert.equal(await page.evaluate(()=>calls.some(c=>c.path==='/pos/checkout')),false);
   assert.deepEqual(errors,[]);results.push({width,review:true});await context.close();continue;
 }
 // Payment polling must continue even when the optional destinations request has not returned.
 await page.evaluate(()=>window.paid=true);await qr.waitFor({state:'hidden'});
 assert.equal(await page.getByRole('button',{name:'Đã nhận tiền cọc',exact:true}).isDisabled(),true);
 await page.evaluate(()=>window.releaseShare({options:[{id:'fixture-store',name:'Store'}],chooseStore:false}));
 await page.waitForTimeout(100);assert.equal(await page.locator('dialog[open]').count(),0);
 assert.equal(await page.evaluate(()=>calls.some(c=>c.path==='/pos/checkout'||c.path.endsWith('/share'))),false);
 assert.deepEqual(errors,[]);await context.close();results.push({width,opensWhileDestinationsPending:true,paymentPollingContinues:true,noLateReopen:true});
}console.log(JSON.stringify(results));}finally{await browser.close();server.close();}
