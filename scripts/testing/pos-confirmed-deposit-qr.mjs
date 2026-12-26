// No external traffic. Real POS code and test router, synthetic catalog and SePay event.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setup} from '../../tests/helpers/pos-fixture.ts';
import {eq} from 'drizzle-orm';
import {productPrices} from '../../src/modules/catalog/schema.ts';
import {positionPermissions} from '../../src/modules/staff/schema.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
try{
 for(const width of [1440,390]){
  const f=await setup(),shift=await f.open(); await f.db.update(productPrices).set({price:418640}).where(eq(productPrices.policyId,'retail-vat')); const body=f.cart(shift.id,{method:'transfer',shippingFee:33000,serviceFees:[],depositAmount:451640,rows:[{sku:'00123',qty:1,discountType:'percent',discountValue:0}]}); const issued=await f.call('/pos/qr',f.emp,'POST',body); assert.equal(issued.status,200,JSON.stringify(issued.data));assert.equal(issued.data.amount,451640);const page=await browser.newPage({viewport:{width,height:950},hasTouch:width===390,isMobile:width===390});
  try{
   await f.db.insert(positionPermissions).values(['page.sepay','sepay.reconcile-incoming'].map(permission=>({positionId:'sales-lock',permission}))).onConflictDoNothing();await f.sepayPay(issued.data);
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
      if(path.startsWith('/pos/catalog'))return {products:[{sku:'00123',name:'Ly sứ',price:418640,available:20},{sku:'031059000B2',name:'Chén sứ',price:418640,available:10}],nextOffset:null};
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
    },{id:f.registerId,shift:shift,customerId:f.customerId});
   };
   await boot();
   const button=name=>page.getByRole('button',{name,exact:true});
   await page.getByRole('searchbox',{name:'Tìm hoặc quét sản phẩm'}).fill('00123');
   await page.locator('.pos-product:visible').first().click();
   await page.locator('.pos-customer-trigger').click();
   await page.getByRole('combobox',{name:'Tìm khách hàng',exact:true}).fill('Khách');
   await page.locator('.pos-customer-option').first().click();
   await page.waitForFunction(()=>window.cart?.total===418640&&cart.canonical.customerId);
   if(width===390)await page.locator(".pos-mobile-order-details summary").first().tap();
   if(await page.locator('.pos-ref-fees summary:visible').count())await page.locator('.pos-ref-fees summary:visible').click();
   await page.getByLabel('Phí ship',{exact:true}).fill('33000');
   await page.waitForFunction(()=>window.cart?.total===451640);
   if(width===390){await page.locator('.pos-open-payment').click();await page.locator('.pos-payment-method[data-method=cod]').click();await page.getByRole('button',{name:/tiếp tục tạo đơn cod/i}).click();}
   else await page.getByRole('button',{name:'Bán giao hàng',exact:true}).click();
   await button('100%').click();
   await button('Chọn khoản thu SePay').click();
   await button('Chọn QR đã nhận tiền').click();
   assert.equal(sales.length,0);
   await page.getByRole('combobox',{name:'Hình thức giao',exact:true}).selectOption('anh_chinh');
   await page.getByRole('textbox',{name:'Số nhà, tên đường',exact:true}).fill('123 Địa chỉ giả lập');
   await button('Kiểm tra lại').click();
   await button('Xác nhận & tạo đơn COD').click();
   await page.waitForFunction(()=>window.saved);
   assert.equal(sales.length,1);assert.equal(sales[0].orderNo,issued.data.orderNo);assert.equal(sales[0].total,451640);
   assert.deepEqual(errors,[]);
   console.log(width,'OK');
  }catch(e){console.log((await page.locator('body').innerText()).slice(-700));throw e;}
  finally{await page.close();await f.client.close();}
 }
}finally{await browser.close();}
