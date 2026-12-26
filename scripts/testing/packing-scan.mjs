/** Quét mã bước Lấy hàng (#/packing/<id>): router/DB thật trong bộ nhớ, dữ liệu giả, không gọi dịch vụ ngoài. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile, mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {adjustmentFixture} from '../../tests/helpers/packing-adjustment-fixture.ts';
import {packingSlips,packingSlipLines} from '../../src/modules/sales/schema.ts';
import {productBarcodes} from '../../src/modules/catalog/schema.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const shots=process.env.PACKING_SCAN_SHOTS||'';
const f=await adjustmentFixture(),at=new Date().toISOString();
await f.db.insert(packingSlips).values({id:'scan-slip',slipNo:'DG-SCAN',orderId:'adjust-order',status:'sent',totalQty:3,createdBy:'emp',createdAt:at,updatedAt:at,sentBy:'emp',sentAt:at,revision:1});
await f.db.insert(packingSlipLines).values({id:'scan-line',slipId:'scan-slip',orderLineId:'adjust-line',sku:'PACK-ADJUST',name:'Sản phẩm kiểm thử điều chỉnh',unit:'Bộ',qty:3});
await f.db.insert(productBarcodes).values({barcode:'8934567890128',sku:'PACK-ADJUST'});
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url));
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
 const type=path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.png')?'image/png':path.endsWith('.svg')?'image/svg+xml':'text/html';res.writeHead(200,{'content-type':type}).end(bytes);
}catch{res.writeHead(404).end('Fixture resource unavailable');}}).listen(Number(process.env.PACKING_SCAN_TEST_PORT||45731),'127.0.0.1');
await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
// Ảnh PNG 1×1 hợp lệ cho bước chụp ảnh.
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64');
if(shots)await mkdir(shots,{recursive:true});
try{
 const cookie=f.kho,user=(await f.call('/me',cookie)).data.user,token=cookie.split('=')[1];
 for(const width of [390,1440]){
  const context=await browser.newContext({viewport:{width,height:width<500?844:900},deviceScaleFactor:shots?2:1,isMobile:width<500,hasTouch:width<500,locale:'vi-VN',timezoneId:'Asia/Ho_Chi_Minh'});
  await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await context.addInitScript(({user,token})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{user,token});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(10000);
  let sent=null;
  await page.route('**/api/staff/packing/scan-slip/confirm',async r=>{sent=r.request().postDataJSON();await r.fulfill({status:409,contentType:'application/json',body:JSON.stringify({error:'Kiểm thử: dừng trước khi ghi.'})});});
  await page.goto(origin+'/#/packing/scan-slip');
  const count=page.locator('.pick-count'),code=page.locator('#pick-scan-code'),live=page.locator('#pick-scan-live');
  await count.waitFor();
  assert.equal(await page.locator('[data-pick-scan-camera]').count(),1,'Nút Quét mã có trên bước Lấy hàng');
  const box=await page.locator('[data-pick-scan-camera]').boundingBox();assert.ok(box.height>=44,'Nút Quét mã cao ≥44px');
  assert.ok((await code.boundingBox()).height>=(width<851?44:42),'Ô nhập mã đúng chiều cao chuẩn (44px mobile)');
  assert.equal(await code.evaluate(e=>getComputedStyle(e).fontSize),'16px');
  if(shots&&width===390)await page.screenshot({path:shots+'/01-truoc-390.png'});
  // Lần đầu quét EAN (mã vạch từ API), rồi SKU chữ thường / có khoảng trắng; máy quét gõ Enter.
  await code.fill('8934567890128');await code.press('Enter');
  assert.equal(await count.inputValue(),'1','Quét EAN cộng vào dòng');
  for(const raw of ['pack-adjust',' PACK- ADJUST ']){await code.fill(raw);await code.press('Enter');}
  assert.equal(await count.inputValue(),'3');
  assert.match(await live.textContent(),/3\/3/);
  assert.ok(await page.locator('.pick-row.picked').count()===1,'Dòng đủ được đánh dấu như khi gõ tay');
  assert.ok(await page.locator('.pick-row.pick-flash').count()===1,'Dòng vừa cộng được nhấn nổi bật');
  assert.match(await page.textContent('#pick-progress'),/1\/1/);
  if(shots&&width===390){await page.locator('.pick-row').scrollIntoViewIfNeeded();await page.screenshot({path:shots+'/02-sau-quet-390.png'});}
  await page.waitForTimeout(1100);assert.equal(await page.locator('.pick-row.pick-flash').count(),0,'Hết nổi bật sau ~1s');
  await code.fill('PACK-ADJUST');await code.press('Enter');
  assert.equal(await count.inputValue(),'3','Không vượt số cần lấy');
  assert.match(await live.textContent(),/^Đã đủ Sản phẩm kiểm thử điều chỉnh \(3\/3\)$/);
  await code.fill('8938505974194');await code.press('Enter');
  assert.equal(await live.textContent(),'Mã 8938505974194 không có trong phiếu');
  assert.equal(await count.inputValue(),'3');
  assert.ok(await page.locator('.toast.err',{hasText:'không có trong phiếu'}).count()>=1);
  if(shots&&width===390){await code.scrollIntoViewIfNeeded();await page.screenshot({path:shots+'/03-ma-la-390.png'});}
  // Camera: mở hộp quét, Esc đóng (dùng chung dialog-history).
  await page.locator('[data-pick-scan-camera]').click();
  await page.locator('dialog.pick-scan-dialog[open]').waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>!document.querySelector('dialog.pick-scan-dialog'));
  // Gửi đúng SL trong ô lên /confirm.
  await page.locator('#slip-photo-input').setInputFiles({name:'a.png',mimeType:'image/png',buffer:png});
  await page.waitForFunction(()=>document.querySelector('#slip-photo-preview img'));
  const wh=page.locator('#slip-confirm-wh');if(await wh.isEnabled()&&!(await wh.inputValue()))await wh.selectOption('adjust-wh');
  await page.fill('.carton-date','2025-01-01');
  await page.fill('#packing-date','2025-01-02');
  await page.fill('#carton-total','1');
  await page.check('#carton-count-ok');
  await page.check('#carton-date-ok');
  await page.locator('#slip-confirm').click();
  await page.waitForFunction(()=>true);await page.waitForTimeout(500);
  assert.ok(sent,'Đã gửi /confirm');assert.deepEqual(sent.pickedCounts,{'scan-line':3});
  const sw=await page.evaluate(()=>document.documentElement.scrollWidth);assert.ok(sw<=width,'Không cuộn ngang');
  assert.deepEqual(errors,[]);
  console.log('packing-scan',width,'ok');
  await context.close();
 }
}finally{await browser.close();server.close();await f.client.close();}
