/** Full POS normal-sale deposit fixture; no production APIs. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url)),out='/tmp/pos-counter-deposit-ui';await mkdir(out,{recursive:true});
const html=`<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/pos.css"><section id="pos"></section><script type="module">
import {initMoneyInputs} from '/money-input.js';initMoneyInputs();import {installBusyButtons,withBusy} from '/busy-buttons.js';installBusyButtons();import {initPos} from '/pos.js';location.hash='#/pos';window.calls=[];window.notices=[];window.printCount=0;
const sample={lines:[{name:'Bộ trà thử nghiệm',sku:'SP1',qty:1,listUnitPrice:773280,listAmount:773280,total:773280}],subtotal:716000,tax:57280,total:773280};
window.paid=false;window.shareWait=new Promise(r=>window.releaseShare=r);const mockApi=async(path,method='GET',body)=>{calls.push({path,method,body});
 if(path==='/pos/confirmed-deposit-qr-preview')return {qr:null};
 if(path.startsWith('/pos/options'))return {canSelectSepayDeposit:true,registers:[{id:'r',name:'Quầy thử nghiệm',pricePolicyId:'retail'}],current:{id:'s',registerId:'r',memberId:'emp'},policies:[],shifts:[],templates:[]};
 if(path.startsWith('/pos/catalog'))return {products:[{sku:'SP1',name:'Bộ trà thử nghiệm',price:773280,available:10}],nextOffset:null};
 if(path.startsWith('/pos/customers'))return {canListRetail:true,customers:[{id:'test-customer',name:'Khách thử nghiệm',phone:'0900000000'}]};
 if(path.startsWith('/pos/orders'))return {orders:[],counts:{all:0}};
 if(path==='/pos/preview')return sample;
 if(path==='/pos/checkout')return {id:'fixture-order',orderNo:'POS_FIXTURE',...sample,saleFlow:'deposit',method:'deposit',receivedAmount:body.initialAmount,remaining:sample.total-body.initialAmount,register:{name:'Quầy thử nghiệm'}};
 if(path.startsWith('/pos/counter-deposit/sepay-candidates?'))return {candidates:[{id:'advance',amount:Number(new URLSearchParams(path.split('?')[1]).get('amount')),accountLast4:'9876',content:'Khach chuyen truoc',transactionAt:'2026-12-18T01:00:00Z'}]};
 if(path==='/pos/qr')return {id:'qr1',amount:body.depositAmount,content:'Thanh toán đơn POS_TEST',url:'https://qr.example.test/payment.svg',expiresAt:new Date(Date.now()+600000).toISOString()};
 if(path==='/pos/qr/qr1/status')return {paid:window.paid,consumed:false};
 if(path.endsWith('/share-options'))return await window.shareWait;
 if(path.includes('/ghn/'))return {provinces:[],districts:[],wards:[]};
 throw Error('Unexpected API '+path);
};
const api=(path,method='GET',body)=>withBusy(method,mockApi(path,method,body),path);window.ui=initPos({root:document.querySelector('#pos'),api,user:()=>({id:'emp',role:'manager'}),toast:m=>notices.push(m),confirmBox:async()=>false,go(){}});await ui.load();window.ready=true;
new MutationObserver(records=>{for(const record of records)for(const frame of record.addedNodes){if(frame.tagName==='IFRAME'){frame.contentWindow.print=()=>{window.printCount++;frame.dataset.printed='true';};}}}).observe(document.body,{childList:true});
</script>`;
const server=createServer(async(req,res)=>{try{const path=new URL(req.url,'http://local').pathname;if(path.includes('..'))throw Error('path');res.setHeader('content-type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html');res.end(path==='/'?html:await readFile(root+path.slice(1)));}catch{res.writeHead(404).end();}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const base='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']}),results=[];
try{for(const width of [1024,1366,1829,2023]){
 const context=await browser.newContext({viewport:{width,height:768}});
 await context.route('https://qr.example.test/**',r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="black"/></svg>'}));
 const page=await context.newPage(),errors=[];page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base);await page.waitForFunction(()=>window.ready);
 await page.getByRole('button',{name:'Bán thường',exact:true}).click();await page.locator('.pos-product').click();
 await page.locator('.pos-customer-trigger').click();await page.getByRole('combobox',{name:'Tìm khách hàng',exact:true}).fill('Khách');await page.locator('.pos-customer-option').first().click();
 await page.waitForFunction(()=>window.calls.some(c=>c.path==='/pos/preview'));
 const summary=page.locator('.pos-ref-delivery-totals');assert.equal(await summary.isVisible(),true);
 for(const text of ['Tạm tính','Giảm giá','VAT','Phí ship','KHÁCH CẦN TRẢ','Đã cọc','Còn lại'])assert.match(await summary.innerText(),new RegExp(text));
 const deposit=page.getByRole('textbox',{name:'Đã cọc tại quầy (VNĐ)',exact:true});
 await deposit.fill('50000');await page.getByRole('button',{name:'THANH TOÁN',exact:true}).click();
 assert.equal(await page.getByRole('dialog',{name:'Kiểm tra tiền cọc tại quầy',exact:true}).count(),0);
 assert.equal(await page.evaluate(()=>calls.some(c=>c.path==='/pos/checkout')),false);
 await page.getByRole('combobox',{name:'Hình thức cọc tại quầy'}).selectOption('cash');
 await summary.getByRole('checkbox').check();await page.getByRole('button',{name:'THANH TOÁN',exact:true}).click();
 const review=page.getByRole('dialog',{name:'Kiểm tra tiền cọc tại quầy',exact:true});await review.waitFor();assert.match(await review.innerText(),/723.280/);
 await page.keyboard.press('Escape');await page.getByRole('combobox',{name:'Hình thức cọc tại quầy'}).selectOption('transfer');

 if(width===1829){
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const choose=async()=>{
   await click('Chọn khoản thu SePay');
   const picker=page.getByRole('dialog',{name:'Chọn giao dịch SePay đã về'});
   await picker.getByRole('radio').check();
   await picker.getByRole('textbox').fill('Đã đối chiếu đúng khách');
   await picker.getByRole('checkbox').check();
   await click('Dùng giao dịch này');
  };
  await click('30%');await choose();
  assert.equal(await page.getByRole('button',{name:'Tạo / gửi mã thanh toán'}).count(),0);
  await page.locator('.pos-product').click();
  await page.getByRole('button',{name:'Bỏ chọn khoản SePay',exact:true}).waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>calls.some(c=>c.path==='/pos/checkout')),false);
  await click('50%');await choose();
  await click('THANH TOÁN');await click('Xác nhận lưu đơn cọc');
  await page.getByRole('dialog',{name:'Đã lưu đơn hàng',exact:true}).waitFor();
  const requests=await page.evaluate(()=>calls.filter(c=>['/pos/checkout','/pos/qr'].includes(c.path)));
  assert.equal(requests.length,1);
  assert.equal(requests[0].body.initialAmount,386640);
  assert.equal(requests[0].body.sepayDeposit.id,'advance');
  assert.equal(requests[0].body.paymentRequestId,undefined);
  assert.deepEqual(errors,[]);await context.close();results.push({width,sepayAdvance:true});continue;
 }
 await page.getByRole('button',{name:'30%',exact:true}).click();
 await page.getByRole('button',{name:'Tạo / gửi mã thanh toán',exact:true}).click();
 const qr=page.getByRole('dialog',{name:'QR thanh toán tiền cọc',exact:true});await qr.waitFor();
 await qr.locator('img').evaluate(img=>img.decode());assert.match(await qr.innerText(),/231.984/);
 assert.equal(await qr.getByRole('button',{name:'Gửi QR sang điện thoại NVBH'}).isDisabled(),true);
 assert.equal(await page.evaluate(()=>calls.filter(c=>c.path==='/pos/qr').length),1);
 await page.screenshot({path:out+'/'+width+'-pending-destinations.png'});
 // Payment polling must continue even when the optional destinations request has not returned.
 await page.evaluate(()=>window.paid=true);await qr.waitFor({state:'hidden'});
 assert.equal(await page.getByRole('button',{name:'Đã nhận tiền cọc',exact:true}).isDisabled(),true);
 await page.keyboard.press('F12');assert.equal(await page.locator('.pos-line').count(),1,'new order must not discard a deposit QR');
 await page.getByRole('button',{name:'Bán giao hàng',exact:true}).click();
 assert.equal(await page.locator('.pos-mode-grid').count(),1,'pending or paid QR prevents switching payment flow');
 await page.getByRole('button',{name:'THANH TOÁN',exact:true}).click();
 await review.waitFor();assert.match(await review.innerText(),/231.984/);assert.match(await review.innerText(),/541.296/);
 await page.keyboard.press('Escape');
 await page.evaluate(()=>window.releaseShare({options:[{id:'fixture-store',name:'Store'}],chooseStore:false}));
 await page.waitForTimeout(100);assert.equal(await page.locator('dialog[open]').count(),0);
 assert.equal(await page.evaluate(()=>calls.some(c=>c.path==='/pos/checkout'||c.path.endsWith('/share'))),false);
 await page.getByRole('button',{name:'THANH TOÁN',exact:true}).click();await review.waitFor();
 await review.getByRole('button',{name:'Xác nhận lưu đơn cọc',exact:true}).click();
 await page.getByRole('dialog',{name:'Đã lưu đơn hàng',exact:true}).waitFor();
 const checkout=await page.evaluate(()=>calls.filter(c=>c.path==='/pos/checkout'));assert.equal(checkout.length,1);
 assert.equal(checkout[0].body.counterDeposit,true);assert.equal(checkout[0].body.initialAmount,231984);assert.equal(checkout[0].body.paymentRequestId,'qr1');assert.equal(checkout[0].body.confirmed,true);
 assert.equal(await page.getByRole('button',{name:'Thu nốt / giao hàng',exact:true}).isVisible(),true);

 assert.deepEqual(errors,[]);await context.close();results.push({width,fullModuleVisible:true,cashReview:true,qrPopup:true,bankConfirmation:true,noPaymentOnPreview:true});
}console.log(JSON.stringify(results));}finally{await browser.close();server.close();}
