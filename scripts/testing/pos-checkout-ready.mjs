/** Chromium → local CRM router → synthetic PGlite. All external requests blocked. */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { setup } from "../../tests/helpers/pos-fixture.ts";
import { postMoves } from "../../src/modules/inventory/api/ledger.ts";
import { eq } from "drizzle-orm";
import { salesOrders, customerPayments } from "../../src/modules/sales/schema.ts";
import { products, productPrices } from "../../src/modules/catalog/schema.ts";
import { posRegisters } from "../../src/modules/sales/pos-schema.ts";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
if (process.env.TEST_PG_URL) throw Error('Run only with the isolated PGlite fixture');
const f = await setup();
await f.db.update(posRegisters).set({name:'CỬA HÀNG LOCKNLOCK CẦN THƠ'}).where(eq(posRegisters.id,f.registerId));
await f.open(f.mgr);
await f.db.update(products).set({name:'Chén cơm 11.2cm Jas Lys — bộ sưu tập gốm sứ hoa văn dành cho khách hàng doanh nghiệp, màu trắng ngà',unit:'Cái'}).where(eq(products.sku,'00123'));
await f.db.update(productPrices).set({price:20000}).where(eq(productPrices.sku,'00123'));
await f.db.transaction((tx) => postMoves(tx, "mgr", [{ sku: "00123", warehouseId: "pos-wh", qty: 200, kind: "opening", refType: "opening", refId: "workspace-stock" }]));
const user = (await f.call("/me", f.mgr)).data.user;
const root = process.env.POS_UI_ROOT || fileURLToPath(new URL("../../trial-ui/", import.meta.url)), calls = [], qrResults = [];
const html = `<!doctype html><html class="app-shell"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/pos.css"><link rel="stylesheet" href="/typography.css"><link rel="stylesheet" href="/mobile-actions.css"><script type="module" src="/mobile-actions-init.js"><\/script><button id="approval-launcher" class="approval-launcher" aria-label="Cần duyệt: 42 việc">42</button><div class="workspace"><main class="main"><section id="view-pos"></section></main></div><script type="module">
import {initPos} from '/pos.js';location.hash='#/pos';window.notices=[];window.confirmCount=0;window.printCount=0;window.printedBills=[];new MutationObserver(list=>{for(const m of list)for(const n of m.addedNodes)if(n.tagName==='IFRAME')n.contentWindow.print=()=>{window.printCount++;window.printedBills.push({text:n.contentDocument.body.textContent,qr:n.contentDocument.querySelector('.qr-pay img')?.src||''});n.contentWindow.dispatchEvent(new n.contentWindow.Event('afterprint'));};}).observe(document.body,{childList:true});
const api=async(path,method='GET',body)=>{const r=await fetch('/api'+path,{method,headers:{'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)}),data=await r.json();if(!r.ok)throw Object.assign(Error(data.error),{status:r.status});return data;};
window.pos=initPos({api,root:document.querySelector('#view-pos'),user:()=>(${JSON.stringify(user)}),toast:(message)=>window.notices.push(message),confirmBox:async()=>{window.confirmCount++;return window.confirmAnswer!==false;},go:hash=>location.hash=hash});await pos.load();window.ready=true;
<\/script>`;
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, "http://localhost"), path = u.pathname;
    if (path.startsWith("/api/")) {
      let body;
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      if (chunks.length) body = JSON.parse(Buffer.concat(chunks).toString());
      calls.push({ path: path.slice(4), method: req.method, body });
      if(path==='/api/pos/ghn/locations'){res.setHeader('content-type','application/json');res.end(JSON.stringify({locations:[{id:body.districtId?'3':body.provinceId?'2':'1',name:body.districtId?'Phường kiểm thử':body.provinceId?'Quận kiểm thử':'Cần Thơ'}]}));return;}
      if (path === '/api/pos/preview') await new Promise(resolve=>setTimeout(resolve,350));
      if (path === "/api/pos/catalog"  && u.searchParams.get("q")) await new Promise((r2) => setTimeout(r2, u.searchParams.get("q") === "00123" ? 350 : 100));
      const r = await f.call(path.slice(4) + u.search, f.mgr, req.method, body);
      if (path === "/api/pos/qr" && r.status === 200) qrResults.push(r.data);
      res.writeHead(r.status, { "content-type": "application/json" }).end(JSON.stringify(r.data));
      return;
    }
    if (path === "/barcode-camera.js") {
      res.setHeader("content-type", "text/javascript");
      res.end("export async function startBarcodeCamera(video,onCode){window.cameraCode=onCode;return {stop(){}};}");
      return;
    }
    if (path.includes('..')) throw Error('Invalid path');
    res.setHeader("content-type", path.endsWith(".js") ? "text/javascript" : path.endsWith(".css") ? "text/css" : path.endsWith(".ttf") ? "font/ttf" : "text/html");
    res.end(path === "/" ? html : await readFile(root + path));
  } catch (e) {
    res.writeHead(500).end(e.message);
  }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const origin = "http://127.0.0.1:" + server.address().port, browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium", args: ["--no-sandbox"] });
