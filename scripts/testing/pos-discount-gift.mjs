// Chromium POS with a synthetic catalog and local promotion calculator. No real checkout.
import {eq} from 'drizzle-orm';
import {posShifts} from '../../src/modules/sales/pos-schema.ts';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {promotionFixture,PROGRAM} from '../../tests/helpers/pos-promotion-fixture.ts';
import {postMoves} from '../../src/modules/inventory/api/ledger.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const f=await promotionFixture(), browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
try {
 await postMoves(f.db,'mgr',[{sku:'00123',warehouseId:'pos-wh',qty:10,kind:'opening',refType:'opening',refId:'second-screen-stock'}]);
 for(const width of [1440,390]){
  const page=await browser.newPage({hasTouch:width===390,isMobile:width===390,viewport:{width,height:950}});
  page.setDefaultTimeout(6000);
  const errors=[], previews=[], requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async r=>{
   const {origin,pathname}=new URL(r.request().url());
   if(origin!=='https://fixture.test')return r.abort();
   if(pathname==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/pos.css"><main id="view-pos"></main>'});
   if(!/^\/[\w-]+\.(js|css)$/.test(pathname))return r.abort();
   return r.fulfill({contentType:pathname.endsWith('.js')?'text/javascript':'text/css',body:await readFile(new URL('../../trial-ui'+pathname,import.meta.url))});
  });
  await page.exposeFunction('preview',async body=>{
   const r=await f.call('/pos/preview',f.emp,'POST',f.body(body));
   assert.equal(r.status,200,JSON.stringify(r.data));
   requests.push(body);previews.push(r.data);
   return r.data;
  });
  await page.exposeFunction('accept',async body=>{
   const r=await f.call('/pos/confirm-discount-gift',f.emp,'POST',f.body(body));
   assert.equal(r.status,200,JSON.stringify(r.data));
   return r.data;
  });
  let managerApi;
  await page.exposeFunction('managerCall',(...args)=>managerApi(...args));
  const boot=async(manager=null)=>{
  await page.goto('https://fixture.test/#/pos');
  await page.evaluate(async({id,shift,isManager,customerId})=>{
   const {initMoneyInputs}=await import('/money-input.js');initMoneyInputs();
   const {initPos}=await import('/pos.js');
   window.writes=[];window.views=[];
   const api=async(path,method='GET',body)=>{
    if(isManager&&path.startsWith('/pos/customers'))return {canListRetail:true,customers:[{id:customerId,name:'Khách thử nghiệm',phone:'0900000000'}]};
    if(isManager&&(/^\/pos\/(qr-|sepay-)/.test(path)||path==='/pos/checkout'||path==='/pos/preview')){
     const result=await window.managerCall(path,method,body);
     if(path==='/pos/preview')views.push(result);
     if(path==='/pos/checkout')window.saved=result;
     return result;
    }
    if(path==='/pos/confirm-discount-gift')return window.accept(body);
    if(path==='/pos/preview'){
     const d=await window.preview(body);
     if(window.delayNext){window.delayNext=false;await new Promise(resolve=>window.release=resolve);}
     views.push(d);return d;
    }
    if(method!=='GET')writes.push(path);
    if(path.startsWith('/pos/options'))return {canSelectSepayDeposit:true,registers:[{id,name:'Showroom Gốm',pricePolicyId:'retail-vat'}],current:shift,policies:[],shifts:[],templates:[]};
    if(path.startsWith('/pos/catalog'))return {products:[{sku:'00123',name:'Ly sứ',price:108000,available:20},{sku:'031059000B2',name:'Chén sứ',price:108000,available:10}],nextOffset:null};
    if(path.startsWith('/pos/orders'))return {orders:[],counts:{all:0}};
    if(path.startsWith('/pos/promotions'))return {};
    throw Error(path);
   };
   const pos=initPos({root:document.querySelector('main'),api,user:()=>isManager?{id:'mgr',role:'manager'}:{id:'emp',role:'employee'},toast:()=>{},confirmBox:async()=>false,go(){}});
   await pos.load();
  },{id:(manager||f).registerId,shift:(manager||f).shift,isManager:!!manager,customerId:manager?.customerId});
  };
  await boot();
  const reload=async()=>{await page.reload();await boot();};
  const ck=page.locator('input[aria-label="Chiết khấu Ly sứ"]:visible').first();
  const popup=page.getByRole('dialog',{name:/Áp dụng đồng thời/});
  const wait=async(applied,total)=>{
   await page.waitForFunction(([a,t])=>window.views.at(-1)?.promotion?.applied===a&&window.views.at(-1)?.total===t,[applied,total]);
   assert.equal(previews.at(-1).lines.filter(l=>l.isPromotionGift).length,Number(applied));
   if(width>850)assert.equal(await page.locator('.pos-gift-line').count(),Number(applied));
  };
  await page.getByRole('searchbox',{name:'Tìm hoặc quét sản phẩm'}).fill('00123');
  await page.locator('.pos-product:visible').first().click();
  await wait(false,108000);await ck.click();assert.equal(await popup.count(),0);
  await page.getByLabel('Số lượng Ly sứ',{exact:true}).fill('10');
  // Enter CK before the quantity preview returns. Esc restores the old line.
  await ck.fill('5');await popup.waitFor();await page.keyboard.press('Escape');
  await wait(true,1080000);assert.equal(await ck.inputValue(),'');
  if(width>850)await page.locator('.pos-ref-discount-label').click();
  else await ck.click();
  await popup.waitFor();
  assert.ok(await popup.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
  await page.keyboard.press('Escape');assert.equal(await ck.inputValue(),'');
  const activate=locator=>width===390?locator.tap():locator.click();
  const focused=async()=>assert.equal(await ck.evaluate(el=>el===document.activeElement),true);
  for(const both of [false,true]){
   await activate(ck);
   const button=popup.getByText(both?'Áp dụng cả CK và quà':'Chỉ áp dụng CK',{exact:true});
   if(width===1440 && both){
    await page.keyboard.press('Tab');await page.keyboard.press('Tab');
    assert.ok(await button.evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Enter');
   }else await activate(button);
   await focused();
   if(!both)await activate(ck);
   assert.equal(await popup.count(),0);
   if(both){
    await page.keyboard.type('1');await wait(true,1069200);await focused();
    await page.keyboard.type('0');
   }else await page.keyboard.type('10');
   await wait(false,972000);
   assert.equal(await ck.inputValue(),'10');await focused();
   await page.keyboard.press('Control+a');await page.keyboard.press('Backspace');
   await wait(true,1080000);
   console.log(width,both?'both':'only','keyboard 10 OK');
  }
  await activate(ck);await activate(popup.getByText('Chỉ áp dụng CK',{exact:true}));
  await page.keyboard.type('5');await wait(false,1026000);
  const discountOnly=requests.at(-1);
  await reload();await wait(false,1026000);assert.equal(await popup.count(),0);
  await ck.click();await popup.getByText('Áp dụng cả CK và quà').click();
  await wait(true,1026000);
  const withGift=requests.at(-1);
  await reload();await wait(true,1026000);assert.equal(await popup.count(),0);
  const beforeEdit=previews.at(-1).giftConsent;
  assert.ok(beforeEdit);
  await ck.fill('4');await popup.waitFor();
  await page.keyboard.press('Escape');await popup.waitFor({state:'hidden'});
  await page.waitForTimeout(350);
  assert.equal(await ck.inputValue(),'5');
  assert.equal(previews.at(-1).giftConsent,beforeEdit);
  await wait(true,1026000);
  await ck.fill('4');await popup.waitFor();await reload();
  await wait(true,1026000);assert.equal(await ck.inputValue(),'5');
  assert.equal(previews.at(-1).giftConsent,beforeEdit);
  await ck.fill('10');await popup.getByText('Áp dụng cả CK và quà').click();await wait(false,972000);
  await ck.fill('');await wait(true,1080000);
  const qty=page.getByLabel('Số lượng Ly sứ',{exact:true});
  await qty.fill('1');await wait(false,108000);
  await ck.fill('5');await wait(false,102600);
  await page.evaluate(()=>window.delayNext=true);
  await qty.fill('11');await page.waitForFunction(()=>!!window.release);
  await qty.fill('2');await wait(false,205200);
  await page.evaluate(()=>window.release());
  await page.waitForFunction(()=>views.at(-1)?.total===1128600);
  assert.equal(await popup.count(),0);
  await qty.fill('10');await popup.waitFor();
  assert.equal(previews.at(-1).promotion.applied,false);
  await reload();await popup.waitFor();
  assert.ok(previews.at(-1).giftChallenge);
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>views.at(-1)?.promotion?.optOutReason);
  await wait(false,1026000);
  await ck.click();await popup.getByText('Áp dụng cả CK và quà').click();
  await wait(true,1026000);
  await qty.fill('11');await popup.waitFor();
  await popup.getByText('Chỉ áp dụng CK',{exact:true}).click();
  await page.waitForFunction(()=>views.at(-1)?.promotion?.optOutReason);
  await ck.fill('');await wait(true,1188000);
  await qty.fill('10');await wait(true,1080000);
  await page.getByLabel('Loại chiết khấu Ly sứ').selectOption('amount');
  await page.waitForTimeout(400);
  for(const both of [true,false]){
   await activate(ck);
   await activate(popup.getByText(both?'Áp dụng cả CK và quà':'Chỉ áp dụng CK',{exact:true}));
   await focused();
   if(width===390)await page.keyboard.insertText('10000');
   else await page.keyboard.type('10000',{delay:25});
   await wait(both,1070000);await focused();
   assert.equal((await ck.inputValue()).replaceAll('.',''),'10000');
   if(both){await ck.fill('');await wait(true,1080000);}
   console.log(width,both?'both':'only','amount 10000 OK');
  }
  await ck.fill('');await wait(true,1080000);
  const manual=page.getByLabel('Lý do không nhận quà',{exact:true});
  await manual.evaluate(input=>{input.value='Khách từ chối nhận quà';input.dispatchEvent(new Event('change'));});
  await wait(false,1080000);await ck.click();assert.equal(await popup.count(),0);
  await ck.fill('10000');await wait(false,1070000);
  assert.equal(previews.at(-1).promotion.optOutReason,'Khách từ chối nhận quà');
  await ck.fill('');await wait(false,1080000);
  await manual.evaluate(input=>{input.value='';input.dispatchEvent(new Event('change'));});
  await wait(true,1080000);
  await page.getByRole('searchbox',{name:'Tìm hoặc quét sản phẩm'}).fill('031059000B2');
  await activate(page.locator('.pos-product[data-sku="031059000B2"]:visible').first());
  await wait(true,1188000);
  const second=page.locator('input[aria-label="Chiết khấu Chén sứ"]:visible').first();
  await activate(second);
  await activate(popup.getByText('Áp dụng cả CK và quà',{exact:true}));
  assert.ok(await second.evaluate(el=>document.activeElement===el));
  await page.keyboard.type('10');
  await wait(true,1177200);
  assert.equal(await ck.inputValue(),'');assert.equal(await second.inputValue(),'10');
  assert.deepEqual(requests.at(-1).rows.map(x=>[x.discountType,x.discountValue]),[['amount',0],['percent',10]]);
  console.log(width,'second line 10% OK');
  assert.deepEqual(await page.evaluate(()=>writes),[]);assert.deepEqual(errors,[]);
  assert.equal(await page.getByText('Kiểm tra QR đã chuyển tiền',{exact:true}).count(),0);
  for(const closed of [false,true]){
  const manager=await promotionFixture();
  try{
   const body=manager.body({...withGift,customerId:manager.customerId,promotionRevision:1,giftInvoice:crypto.randomUUID(),
    shiftId:manager.shift.id,registerId:manager.registerId,giftConsent:undefined});
   const call=async(path,method,b,cookie=manager.emp)=>{
    const r=await manager.call(path,cookie,method,b);
    assert.ok(r.status===200||r.status===201,JSON.stringify(r.data));return r.data;
   };
   const challenge=await call('/pos/preview','POST',body);
   const proof=await call('/pos/confirm-discount-gift','POST',{...body,giftChallenge:challenge.giftChallenge,acceptGift:true});
   const qr=await call('/pos/qr','POST',{...body,...proof});
   await manager.sepayPay(qr);
   await call('/pos/promotions/'+manager.registerId,'PUT',{...PROGRAM,revision:1,enabled:false},manager.mgr);
   const results=[];
   managerApi=async(path,method,b)=>{
    const result=await call(path,method,b,manager.mgr);
    if(path==='/pos/checkout')results.push(result);
    return result;
   };
   if(closed){
    await manager.db.update(posShifts).set({closedAt:new Date().toISOString(),countedCash:0,cashDifference:0,reportSnapshot:'{}'}).where(eq(posShifts.id,manager.shift.id));
    const shift=await manager.open(manager.mgr);
    await page.reload();await boot({...manager,shift});
    await page.getByRole('searchbox',{name:'Tìm hoặc quét sản phẩm'}).fill('00123');
    await page.locator('.pos-product:visible').first().click();
    await page.getByLabel('Số lượng Ly sứ',{exact:true}).fill('10');
    await ck.fill('5');
    await page.waitForFunction(()=>views.at(-1)?.total===1026000);
    await page.locator('.pos-customer-trigger').click();
    await page.getByRole('combobox',{name:'Tìm khách hàng',exact:true}).fill('Khách');
    await page.locator('.pos-customer-option').first().click();
    await page.waitForFunction(()=>views.at(-1)?.canonical.customerId);
    if(width===390)await page.getByRole('button',{name:'Thanh toán',exact:true}).click();
    await page.locator('[data-method="transfer"]:visible').first().click();
    await page.locator('.pos-counter-sepay:visible').click();
    await page.getByText('Kiểm tra để chọn khoản này',{exact:true}).click();
    const picker=page.locator('dialog[open]').last();
    await picker.getByText(/031059000B2 × 1/).waitFor();
    await picker.locator('input[type=checkbox]').check();
    await picker.locator('input[type=text]').fill('Đã kiểm tra đủ chứng từ');
    await page.getByRole('button',{name:'Chọn khoản QR này',exact:true}).click();
    assert.equal(results.length,0);
    await page.locator('.pos-payment-footer .btn.primary:visible').last().click();
    await page.waitForFunction(()=>window.saved);
    assert.equal(results.length,1);
    assert.equal(results[0].orderNo,qr.orderNo);
    assert.equal(results[0].total,1026000);
    assert.equal(results[0].lines.filter(l=>l.isPromotionGift).length,1);
    console.log(width,'Manager new shift picker OK');
    continue;
   }
   await page.reload();await boot(manager);
   await page.getByLabel(width>850?'Menu bán hàng':'Thao tác bán hàng',{exact:true}).click();
   await page.getByText('Kiểm tra QR đã chuyển tiền',{exact:true}).first().click();
   const modal=page.getByRole('dialog',{name:'Kiểm tra QR đã chuyển tiền'});
   await modal.locator('input').fill(qr.orderNo);
   await modal.getByText('Xem trước',{exact:true}).click();
   await modal.getByText(/Quà đã xác nhận cùng CK/).waitFor();
   await modal.getByText('Tạo đơn và ghi thu một lần').click();
   await modal.getByText(/Đã ghi nhận/).waitFor();
   assert.equal(results.length,1);assert.equal(results[0].total,1026000);
   assert.equal(results[0].lines.filter(l=>l.isPromotionGift).length,1);
   console.log(width,'Manager recovery OK');
  }finally{await manager.client.close();}
  }
  await page.close();
  // Replay the selected pricing inputs against the isolated checkout fixture.
  const chosen = width===390 ? withGift : discountOnly;
  const sale=f.body({...chosen,customerId:f.customerId,promotionRevision:1});
  if(width===390){
   assert.equal((await f.call('/pos/checkout',f.emp,'POST',sale)).status,409);
   const updated=await f.call('/pos/preview',f.emp,'POST',sale);
   const proof=await f.call('/pos/confirm-discount-gift',f.emp,'POST',{...sale,acceptGift:true,giftChallenge:updated.data.giftChallenge});
   sale.giftConsent=proof.data.giftConsent;
  }
  const checkout=await f.call('/pos/checkout',f.emp,'POST',sale);
  assert.equal(checkout.status,201,JSON.stringify(checkout.data));
  assert.equal(checkout.data.total,1026000);
  assert.equal(checkout.data.lines.filter(l=>l.isPromotionGift).length,width===390?1:0);
  assert.equal((await f.call('/pos/checkout',f.emp,'POST',sale)).data.replayed,true);
  console.log(width,'OK');
 }
}finally{await browser.close();await f.client.close();}
