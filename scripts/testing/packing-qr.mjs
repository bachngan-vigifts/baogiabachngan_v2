/** Local real router/DB, synthetic records, no production writes or external traffic. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {adjustmentFixture} from '../../tests/helpers/packing-adjustment-fixture.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const {scanTarget}=await import('../../trial-ui/packing-qr.js');
const crm='https://crm.minhlongonline.com';
for(const url of [crm+'/#/orders/abc?deliverySlip=trip&redirect=evil',crm+'.fake.test/#/orders/abc?deliverySlip=trip',crm+'/#/orders/abc',crm+'.fake.test/#/packing/id',crm+'/#/packing/../config','javascript:alert(1)','https://bachngankiengiang.mysapogo.com/admin/orders/123?redirect=out'])assert.equal(scanTarget(url,crm),null);
const f=await adjustmentFixture();
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url));
// Use a repeatable QR payload for ZXing. Override the port for parallel labs.
const port=Number(process.env.PACKING_QR_TEST_PORT||45723);
const server=createServer(async(req,res)=>{try{
 const u=new URL(req.url,'http://localhost');
 if(u.pathname.startsWith('/api/staff/')){
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const token=req.headers.authorization?.replace(/^Bearer /,'')||'';
  const r=await f.call(u.pathname.slice('/api/staff'.length)+u.search,token?'__Host-bn-session='+token:'',req.method,chunks.length?JSON.parse(Buffer.concat(chunks).toString()):undefined);
  res.writeHead(r.status,{'content-type':'application/json'}).end(JSON.stringify(r.data));return;
 }
 const path=u.pathname==='/'?'/index.html':u.pathname;let bytes=await readFile(root+path);
 if(path.endsWith('.html'))bytes=Buffer.from(bytes.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));
 const type=path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.png')?'image/png':'text/html';res.writeHead(200,{'content-type':type}).end(bytes);
}catch{res.writeHead(404).end('Fixture resource unavailable');}}).listen(port,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
try{
 const defaultBase='https://bachngankiengiang.mysapogo.com/admin';
 const alternate='https://fixture-store.mysapogo.com/admin';
 assert.equal((await f.call('/packing-qr-config','')).status,401);
 f.env.sapoAdminBase='https://user:secret@invalid.example/admin';
 assert.equal((await f.call('/packing-qr-config',f.mgr)).data.sapoBase,null);
 let seeded=false;
 for(const base of [undefined, alternate+'/'])for(const width of [1440,390]){
  f.env.sapoAdminBase=base;
  const expected=base?alternate:defaultBase;
  const prefix=expected+'/orders/';
  assert.deepEqual((await f.call('/packing-qr-config',f.kho)).data,{sapoBase:expected});
  assert.equal(scanTarget((base?defaultBase:alternate)+'/orders/123',crm,prefix),null);
  assert.equal(scanTarget(prefix+'123',crm,null),null);
  for(const tail of ['123?next=x','123#x','123/../2','abc','123/',''])assert.equal(scanTarget(prefix+tail,crm,prefix),null);
  const cookie=f.mgr;
  const user=(await f.call('/me',cookie)).data.user,token=cookie.split('=')[1],context=await browser.newContext({viewport:{width,height:1000},locale:'vi-VN',timezoneId:'Asia/Ho_Chi_Minh'});
  await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());await context.addInitScript(({user,token})=>{for(const storage of [localStorage,sessionStorage])for(const key of Object.keys(storage))if(key.startsWith('bn-pc:'))storage.removeItem(key);localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{user,token});
  // Install before the app wraps print() to release its busy indicator.
  await context.addInitScript(()=>{window.print=()=>{window.printed=document.querySelectorAll('#print-sheet .packing-code img').length}});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(10000);
  const sapo=prefix+'123456789';
  const {salesOrders,deliveries,deliveryLines,packingSlips,packingSlipLines}=await import('../../src/modules/sales/schema.ts');
  const {eq}=await import('drizzle-orm');
  const source = fields => f.db.update(packingSlips).set(fields).where(eq(packingSlips.id,'adjust-slip'));
  const status = value => f.db.update(deliveries).set({status:value}).where(eq(deliveries.id,'trip-two'));
  if(!seeded){
    seeded=true;
    const at=new Date().toISOString();
    await f.db.insert(packingSlips).values({id:'second-slip',slipNo:'DG-SECOND',orderId:'adjust-order',status:'sent',createdBy:'emp',createdAt:at,updatedAt:at});
    await f.db.insert(packingSlipLines).values({id:'second-line',slipId:'second-slip',orderLineId:'adjust-line',sku:'PACK-ADJUST',name:'Hàng mẫu',unit:'Bộ',qty:10});
    await f.db.insert(deliveries).values({id:'trip',orderId:'adjust-order',deliveryNo:'GH-test',plannedDate:'2030-01-02',createdBy:'emp',createdAt:at,updatedAt:at});
    await f.db.insert(deliveries).values({id:'trip-two',orderId:'adjust-order',deliveryNo:'GH-2',plannedDate:'2030-01-03',createdBy:'emp',createdAt:at,updatedAt:at});
    await f.db.insert(deliveryLines).values([{deliveryId:'trip',orderLineId:'adjust-line',qty:3},{deliveryId:'trip-two',orderLineId:'adjust-line',qty:7}]);
  }
  if(width===1440){
    await f.db.update(salesOrders).set({sapoOrderId:'123456789'}).where(eq(salesOrders.id,'adjust-order'));
    assert.equal((await f.call('/packing/adjust-slip',f.kho)).data.order.sapoOrderUrl,undefined);
  }
  await page.goto(origin+(width===1440?'/#/orders/adjust-order':'/#/packing/adjust-slip'));
  await page.locator(width===1440?'[data-pack-print-for="adjust-order"]:visible':'[data-slip-print="packing"]:visible').first().click();
  const dlg=page.locator('.order-print-dialog[open]');
  await dlg.waitFor();
  const imgs=dlg.locator('.packing-code img');
  const checkDelivery=async root=>{
    const slip=root.locator('.delivery-slip');
    await slip.waitFor({state:'attached'});
    assert.equal(await slip.locator('.packing-code,.packing-heading').count(),0);
    assert.deepEqual(await slip.locator('.ddh-delivery-sign b').allTextContents(),[
      'ĐẠI DIỆN BÊN NHẬN','ĐẠI DIỆN BÊN GIAO','NHÂN VIÊN PHỤ TRÁCH','NHÂN VIÊN XUẤT KHO']);
  };
  const codes=await imgs.evaluateAll(async nodes=>Promise.all(nodes.map(async img=>{
    await img.decode();
    return (await new ZXingBrowser.BrowserQRCodeReader().decodeFromImageElement(img)).getText();
  })));
  assert.deepEqual(codes,[origin+'/#/packing/adjust-slip',sapo]);
  if(width===1440){
    await dlg.locator('[data-choice]').selectOption('second-slip');
    assert.equal(await imgs.first().evaluate(async img=>{
      await img.decode();
      return (await new ZXingBrowser.BrowserQRCodeReader().decodeFromImageElement(img)).getText();
    }),origin+'/#/packing/second-slip');
    await dlg.locator('[data-choice]').selectOption('');
    assert.equal(await imgs.count(),1);
    await dlg.locator('[data-choice]').selectOption('adjust-slip');
    assert.equal(await imgs.count(),2);
    const checkPdf=async(delivery=false)=> {
      for(const orientation of ['portrait','landscape']){
        await dlg.locator('[data-orient]').selectOption(orientation);
        await page.evaluate(()=>window.printed=-1);
        await dlg.locator('[data-print]').click();
        await page.waitForFunction(()=>window.printed>=0);
        assert.equal(await page.evaluate(()=>window.printed),delivery?0:2);
        if(delivery)await checkDelivery(page.locator('#print-sheet'));
        const pdf=await page.pdf({preferCSSPageSize:true,printBackground:true});
        const box=pdf.toString('latin1').match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)/);
        assert.ok(box);
        const [w,h]=box.slice(1).map(Number);
        assert.ok(Math.abs(w-(orientation==='portrait'?595:842))<2 && Math.abs(h-(orientation==='portrait'?842:595))<2);
      }
    };
    await checkPdf();
    await dlg.locator('[data-x]').first().click();
    await page.locator('[data-ship-print-for="adjust-order"]:visible').first().click();
    await dlg.waitFor();
    for(const id of ['trip','trip-two']){
      await dlg.locator('[data-choice]').selectOption(id);
      await checkDelivery(dlg);
    }
    await checkPdf(true);
    await dlg.locator('[data-choice]').selectOption('');
    await dlg.locator('.delivery-slip').waitFor();
    await checkDelivery(dlg);
  } else {
    const sources=await imgs.evaluateAll(nodes=>nodes.map(i=>i.src));
    await dlg.locator('[data-x]').first().click();
    await page.locator('[data-slip-print="delivery"]:visible').first().click();
    await dlg.waitFor();
    await checkDelivery(dlg);
    // Previously printed delivery codes must still scan.
    const [tripImage,warehouseImage]=await page.evaluate(async()=>{
      const {qrImage}=await import('/qr-image.js');
      const writer=new ZXingBrowser.BrowserQRCodeSvgWriter();
      return ['orders/adjust-order?deliverySlip=trip-two','packing/adjust-slip?deliverySlip=1']
        .map(path=>qrImage(writer,location.origin+'/#/'+path));
    });
    await dlg.locator('[data-x]').first().click();
    await f.db.update(salesOrders).set({sapoOrderId:null}).where(eq(salesOrders.id,'adjust-order'));
    await page.reload();
    await page.locator('[data-slip-print="packing"]:visible').first().click();
    await dlg.waitFor();
    assert.equal(await imgs.count(),1);
    assert.match(await dlg.innerText(),/Chưa có liên kết Sapo/);
    await dlg.locator('[data-x]').first().click();
    const scans=[
      [sources[0],codes[0]],
      [tripImage,origin+'/#/orders/adjust-order?deliverySlip=trip-two','GH-2'],
      [tripImage,origin+'/#/orders/adjust-order?deliverySlip=trip-two','cancelled'],
      [warehouseImage,origin+'/#/packing/adjust-slip?deliverySlip=1','DG-ADJUST'],
      [warehouseImage,origin+'/#/packing/adjust-slip?deliverySlip=1','source-cancelled'],
      [sources[1],sapo]
    ];
    for(const [image,url,number] of scans){
      await page.goto(origin+'/#/home');
      await page.locator('[data-home-scan]').waitFor();
      await page.evaluate(async src=>{
        const img=new Image();img.src=src;await img.decode();
        const canvas=document.createElement('canvas');canvas.width=canvas.height=480;
        const draw=()=>canvas.getContext('2d').drawImage(img,0,0,480,480);
        window.BarcodeDetector=undefined;
        navigator.mediaDevices.getUserMedia=()=>{
          const stream=canvas.captureStream(12);
          const timer=setInterval(()=>stream.active?draw():clearInterval(timer),80);
          return stream;
        };
      },image);
      if(number==='source-cancelled')await source({status:'cancelled'});
      if(number==='cancelled')await status('cancelled');
      const reached=url===sapo?page.waitForRequest(url):page.waitForURL(url);
      await page.locator('[data-home-scan]').click();
      await reached;
      if(number==='source-cancelled'){
        await page.locator('.toast.err').filter({hasText:'DG-ADJUST đã hủy'}).waitFor();
        assert.equal(await dlg.count(),0);
        await source({status:'packed'});
      } else if(number==='cancelled'){
        await page.locator('.toast.err').filter({hasText:'GH-2 đã hủy'}).waitFor();
        assert.equal(await dlg.count(),0);
        await status('planned');
      } else if(number){
        await dlg.waitFor();
        assert.equal(await dlg.locator('.ddh-info b').first().innerText(),number);
        if(number==='GH-2')assert.equal(await dlg.locator('tbody tr').first().locator('td').nth(6).innerText(),'7');
        await checkDelivery(dlg);
        await dlg.locator('[data-x]').first().click();
      } else if(url!==sapo)await page.locator('[data-slip-print="packing"]').first().waitFor();
    }
  }
  // Real delivery route, stale manual selection, then cancel while decoding the print banner.
  const url=origin+'/#/orders/adjust-order?deliverySlip=';
  await page.goto(origin+'/');
  await status('cancelled');
  await page.goto(url+'trip-two');
  await page.locator('.toast.err').filter({hasText:'GH-2 đã hủy'}).first().waitFor();
  assert.equal(await dlg.count(),0);
  await status('in_transit');
  await page.goto(url+'trip');
  const choice=dlg.locator('[data-choice]'),print=dlg.locator('[data-print]');
  await choice.waitFor();
  await status('cancelled');
  await choice.selectOption('trip-two');
  const blocked=async()=>{
    await dlg.locator('[data-sheet]').filter({hasText:'GH-2 đã hủy'}).waitFor();
    assert.equal(await choice.inputValue(),'trip-two');
    assert.equal(await imgs.count(),0);
    assert.equal(await print.isDisabled(),true);
    assert.equal(await page.locator('#print-sheet .packing-code img').count(),0);
  };
  await blocked();
  for(const value of ['in_transit','delivered']){
    await status(value);
    await choice.selectOption('trip');
    await checkDelivery(dlg);
    await choice.selectOption('trip-two');
    await checkDelivery(dlg);
    assert.equal(await dlg.locator('.ddh-info b').first().innerText(),'GH-2');
    await page.evaluate(()=>window.printed=-1);
    await print.click();
    await page.waitForFunction(()=>window.printed===0);
  }
  // A previously printed delivery must not remain printable after cancellation.
  await status('cancelled');
  await choice.selectOption('trip-two');
  await blocked();
  await status('in_transit');
  await choice.selectOption('trip-two');
  await checkDelivery(dlg);
  await page.evaluate(()=>{
    window.printed=-1;
    const proto=HTMLImageElement.prototype,decode=proto.decode;
    proto.decode=async function(){
      await decode.call(this);
      if(this.classList.contains('slip-letterhead')){
        proto.decode=decode;
        await new Promise(resolve=>window.resumeBanner=resolve);
      }
    };
  });
  await print.click();
  await page.waitForFunction(()=>!!window.resumeBanner);
  await status('cancelled');
  await page.evaluate(()=>window.resumeBanner());
  await blocked();
  assert.equal(await page.evaluate(()=>window.printed),-1);
  await status('planned');
  const reopen=async combined=>{
    await dlg.locator('[data-x]').first().click();
    await page.goto(url+'trip-two');
    await choice.waitFor();
    assert.equal(await choice.inputValue(),'trip-two');
    if(combined){
      await choice.selectOption('');
      await dlg.locator('.delivery-slip').waitFor();
    }
    await page.evaluate(()=>window.printed=-1);
  };
  const rejectPrint=async message=>{
    const selected=await choice.inputValue();
    await print.click();
    await dlg.locator('[data-sheet]').filter({hasText:message}).waitFor();
    assert.equal(await choice.inputValue(),selected);
    assert.equal(await imgs.count(),0);
    assert.equal(await print.isDisabled(),true);
    assert.equal(await page.locator('#print-sheet .delivery-slip').count(),0);
    assert.equal(await page.evaluate(()=>window.printed),-1);
  };
  const updateTrip=(id,fields)=>f.db.update(deliveries).set(fields).where(eq(deliveries.id,id));
  const quantity=qty=>f.db.update(deliveryLines).set({qty}).where(eq(deliveryLines.deliveryId,'trip-two'));
  const changed='Hãy mở lại bản xem trước';
  // Navigate through a different hash to reopen the same trip.
  for(const combined of [false,true]){
    const open=async()=>{
      if(page.url()===url+'trip-two'){
        await dlg.locator('[data-x]').first().click();
        await page.goto(url+'trip');
        await choice.waitFor();
      }
      await reopen(combined);
    };
    await open();
    await updateTrip('trip-two',{carrier:'Nhà xe mới'});
    await rejectPrint(changed);
    await open();
    await quantity(6);
    await rejectPrint(changed);
    await quantity(7);
    await open();
    const path='**/api/staff/orders/adjust-order';
    await page.route(path,r=>r.fulfill({status:503,json:{error:'unavailable'}}));
    await rejectPrint('Không kiểm tra được dữ liệu giao hàng');
    await page.unroute(path);
    await open();
    await dlg.locator('[data-f="note"]').fill('Ghi chú nhập tay');
    await print.click();
    await page.waitForFunction(()=>window.printed>=0);
    assert.match(await page.locator('#print-sheet .ddh-note').textContent(),/Ghi chú nhập tay/);
    if(combined){
      await open();
      await updateTrip('trip',{status:'cancelled'});
      await rejectPrint(changed);
      // A fresh aggregate with one remaining active trip is still supported.
      await dlg.locator('[data-x]').first().click();
      await page.goto(origin+'/');
      await page.goto(url+'trip-two');
      await choice.selectOption('');
      await dlg.locator('.delivery-slip').waitFor();
      await page.evaluate(()=>window.printed=-1);
      await print.click();
      await page.waitForFunction(()=>window.printed>=0);
      await page.evaluate(()=>window.printed=-1);
      await status('cancelled');
      await rejectPrint('Tất cả chuyến giao đã hủy');
      await updateTrip('trip',{status:'planned'});
      await status('planned');
    }
    await updateTrip('trip-two',{carrier:''});
  }
  await dlg.locator('[data-x]').first().click();
  const packingUrl=origin+'/#/packing/adjust-slip',deliveryUrl=packingUrl+'?deliverySlip=1';
  const sourceButton=page.locator('[data-slip-print="delivery"]:visible').first();
  const openSource=async()=>{
    await page.goto(packingUrl);
    await sourceButton.waitFor();
    await sourceButton.click();
    await dlg.waitFor();
    assert.equal(await dlg.locator('.ddh-info b').first().innerText(),'DG-ADJUST');
    await page.evaluate(()=>window.printed=-1);
  };
  const sourceBlocked=async message=>{
    await dlg.locator('[data-sheet]').filter({hasText:message}).waitFor();
    assert.equal(await imgs.count(),0);
    assert.equal(await print.isDisabled(),true);
    assert.equal(await page.locator('#print-sheet .delivery-slip').count(),0);
    assert.equal(await page.evaluate(()=>window.printed),-1);
    await dlg.locator('[data-x]').first().click();
  };
  await openSource();
  await dlg.locator('[data-f="note"]').fill('Giao từ kho');
  await print.click();
  await page.waitForFunction(()=>window.printed===0);
  assert.match(await page.locator('#print-sheet .ddh-note').textContent(),/Giao từ kho/);
  await page.evaluate(()=>window.printed=-1);
  await source({carrierName:'Nhà xe khác'});
  await print.click();
  await sourceBlocked('DG-ADJUST đã thay đổi');
  await source({carrierName:''});
  await openSource();
  await f.db.update(packingSlipLines).set({qty:8}).where(eq(packingSlipLines.id,'adjust-slip-line'));
  await print.click();
  await sourceBlocked('DG-ADJUST đã thay đổi');
  await f.db.update(packingSlipLines).set({qty:10}).where(eq(packingSlipLines.id,'adjust-slip-line'));
  await openSource();
  await page.route('**/api/staff/packing/adjust-slip',r=>r.fulfill({status:503,json:{error:'unavailable'}}));
  await print.click();
  await sourceBlocked('Không kiểm tra được phiếu đóng gói nguồn');
  await page.unroute('**/api/staff/packing/adjust-slip');
  await openSource();
  await page.evaluate(()=>{
    const proto=HTMLImageElement.prototype,decode=proto.decode;
    proto.decode=async function(){
      await decode.call(this);
      if(this.classList.contains('slip-letterhead')){
        proto.decode=decode;
        await new Promise(resolve=>window.resumeSource=resolve);
      }
    };
  });
  await print.click();
  await page.waitForFunction(()=>!!window.resumeSource);
  await source({status:'cancelled'});
  await page.evaluate(()=>window.resumeSource());
  await sourceBlocked('DG-ADJUST đã hủy');
  // Reopen the exact old link in a fresh document, without a stale toast.
  await page.goto(origin+'/');
  await page.goto(deliveryUrl);
  const cancelled=page.locator('.toast.err').filter({hasText:'DG-ADJUST đã hủy'});
  await cancelled.first().waitFor();
  assert.equal(await dlg.count(),0);
  await source({status:'packed'});
  await page.goto(origin+'/');
  await page.goto(packingUrl);
  await sourceButton.waitFor();
  // Cancel between reading the source and rendering the delivery preview.
  await page.route('**/api/staff/packing/adjust-slip',async r=>{
    await source({status:'cancelled'});
    await r.continue();
  });
  await sourceButton.click();
  await cancelled.first().waitFor();
  assert.equal(await dlg.count(),0);
  await page.unroute('**/api/staff/packing/adjust-slip');
  await source({status:'packed'});
  console.log('PASS source guard',width,expected);
  assert.deepEqual(errors,[]);console.log('PASS',width,codes);await context.close();
 }
 const user=(await f.call('/me',f.mgr)).data.user;
 for(const scenario of ['scan401','print401','scanLogout','lateStream','switch','refresh','latePrint','lateConfig','refreshPrint','expireScan','expirePrint']){
   const context=await browser.newContext({viewport:{width:390,height:900},locale:'vi-VN'});
   const page=await context.newPage(), errors=[];
   page.on('pageerror',err=>errors.push(err.message));
   page.setDefaultTimeout(15000);
   const expired=scenario.startsWith('expire');
   const holdMe=expired||['switch','refresh','refreshPrint'].includes(scenario);
   const gate=Promise.withResolvers();
   await context.route('**/*',async r=>{
     const url=r.request().url();
     if(!url.startsWith(origin+'/'))return r.abort();
     if(url.endsWith('/logout'))return r.fulfill({json:{sessionToken:''}});
     if(url.endsWith('/me')&&holdMe){
       await gate.promise;
       if(expired)return r.fulfill({status:401,json:{error:'Hết phiên'}});
       return r.fulfill({json:{user:{...user,id:scenario==='switch'?'another-id':user.id,name:'Đã xác thực'}}});
     }
     if(url.endsWith('/packing-qr-config')){
       if(scenario.endsWith('401'))return r.fulfill({status:401,json:{error:'Hết phiên'}});
       if(scenario==='lateConfig'){await gate.promise;return r.fulfill({json:{sapoBase:defaultBase}});}
     }
     return r.continue();
   });
   await page.addInitScript(({token,user,scenario})=>{
     localStorage.setItem('bn-v2-session',token);
     localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));
     window.calls=0;window.prints=0;window.print=()=>window.prints++;
     window.BarcodeDetector=class {detect(){return []}};
     navigator.mediaDevices.getUserMedia=async()=>{
       window.calls++;
       const el=document.createElement('canvas');
       const stream=window.stream=el.captureStream(5);
       el.getContext('2d').fillRect(0,0,100,100);
       if(scenario==='lateStream')await new Promise(resolve=>window.releaseStream=resolve);
       return stream;
     };
   },{token:f.mgr.split('=')[1],user,scenario});
   const printing=['print401','latePrint','lateConfig','refreshPrint','expirePrint'].includes(scenario);
   await page.goto(origin+(printing?'/#/packing/adjust-slip':'/#/home'));
   const pending=page.waitForRequest('**/packing-qr-config');
   await page.locator(printing?'[data-slip-print="packing"]:visible':'[data-home-scan]').first().click();
   await pending;
   if(scenario==='latePrint'){
     await page.locator('.order-print-dialog[open]').waitFor();
     await page.evaluate(()=>{HTMLImageElement.prototype.decode=()=>new Promise(resolve=>window.releaseDecode=resolve)});
     await page.locator('.order-print-dialog [data-print]').click();
     await page.waitForFunction(()=>!!window.releaseDecode);
   }
   if(!printing && !scenario.endsWith('401'))await page.waitForFunction(()=>window.stream?.active);
   if(holdMe && printing)await page.locator('.order-print-dialog[open]').waitFor();
   if(holdMe)gate.resolve();
   if(holdMe && !expired){
     await page.waitForFunction(()=>document.querySelector('#user-name').textContent==='Đã xác thực');
     if(scenario==='refreshPrint'){
       await page.locator('.order-print-dialog [data-print]').click();
       await page.waitForFunction(()=>window.prints===1);
     }
     if(scenario==='refresh'){
       assert.equal(await page.evaluate(()=>window.stream.active&&!!document.querySelector('dialog[open] video')),true);
     }
   }
   if(!expired&&!scenario.endsWith('401')&&scenario!=='switch')await page.evaluate(()=>document.querySelector('#logout').click());
   if(scenario!=='switch')await page.locator('#auth').waitFor();
   if(scenario==='lateConfig'){
     const done=page.waitForResponse('**/packing-qr-config');gate.resolve();await done;
   }
   await page.evaluate(async()=>{
     window.releaseStream?.();window.releaseDecode?.();
     await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   });
   assert.equal(await page.locator('dialog[open] video,.order-print-dialog,#packing-body > *,#print-sheet > *').count(),0,scenario);
   assert.deepEqual(await page.evaluate(()=>[window.calls,!!window.stream?.active,window.prints]),[printing||scenario==='scan401'?0:1,false,scenario==='refreshPrint'?1:0],scenario);
   assert.deepEqual(errors,[]);
   console.log('PASS',scenario);
   await context.close();
 }
 const warehouse=(await f.call('/me',f.kho)).data.user;
 const staff={...user,role:'employee',positionId:'counter',position:'CHT Lock',dataScope:'department',departmentId:'store-a'};
 const cases=[
   ['scan',user,{...warehouse,id:user.id}],
   ['pendingScan',staff,{...staff,perms:staff.perms.filter(k=>k!=='page.packing')}],
   ['preview',staff,{...staff,position:'CHT Minh Long'}],
   ['pendingPrint',user,{...warehouse,id:user.id}],
   ['pendingConfig',staff,{...staff,dataScope:'own'}],
   ['preview',staff,{...staff,departmentId:'store-b'}],
   ['samePrint',staff,{...staff,perms:[...staff.perms].reverse()}],
   ['sameScan',staff,{...staff,perms:[...staff.perms].reverse()}],
 ];
 for(const [mode,before,after] of cases){
   const context=await browser.newContext({viewport:{width:390,height:900}});
   const page=await context.newPage(),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.setDefaultTimeout(15000);
   const verification=Promise.withResolvers(), config=Promise.withResolvers();
   const same=mode.startsWith('same'), scan=mode.toLowerCase().includes('scan');
   let verified=false;
   await context.route('**/*',async r=>{
     const url=r.request().url();
     if(!url.startsWith(origin+'/'))return r.abort();
     if(url.endsWith('/me')){
       await verification.promise;
       verified=true;
       return r.fulfill({json:{user:{...after,name:'Verified'}}});
     }
     if(verified&&!same&&url.endsWith('/packing/adjust-slip'))return r.fulfill({status:403,json:{error:'Không còn quyền'}});
     if(mode==='pendingConfig'&&url.endsWith('/packing-qr-config')){
       await config.promise;
       return r.fulfill({json:{sapoBase:defaultBase}});
     }
     return r.continue();
   });
   await page.addInitScript(({token,before,mode})=>{
     localStorage.setItem('bn-v2-session',token);
     localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user:before}));
     window.prints=0;window.print=()=>window.prints++;
     window.BarcodeDetector=class {detect(){return []}};
     navigator.mediaDevices.getUserMedia=async()=>{
       const el=document.createElement('canvas');
       const stream=window.stream=el.captureStream(5);
       el.getContext('2d').fillRect(0,0,100,100);
       if(mode==='pendingScan')await new Promise(resolve=>window.releaseStream=resolve);
       return stream;
     };
   },{token:f.mgr.split('=')[1],before,mode});
   await page.goto(origin+(scan?'/#/home':'/#/packing/adjust-slip'));
   const requested=page.waitForRequest('**/packing-qr-config');
   await page.locator(scan?'[data-home-scan]':'[data-slip-print="packing"]:visible').first().click();
   await requested;
   if(scan)await page.waitForFunction(()=>window.stream?.active);
   else if(mode!=='pendingConfig'){
     await page.locator('.order-print-dialog[open]').waitFor();
     if(mode==='pendingPrint'){
       await page.evaluate(()=>{HTMLImageElement.prototype.decode=()=>new Promise(resolve=>window.releaseDecode=resolve)});
       await page.locator('.order-print-dialog [data-print]').click();
       await page.waitForFunction(()=>!!window.releaseDecode && !!document.querySelector('#print-sheet .packing-code'));
     }
   }
   verification.resolve();
   await page.waitForFunction(()=>document.querySelector('#user-name').textContent==='Verified');
   if(mode==='pendingConfig'){
     const response=page.waitForResponse('**/packing-qr-config');
     config.resolve();await response;
   }
   await page.evaluate(async()=>{
     window.releaseStream?.();window.releaseDecode?.();
     await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   });
   if(same && !scan){
     await page.locator('.order-print-dialog [data-print]').click();
     await page.waitForFunction(()=>window.prints===1);
   }
   assert.deepEqual(await page.evaluate(()=>[
     !!document.querySelector('dialog[open] video,.order-print-dialog[open]'),
     !!window.stream?.active,window.prints,
     !!document.querySelector('#print-sheet .packing-code'),
     !!sessionStorage.getItem('bn-pc:/packing/adjust-slip')
   ]),[same,same&&scan,same&&!scan?1:0,same&&!scan,same&&!scan],mode);
   assert.deepEqual(errors,[]);
   console.log('PASS access',mode,after.position,after.dataScope,after.departmentId);
   await context.close();
 }
}finally{await browser.close();server.close();await f.client.close();}
