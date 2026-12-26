// No external traffic. Real POS code and test router, synthetic catalog and SePay event.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {confirmedFixture} from '../../tests/helpers/pos-confirmed-fixture.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
try{
 for(const width of [1440,390]){
  const f=await confirmedFixture(),page=await browser.newPage({viewport:{width,height:950},hasTouch:width===390,isMobile:width===390});
  try{
   await f.grant();await f.sepayPay(f.issued);
   const errors=[],sales=[];
   page.setDefaultTimeout(9000);
   page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',async r=>{
    const {origin,pathname}=new URL(r.request().url());
    if(origin!=='https://fixture.test')return r.abort();
    if(pathname==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/pos.css"><main id="view-pos"></main>'});
    if(!/^\/[\w-]+\.(js|css)$/.test(pathname))return r.abort();
    return r.fulfill({contentType:pathname.endsWith('.js')?'text/javascript':'text/css',body:await readFile(new URL('../../trial-ui'+pathname,import.meta.url))});
   });
   await page.exposeFunction('staff',async(path,method,body)=>{
    const r=await f.call(path,f.emp,method,body);
    if(![200,201].includes(r.status)){console.log(path,r.status,r.data.error);throw Error(r.data.error);}

    if(path==='/pos/checkout')sales.push(r.data);
    return r.data;
   });
   const boot=async()=>{
    await page.goto('https://fixture.test/#/pos');
    await page.evaluate(async({id,shift,customerId})=>{
     const {initMoneyInputs}=await import('/money-input.js');initMoneyInputs();
     const {initPos}=await import('/pos.js');
     const api=async(path,method='GET',body)=>{
      if(path.startsWith('/pos/options'))return {canSelectSepayDeposit:true,registers:[{id,name:'Quầy Lock',pricePolicyId:'retail-vat'}],current:shift,policies:[],shifts:[],templates:[]};
      if(path.startsWith('/pos/customers'))return {canListRetail:true,customers:[{id:customerId,name:'Khách thử nghiệm',phone:'0900000000'}]};
      if(path.startsWith('/pos/catalog'))return {products:[{sku:'00123',name:'Ly sứ',price:522000,available:20},{sku:'031059000B2',name:'Chén sứ',price:522000,available:10}],nextOffset:null};
      if(path.startsWith('/pos/orders'))return {orders:[],counts:{all:0}};
      if(path.startsWith('/pos/promotions'))return {};
      if(path.startsWith('/pos/ghn/locations'))return {locations:[]};
      if(path.endsWith('/share-options'))return {options:[]};
      const r=await window.staff(path,method,body);
      if(path==='/pos/preview')window.cart=r;
      if(path==='/pos/checkout')window.saved=r;
      return r;
     };
     const pos=initPos({root:document.querySelector('main'),api,user:()=>({id:'emp',role:'employee'}),toast:console.log,confirmBox:async()=>false,go(){}});
     await pos.load();
    },{id:f.registerId,shift:f.shift,customerId:f.customerId});
   };
   await boot();
   const button=name=>page.getByRole('button',{name,exact:true});
   await page.getByRole('searchbox',{name:'Tìm hoặc quét sản phẩm'}).fill('00123');
   await page.locator('.pos-product:visible').first().click();
   await page.locator('.pos-customer-trigger').click();
   await page.getByRole('combobox',{name:'Tìm khách hàng',exact:true}).fill('Khách');
   await page.locator('.pos-customer-option').first().click();
   await page.getByLabel('Số lượng Ly sứ',{exact:true}).fill('3');
   await page.waitForFunction(()=>window.cart?.total===1566000&&cart.canonical.customerId);
   await page.locator('input[aria-label="Chiết khấu Ly sứ"]:visible').first().fill('40');
   await page.waitForFunction(()=>window.cart?.total===939600);
   if(width===390)await page.locator(".pos-mobile-order-details summary").first().tap();
   if(await page.locator('.pos-ref-fees summary:visible').count())await page.locator('.pos-ref-fees summary:visible').click();
   await button('+ Thêm khoản phí').click();
   for(const [i,v] of ['túi quà','3','20000'].entries())await page.locator('.pos-service-fee input:visible').nth(i).fill(v);
   await page.waitForFunction(()=>window.cart?.total===999600);
   if(width===390)await page.locator(".pos-open-payment").tap();
   await page.locator('[data-method="transfer"]:visible').first().click();
   await page.locator('.pos-counter-sepay:visible').click();
   await button('Kiểm tra QR với giỏ này').click();
   await button('Chọn QR đã nhận tiền').click();
   assert.equal(sales.length,0);
   await page.locator('.pos-payment-footer .btn.primary:visible').last().click();
   await page.waitForFunction(()=>window.saved);
   assert.equal(sales.length,1);
   assert.equal(sales[0].orderNo,f.issued.orderNo);
   assert.equal(sales[0].total,999600);
   assert.deepEqual(errors,[]);
   console.log(width,'OK');
  }catch(e){console.log((await page.locator('body').innerText()).slice(-700));throw e;}
  finally{await page.close();await f.client.close();}
 }
}finally{await browser.close();}
