// Isolated PGlite fixtures only. Save/reopen/approve never touch production.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {eq} from 'drizzle-orm';
import {setupEarly} from '../../tests/helpers/purchase-early-fixture.ts';
import {products,pricePolicies,productPrices,productMovements} from '../../src/modules/catalog/schema.ts';
import {incomingShipments,incomingShipmentLines,supplierReceipts,supplierReceiptLines} from '../../src/modules/suppliers/schema.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const f=await setupEarly(),root=fileURLToPath(new URL('../../trial-ui/',import.meta.url));
await f.db.insert(products).values({sku:'LINK-DEMO',name:'Nồi Ceres kiểm thử',brand:'Healthycook',unit:'Cái',taxable:true,taxOut:8,updatedAt:new Date().toISOString()});
await f.db.insert(pricePolicies).values([{id:'demo-retail',name:'Giá bán lẻ'},{id:'demo-vat',name:'Giá lẻ +VAT'}]);
await f.db.insert(productPrices).values([{sku:'LINK-DEMO',policyId:'demo-retail',price:1000000},{sku:'LINK-DEMO',policyId:'demo-vat',price:1080000}]);
await f.db.update(incomingShipments).set({approvalStatus:'pending',submittedAt:new Date().toISOString()}).where(eq(incomingShipments.id,'a1'));
await f.db.update(incomingShipmentLines).set({sku:'LINK-DEMO',name:'Nồi Ceres kiểm thử',quantity:1,price:null,purchaseDiscount:null,taxRate:null}).where(eq(incomingShipmentLines.id,'line-a1'));
await f.db.update(incomingShipmentLines).set({sku:'LINK-DEMO',unit:'Cái',price:1000000,purchaseDiscount:58,printFee:0}).where(eq(incomingShipmentLines.id,'line-b1'));
await f.db.insert(supplierReceipts).values({id:'review-receipt',receiptNo:'REVIEW',shipmentId:'b1',receivedDate:'2026-12-01',receivedBy:'mgr',clientKey:'review',createdAt:'2026-12-01'});
await f.db.insert(supplierReceiptLines).values({receiptId:'review-receipt',lineId:'line-b1',sku:'LINK-DEMO',goodQty:1});
await f.db.insert(productMovements).values({id:'review-cost',refKey:'receipt:review-receipt:line-b1',sku:'LINK-DEMO',unit:'Cái',kind:'purchase',qty:1,unitPrice:420000,occurredAt:'2026-12-01',recordedAt:'2026-12-01'});
const user=(await f.call('/me',f.cookies.mgr)).data.user,writes=[];
const server=createServer(async(req,res)=>{try{
  const u=new URL(req.url,'http://localhost'),path=u.pathname;
  if(path.startsWith('/api/staff/')){
    if(req.method!=='GET'&&!/^\/api\/staff\/purchase-orders\/a1\/(prices|approve)$/.test(path)){res.writeHead(409,{'content-type':'application/json'}).end(JSON.stringify({error:'Unexpected fixture write'}));return;}
    let body; if(req.method!=='GET'){let raw='';for await(const chunk of req)raw+=chunk;body=JSON.parse(raw);writes.push(path);}
    const bearer=req.headers.authorization?.replace(/^Bearer /,'')||'';
    const r=await f.call(path.slice('/api/staff'.length)+u.search,bearer?'__Host-bn-session='+bearer:'',req.method,body);
    res.writeHead(r.status,{'content-type':'application/json'}).end(JSON.stringify(r.data));return;
  }
  let data=await readFile(root+(path==='/'?'index.html':path));
  if(path==='/'||path==='/index.html')data=Buffer.from(data.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));
  res.setHeader('content-type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.ttf')?'font/ttf':'text/html');res.end(data);
}catch(e){res.writeHead(500).end(e.message);}}).listen(0,'127.0.0.1');
await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
const dir=process.env.PURCHASE_PRICE_SCREENSHOT_DIR||'/workspace/artifacts/purchase-price-prefill';await mkdir(dir,{recursive:true});
try{
  for(const width of [1280,430])for(const scenario of ['rounded','fallback','unit-mismatch','print-fee','saved-ck','unknown-vat','late-ck']){
    const noList=!['rounded','unknown-vat'].includes(scenario);
    await f.db.delete(productPrices).where(eq(productPrices.sku,'LINK-DEMO'));
    if(!noList)await f.db.insert(productPrices).values({sku:'LINK-DEMO',policyId:'demo-vat',price:799000});
    await f.db.update(products).set({taxOut:scenario==='unknown-vat'?null:8,taxIn:8}).where(eq(products.sku,'LINK-DEMO'));
    await f.db.update(incomingShipmentLines).set({unit:scenario==='unit-mismatch'?'Thùng':'Cái',printFee:scenario==='print-fee'?10000:0}).where(eq(incomingShipmentLines.id,'line-b1'));
    await f.db.update(incomingShipments).set({approvalStatus:'pending',submittedAt:new Date().toISOString()}).where(eq(incomingShipments.id,'a1'));
    await f.db.update(incomingShipmentLines).set({price:null,purchaseDiscount:scenario==='saved-ck'?58:0,taxRate:8}).where(eq(incomingShipmentLines.id,'line-a1'));
    const expected=scenario==='rounded'?'739815':scenario==='fallback'?'420000':'';
    const context=await browser.newContext({viewport:{width,height:900}});
    await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
    await context.addInitScript(({token,user})=>{
      localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));
      localStorage.setItem('bn-price-policy','demo-retail');
    },{token:f.cookies.mgr.split('=')[1],user});
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    let releaseCatalog;
    if(scenario==='late-ck')await page.route('**/api/staff/products?skus=*',async r=>{await new Promise(resolve=>{releaseCatalog=resolve;});await r.continue();},{times:1});
    await page.goto(origin+'/#/purchases/a1');
    const approve=page.getByRole('button',{name:'Duyệt giá',exact:true,includeHidden:true});await approve.waitFor({state:'attached'});
    if(!await approve.isVisible())await approve.evaluate(n=>n.closest('[popover]')?.showPopover());await approve.click();
    const dialog=page.locator('.pur-drawer').filter({hasText:'Manager duyệt đơn'});
    if(scenario==='late-ck'){await dialog.locator('tbody input').nth(1).fill('10');const n=writes.length;await dialog.getByRole('button',{name:'Lưu giá nhập',exact:true}).click();await dialog.getByText('Đang kiểm tra nguồn giá, vui lòng chờ rồi lưu hoặc duyệt.',{exact:true}).waitFor();assert.equal(writes.length,n);while(!releaseCatalog)await new Promise(r=>setTimeout(r,10));releaseCatalog();}
    await dialog.getByText(/Mặc định giá niêm yết chưa VAT/).waitFor();
    assert.equal(await dialog.locator('input.pur-money').inputValue(),expected);
    const fields=dialog.locator('tbody input');
    assert.equal(await fields.nth(1).inputValue(),scenario==='saved-ck'?'58':scenario==='late-ck'?'10':'0');assert.equal(await fields.nth(2).inputValue(),'8');
    await dialog.getByText(/Giá mua là đơn giá trước CK/).waitFor();
    const assertBlocked=async()=>{
      const n=writes.length;
      await dialog.getByRole('button',{name:'Lưu giá nhập',exact:true}).click();
      await dialog.getByText('Giá nhập gợi ý đã trừ CK. Nhập giá trước CK trước khi lưu hoặc duyệt.',{exact:true}).waitFor();
      await dialog.getByRole('button',{name:'Duyệt đơn',exact:true}).click();
      assert.equal(writes.length,n);
    };
    if(['fallback','saved-ck','late-ck'].includes(scenario)){
      if(scenario==='fallback'){
        assert.equal(await dialog.getByRole('button',{name:'Dùng CK mua 25% cho LINK-DEMO'}).isDisabled(),true);
        await fields.nth(1).fill('10');
      }
      await assertBlocked();
    }
    if(scenario==='fallback'){
      await fields.nth(1).fill('0');assert.equal(await fields.nth(0).inputValue(),'420000');
      const zeroSaved=page.waitForResponse(r=>r.url().endsWith('/prices')&&r.request().method()==='POST');
      await dialog.getByRole('button',{name:'Lưu giá nhập',exact:true}).click();assert.equal((await zeroSaved).status(),200);
      await page.reload();await approve.waitFor({state:'attached'});
      if(!await approve.isVisible())await approve.evaluate(n=>n.closest('[popover]')?.showPopover());await approve.click();
      await fields.nth(1).fill('10');await assertBlocked();
      await fields.nth(1).fill('0');assert.equal(await fields.nth(0).inputValue(),'420000');
    }
    const manualPrice=scenario==='rounded'?739815:900000, manualCk=scenario==='rounded'?58:10;
    const expectedTotal=scenario==='rounded'?335580.084:874800;
    await fields.nth(0).fill(String(manualPrice));await fields.nth(1).fill(String(manualCk));
    const saved=page.waitForResponse(r=>r.url().endsWith('/prices')&&r.request().method()==='POST');
    await dialog.getByRole('button',{name:'Lưu giá nhập',exact:true}).click();
    const response=await saved;assert.equal(response.status(),200);
    const payload=response.request().postDataJSON();assert.equal(payload.lines[0].price,manualPrice);assert.equal(payload.lines[0].purchaseDiscount,manualCk);
    await page.reload();await approve.waitFor({state:'attached'});
    if(!await approve.isVisible())await approve.evaluate(n=>n.closest('[popover]')?.showPopover());await approve.click();
    await dialog.getByText(/Mặc định giá niêm yết chưa VAT/).waitFor();assert.equal(await dialog.locator('input.pur-money').inputValue(),String(manualPrice));assert.equal(await dialog.locator('tbody input').nth(1).inputValue(),String(manualCk));
    const footer=dialog.getByRole('button',{name:'Lưu giá nhập',exact:true});await footer.scrollIntoViewIfNeeded();
    const box=await footer.boundingBox();assert(box&&box.x>=0&&box.x+box.width<=width&&box.y+box.height<=900);
    await page.screenshot({path:dir+'/purchase-price-'+width+'.png'});
    const confirmed=page.waitForResponse(r=>r.url().endsWith('/approve')&&r.request().method()==='POST');
    await dialog.getByRole('button',{name:'Duyệt đơn',exact:true}).click();assert.equal((await confirmed).status(),200);
    const final=await f.call('/purchase-orders/a1',f.cookies.mgr);assert.equal(final.data.totals.total,expectedTotal);
    assert.deepEqual(errors,[]);await context.close();console.log(JSON.stringify({width,scenario,expected,manualSaveReopenApprove:true,total:expectedTotal}));
  }
  assert.equal(writes.length,30);
}finally{await browser.close();server.close();await f.client.close();}