try {
 for(const [index,width] of [1366,390].entries())for(const mode of ['cash','transfer']){
  const context=await browser.newContext({viewport:{width,height:width===390?844:1000},locale:'vi-VN'});
  await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.request().url().startsWith('https://img.vietqr.io/')?r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="white"/><path d="M15 15h55v55H15zm115 0h55v55h-55zM15 130h55v55H15z" fill="#123"/><text x="82" y="112" font-size="20">TEST</text></svg>'}):r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  try{
   page.setDefaultTimeout(14000);await page.goto(origin);await page.waitForFunction(()=>window.ready);
   const checkoutCount=()=>calls.filter(c=>c.path==='/pos/checkout').length;
   const before=checkoutCount();
   const input=page.getByRole('searchbox',{name:'Tìm hoặc quét sản phẩm'});await input.fill('00123');await input.press('Enter');
   await page.waitForFunction(()=>document.querySelector('.pos-qty input'));
   const qty=page.locator('.pos-qty input').first();await qty.fill(String(4+index));await qty.dispatchEvent('change');
   await page.locator('.pos-customer-trigger').click();await page.locator('.pos-customer-option').filter({hasText:'Nguyễn Khách kiểm thử'}).click();
   if(mode==='cash'){
     // Hold real preview responses until the next edit or the next successful response.
     const ready=()=>page.waitForFunction(()=>!document.querySelector('.pos-cash-quick button, .pos-open-payment').disabled);
     const blocked=async()=>assert.equal(await page.evaluate(()=>document.querySelector('.pos-cash-quick button, .pos-open-payment').disabled &&
       [...document.querySelectorAll('.pos-cash-quick button')].every(b=>b.disabled)),true);
     await ready();
     if(width>850)await page.getByRole('button',{name:'Đủ tiền'}).click();
     const held=[];
     await page.route('**/api/pos/preview',async route=>{
       const response=await route.fetch().catch(e=>{if(!page.isClosed())throw e;});
       held.push({route,response});
     });
     async function edit(n){
       const arrived=page.waitForRequest(r=>r.url().endsWith('/api/pos/preview')&&r.postDataJSON().rows[0].qty===n);
       await qty.fill(String(n));await arrived;
     }
     async function take(){
       for(let i=0;i<200&&!held.length;i++)await page.waitForTimeout(25);
       assert.ok(held.length);return held.shift();
     }
     const flush=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
     await edit(2);const first=await take();
     await qty.fill('3');
     await first.route.fulfill({response:first.response});await flush();
     const staleEnabled = await page.evaluate(()=>!document.querySelector('.pos-cash-quick button, .pos-open-payment').disabled);
     const second=await take();assert.equal(staleEnabled,false,'an obsolete price enabled checkout during debounce');
     await edit(6);const third=await take();
     await third.route.fulfill({response:third.response});await ready();
     await second.route.fulfill({response:second.response});await flush();
     if(width>850){
       const cash=page.getByRole('button',{name:'Đủ tiền'});
       assert.equal(await cash.getAttribute('data-amount'),String((await third.response.json()).total));
       assert.equal(await page.locator('.pos-tender input').inputValue(),'');
     }
     await edit(4+index);const failed=await take();
     await failed.route.fulfill({status:503,json:{error:'Lỗi tính giá thử nghiệm'}});
     const retry=page.locator('.pos-price-error button');await retry.waitFor({timeout:3000});
     await blocked();assert.equal(checkoutCount(),before);
     assert.doesNotMatch(await page.locator('#view-pos').innerText(),/Đang tính…/);
     await page.unroute('**/api/pos/preview');await retry.click();await ready();
     assert.equal(await retry.count(),0);assert.equal(checkoutCount(),before);
     console.log('OK',width,'preview race + 503 + retry');
   }
   if(width===390){await page.waitForFunction(()=>!document.querySelector('.pos-open-payment').disabled);await page.locator('.pos-open-payment').click();}

   const host=page.locator(width>850?'.pos-checkout':'.pos-payment-modal');
   await host.locator('[data-method='+mode+']').click();
   const pay=host.locator('.pos-payment-footer .primary');
   if(mode==='cash'){
     await host.getByRole('button',{name:'Đủ tiền'}).click();
   }else{
     const reply=page.waitForResponse(r=>r.url().endsWith('/api/pos/qr')&&r.request().method()==='POST');
     await host.locator('.pos-create-qr').click();await reply;
     await page.locator('.pos-qr-modal:visible').waitFor();
     assert.ok(await pay.isDisabled());
     if(width===390){
       await page.locator('.pos-qr-modal:visible .pos-modal-close').click();
       await host.locator('.pos-create-qr').click();
       await page.locator('.pos-qr-modal:visible').waitFor();
     }
     await f.sepayPay(qrResults.at(-1));
     await page.locator('.pos-qr-modal:visible').waitFor({state:'hidden'});
   }
   assert.equal(checkoutCount(),before,'SePay confirmation alone must not submit a sale');
   const [res]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/pos/checkout')),pay.click()]);const data=await res.json();assert.equal(res.status(),201,data.error);
   await page.locator('.pos-saved-modal').waitFor();
   const orders=await f.db.select().from(salesOrders).where(eq(salesOrders.id,data.id));
   const receipts=await f.db.select().from(customerPayments).where(eq(customerPayments.orderId,data.id));
   assert.equal(orders.length,1);assert.equal(receipts.length,1);assert.equal(receipts[0].method,mode);assert.deepEqual(errors,[]);
   assert.equal(checkoutCount(),before+1);
   if(mode==='transfer')assert.equal(orders[0].posPaymentRequestId,qrResults.at(-1).id);
   console.log('OK',width,mode);
  }catch(e){console.log(errors,await page.evaluate(()=>window.notices));throw e;}finally{await context.close()}
 }
}finally{await browser.close();await new Promise(r=>server.close(r));await f.client.close();}
