/** Actual POS UI with synthetic APIs only; never connects to CRM or records real payments. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url));
const out='/tmp/pos-sepay-deposit-ui';await mkdir(out,{recursive:true});
const html=`<!doctype html><html class="app-shell" lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/pos.css"><link rel="stylesheet" href="/typography.css"><link rel="stylesheet" href="/mobile-actions.css"><script type="module" src="/mobile-actions-init.js"></script><div class="workspace"><main class="main"><section id="pos"></section></main></div><script type="module">
import {initMoneyInputs} from '/money-input.js';initMoneyInputs();
import {initPos} from '/pos.js';location.hash='#/pos';window.calls=[];window.notices=[];
const sample={lines:[{name:'Bộ trà thử nghiệm',sku:'SP1',qty:1,listUnitPrice:4860000,listAmount:4860000,total:4860000}],subtotal:4500000,tax:360000,total:4860000};
const api=async(path,method='GET',body)=>{calls.push({path,method,body});
 if(path==='/pos/confirmed-deposit-qr-preview')return {qr:null};
 if(path.startsWith('/pos/options'))return {canSelectSepayDeposit:true,registers:[{id:'r',name:'Quầy thử nghiệm',pricePolicyId:'retail'}],current:{id:'s',registerId:'r',memberId:'emp'},policies:[],shifts:[],templates:[]};
 if(path.startsWith('/pos/catalog'))return {products:[{sku:'SP1',name:'Bộ trà thử nghiệm',price:4860000,available:10}],nextOffset:null};
 if(path.startsWith('/pos/customers'))return {canListRetail:true,customers:[{id:'test-customer',name:'Khách thử nghiệm',phone:'0900000000'}]};
 if(path.startsWith('/pos/orders'))return {orders:[],counts:{all:0}};
 if(path==='/pos/qr')return {id:'draft-qr',amount:2430000,expiresAt:new Date(Date.now()-60000).toISOString()};
 if(path==='/pos/qr/draft-qr/status'){
  if(window.qrState==='unknown')throw Error('Fixture offline');
  return {paid:window.qrState==='paid',consumed:false};
 }
 if(path==='/pos/preview')return sample;
 if(path.startsWith('/pos/sepay-deposit-candidates'))return {candidates:[{id:'bank-fixture',amount:2430000,transactionAt:'2026-12-03T10:30:00Z',content:'Khach gui coc thu nghiem',accountLast4:'1234'}]};
 if(path==='/pos/checkout')return {id:'fixture-order',orderNo:'POS_FIXTURE',...sample,method:'cod',depositAmount:body.depositAmount,codAmount:2430000,register:{name:'Quầy thử nghiệm'}};
 if(path.includes('/ghn/'))return {locations:[]};
 throw Error('Unexpected API '+path);
};
window.ui=initPos({root:document.querySelector('#pos'),api,user:()=>({id:'emp',role:'manager'}),toast:m=>notices.push(m),confirmBox:async()=>false,go(){}});await ui.load();window.ready=true;
</script>`;
const server=createServer(async(req,res)=>{try{const path=new URL(req.url,'http://local').pathname;if(path.includes('..'))throw Error('path');res.setHeader('content-type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html');res.end(path==='/'?html:await readFile(root+path.slice(1)));}catch{res.writeHead(404).end();}}).listen(0,'127.0.0.1');
await new Promise(r=>server.once('listening',r));
const base='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium',args:['--no-sandbox']}),results=[];
try{for(const width of [1366,390])for(const qrState of ['expired','paid','unknown','none']){
 const page=await browser.newPage({viewport:{width,height:860}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(6000);
 await page.route('**/*', route=>route.request().url().startsWith(base+'/')?route.continue():route.abort());
 await page.goto(base);await page.waitForFunction(()=>window.ready);
 const desktop=width>=1000;
 if(desktop){
  await page.getByRole('button',{name:'Bán thường',exact:true}).click();
  await page.locator('.pos-product').filter({visible:true}).first().click();
  await page.getByRole('button',{name:'Bán giao hàng',exact:true}).click();
 }else{
  const search=page.getByRole('searchbox',{name:'Tìm hoặc quét sản phẩm'});
  await search.fill('SP1');await page.locator('.pos-product[data-sku="SP1"]').filter({visible:true}).click();
 }
 await page.locator('.pos-customer-trigger').click();
 await page.getByRole('combobox',{name:'Tìm khách hàng',exact:true}).fill('Khách');await page.locator('.pos-customer-option').first().click();
 await page.waitForFunction(()=>window.calls.some(c=>c.path==='/pos/preview'));
 if(!desktop){
  await page.locator('.pos-open-payment').click();
  await page.locator('.pos-payment-method[data-method=cod]').click();
  await page.getByRole('button',{name:/tiếp tục tạo đơn cod/i}).click();
 }
 const select=page.getByRole('button',{name:'Chọn khoản thu SePay',exact:true});
 await page.getByRole('button',{name:'50%',exact:true}).click();
 const reviewButton=page.getByRole('button',{name:'Kiểm tra lại',exact:true});
 assert.equal(await reviewButton.isDisabled(),true);
 assert.equal(await page.locator('.pos-cod-confirm:visible').count(),0);
 if(qrState!=='none'){
  await page.evaluate(state=>window.qrState=state,qrState);
  await page.getByRole('button',{name:'Tạo / gửi mã thanh toán',exact:true}).click();
  if(qrState==='expired')await page.getByRole('dialog',{name:'Kiểm tra tiền cọc trước khi dùng lại QR'}).getByTitle('Đóng').click();
  const stateText={expired:'QR hết hạn.',paid:'SePay đã xác nhận tiền cọc.',unknown:'Không kiểm tra được trạng thái QR.'};
  await page.getByText(stateText[qrState],{exact:false}).first().waitFor();
  assert.equal(await select.isDisabled(),true);
  assert.equal(await reviewButton.isDisabled(),qrState!=='paid');
  assert.equal(await page.evaluate(()=>calls.some(c=>c.path.includes('sepay-deposit-candidates')||c.path==='/pos/checkout'||c.path.endsWith('/renew'))),false);
  assert.match(await select.getAttribute('aria-describedby'),/-sepay-status$/);
  assert.match(await page.locator('.pos-sepay-deposit-picker:visible [role=status]').innerText(),/Giữ nháp/);
  if(desktop&&qrState==='expired'){
   await page.reload();await page.waitForFunction(()=>window.ready);
   if(!await select.isVisible())await page.getByRole("button",{name:"Bán giao hàng",exact:true}).click();
   await select.waitFor();
   assert.equal(await select.isDisabled(),true);
   await page.getByText('QR hết hạn.',{exact:false}).first().waitFor();
   assert.equal(await page.evaluate(()=>calls.some(c=>c.path==='/pos/qr'||c.path==='/pos/checkout')),false);
  }
  results.push({width,qrState,locked:true});await page.close();continue;
 }
 await select.click();
 const dialog=page.getByRole('dialog',{name:'Chọn khoản thu SePay'});
 await dialog.getByRole('radio').check();
 const accept=dialog.getByRole('button',{name:'Dùng khoản này'});
 assert.equal(await accept.isDisabled(),true);
 await dialog.getByRole('textbox',{name:'Lý do đối soát'}).fill('Đã kiểm tra đúng khoản cọc');
 await dialog.getByRole('checkbox').check();
 assert.equal(await accept.isEnabled(),true);
 assert.equal(await page.evaluate(()=>calls.filter(c=>c.method==='POST'&&(c.path==='/pos/checkout'||c.path==='/pos/qr')).length),0);
 assert.equal(await dialog.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
 await page.screenshot({path:out+'/'+width+'-picker.png'});
 await accept.click();
 assert.equal(await page.getByRole('button',{name:'Tạo / gửi mã thanh toán'}).count(),0);
 assert.match(await page.locator('.pos-sepay-deposit-picker:visible').innerText(),/SePay đã chọn/);
 await page.getByRole('button',{name:'30%',exact:true}).click();
 assert.equal(await page.getByRole('button',{name:'Bỏ chọn khoản SePay'}).count(),0);
 assert.equal(await page.getByRole('button',{name:'Tạo / gửi mã thanh toán'}).count(),1);
 assert.equal(await page.evaluate(()=>calls.filter(c=>c.path==='/pos/checkout').length),0);
 await page.getByRole('button',{name:'50%',exact:true}).click();
 await select.click();await dialog.getByRole('radio').check();
 await dialog.getByRole('textbox',{name:'Lý do đối soát'}).fill('Đã kiểm tra đúng khoản cọc');
 await dialog.getByRole('checkbox').check();await accept.click();
 await page.getByRole('combobox',{name:'Hình thức giao',exact:true}).selectOption('anh_chinh');
 const address=page.getByRole('textbox',{name:'Số nhà, tên đường',exact:true});
 await address.fill('123 Địa chỉ giả lập');
 await page.getByRole('button',{name:'Kiểm tra lại',exact:true}).click();
 const review=page.locator('.pos-step-review');
 await review.waitFor();assert.match(await review.innerText(),/2.430.000/);
 assert.equal(await page.evaluate(()=>calls.filter(c=>c.path==='/pos/checkout').length),0);
 await page.getByRole('button',{name:'Xác nhận & tạo đơn COD',exact:true}).click();
 await page.waitForFunction(()=>calls.some(c=>c.path==='/pos/checkout'));
 const checkouts=await page.evaluate(()=>calls.filter(c=>c.path==='/pos/checkout'));
 assert.equal(checkouts.length,1);
 assert.deepEqual(checkouts[0].body.sepayDeposit,{id:'bank-fixture',reason:'Đã kiểm tra đúng khoản cọc',confirmed:true});
 assert.equal(checkouts[0].body.confirmed,false);
 assert.equal(checkouts[0].body.depositAmount,2430000);
 assert.equal(checkouts[0].body.paymentRequestId,undefined);
 assert.deepEqual(errors,[]);
 results.push({width,reviewRequired:true,qrSuppressed:true,invalidatedOnDepositChange:true,noRealWrites:true});await page.close();
}console.log(JSON.stringify(results));}finally{await browser.close();server.close();}
