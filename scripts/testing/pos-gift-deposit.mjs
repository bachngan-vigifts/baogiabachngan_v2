// No external traffic. Real POS code and test router, synthetic catalog and SePay event.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {promotionFixture,PROGRAM} from '../../tests/helpers/pos-promotion-fixture.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
try{
 for(const width of [1440,390]){
  const f=await promotionFixture(),page=await browser.newPage({viewport:{width,height:950},hasTouch:width===390,isMobile:width===390});
  try{
   const errors=[],sales=[];
   let qr;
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
    if(path==='/pos/qr')qr=r.data;
    if(path==='/pos/checkout')sales.push(r.data);
    return r.data;
   });
   const boot=async()=>{
    await page.goto('https://fixture.test/#/pos');
    await page.evaluate(async({id,shift,customerId})=>{
     const {initMoneyInputs}=await import('/money-input.js');initMoneyInputs();
     const {initPos}=await import('/pos.js');
     const api=async(path,method='GET',body)=>{
      if(path.startsWith('/pos/options'))return {registers:[{id,name:'Showroom Gốm',pricePolicyId:'retail-vat'}],current:shift,policies:[],shifts:[],templates:[]};
      if(path.startsWith('/pos/customers'))return {canListRetail:true,customers:[{id:customerId,name:'Khách thử nghiệm',phone:'0900000000'}]};
      if(path.startsWith('/pos/catalog'))return {products:[{sku:'00123',name:'Ly sứ',price:108000,available:20},{sku:'031059000B2',name:'Chén sứ',price:108000,available:10}],nextOffset:null};
      if(path.startsWith('/pos/orders'))return {orders:[],counts:{all:0}};
      if(path.startsWith('/pos/promotions'))return {};
      if(path.startsWith('/pos/ghn/locations'))return {locations:[]};
      if(path.endsWith('/share-options'))return {options:[]};
      const r=await window.staff(path,method,body);
      if(path==='/pos/preview')window.cart=r;
      if(path==='/pos/checkout')window.saved=r;
      return r;
     };
     const pos=initPos({root:document.querySelector('main'),api,user:()=>({id:'emp',role:'employee'}),toast:()=>{},confirmBox:async()=>false,go(){}});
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
   await page.getByLabel('Số lượng Ly sứ',{exact:true}).fill('10');
   await page.waitForFunction(()=>window.cart?.total===1080000&&cart.canonical.customerId);
   await page.locator('input[aria-label="Chiết khấu Ly sứ"]:visible').first().click();
   await button('Áp dụng cả CK và quà').click();
   await page.keyboard.type('5');
   await page.waitForFunction(()=>window.cart?.total===1026000&&cart.giftConsent);
   if(width>850){
    await button('Bán thường').click();
    await page.getByRole('textbox',{name:'Đã cọc tại quầy (VNĐ)'}).fill('50000');
   }else{
    await page.locator('.pos-open-payment').tap();
    await page.locator('.pos-payment-method[data-method=cod]').tap();
    await page.getByRole('button',{name:/tiếp tục tạo đơn cod/i}).tap();
    await page.getByLabel('Hình thức giao',{exact:true}).selectOption('nhat_tin');
    await page.getByLabel('Số nhà, tên đường').fill('123 Test');
    await page.getByText('Đã thu trước / tạm ứng (VNĐ)',{exact:true}).locator('..').locator('input:visible').first().fill('50000');
   }
   await button('Tạo / gửi mã thanh toán').click();
   const modal=page.getByRole('dialog',{name:'QR thanh toán tiền cọc'});
   await modal.waitFor();
   assert.equal(qr.amount,50000);
   assert.equal(sales.length,0);
   await f.sepayPay(qr);
   const config=await f.call('/pos/promotions/'+f.registerId,f.mgr,'PUT',{...PROGRAM,revision:1,...(width===390?{enabled:false}:{giftQty:2})});
   assert.equal(config.status,200);
   await modal.waitFor({state:'hidden'});
   await button('Đã nhận tiền cọc').waitFor();
   if(width>850){
    await page.reload();await boot();
    await page.waitForFunction(()=>window.cart?.promotion?.revision===1 && cart.giftConsent);
    await button('Bán thường').click();
    await button('Đã nhận tiền cọc').waitFor();
    console.log('Paid deposit restored on reload');
   }
   if(width>850){
    await page.getByRole('button',{name:/^thanh toán$/i}).click();
    await page.getByText(/Quà theo QR cọc gốc.*031059000B2 × 1/).waitFor();
    await button('Xác nhận lưu đơn cọc').click();
   }else{
    await button('Kiểm tra lại').tap();
    await page.getByText('031059000B2 × 1',{exact:true}).waitFor();
    await button('Xác nhận & tạo đơn COD').tap();
   }
   await page.waitForFunction(()=>window.saved);
   assert.equal(sales.length,1);
   assert.equal(sales[0].orderNo,qr.orderNo);
   assert.equal(sales[0].total,1026000);
   assert.deepEqual(sales[0].lines.filter(l=>l.isPromotionGift).map(l=>l.qty),[1]);
   assert.deepEqual(errors,[]);
   console.log(width,width===390?'COD':'counter','paid 50000, original gift x1 OK');
  }catch(e){console.log((await page.locator('body').innerText()).slice(-700));throw e;}
  finally{await page.close();await f.client.close();}
 }
}finally{await browser.close();}
