/** Local real router/DB, synthetic records, no production writes or external traffic. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {adjustmentFixture} from '../../tests/helpers/packing-adjustment-fixture.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const {scanTarget}=await import('../../trial-ui/packing-qr.js');
const crm='https://crm.minhlongonline.com';
for(const url of [crm+'/#/orders/abc',crm+'.fake.test/#/packing/id',crm+'/#/packing/../config','javascript:alert(1)','https://bachngankiengiang.mysapogo.com/admin/orders/123?redirect=out'])assert.equal(scanTarget(url,crm),null);
const f=await adjustmentFixture();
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
 const type=path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.png')?'image/png':'text/html';res.writeHead(200,{'content-type':type}).end(bytes);
}catch{res.writeHead(404).end('Fixture resource unavailable');}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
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
  const {salesOrders,deliveries,packingSlips,packingSlipLines}=await import('../../src/modules/sales/schema.ts');
  const {eq}=await import('drizzle-orm');
  if(!seeded){
    seeded=true;
    const at=new Date().toISOString();
    await f.db.insert(packingSlips).values({id:'second-slip',slipNo:'DG-SECOND',orderId:'adjust-order',status:'sent',createdBy:'emp',createdAt:at,updatedAt:at});
    await f.db.insert(packingSlipLines).values({id:'second-line',slipId:'second-slip',orderLineId:'adjust-line',sku:'PACK-ADJUST',name:'Hàng mẫu',unit:'Bộ',qty:10});
    await f.db.insert(deliveries).values({id:'trip',orderId:'adjust-order',deliveryNo:'GH-test',plannedDate:'2030-01-02',createdBy:'emp',createdAt:at,updatedAt:at});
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
    for(const orientation of ['portrait','landscape']){
      await dlg.locator('[data-orient]').selectOption(orientation);
      await page.evaluate(()=>window.printed=0);
      await dlg.locator('[data-print]').click();
      await page.waitForFunction(()=>window.printed===2);
      const pdf=await page.pdf({preferCSSPageSize:true,printBackground:true});
      const box=pdf.toString('latin1').match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)/);
      assert.ok(box);
      const [w,h]=box.slice(1).map(Number);
      assert.ok(Math.abs(w-(orientation==='portrait'?595:842))<2 && Math.abs(h-(orientation==='portrait'?842:595))<2);
    }
  } else {
    const sources=await imgs.evaluateAll(nodes=>nodes.map(i=>i.src));
    await dlg.locator('[data-x]').first().click();
    await f.db.update(salesOrders).set({sapoOrderId:null}).where(eq(salesOrders.id,'adjust-order'));
    await page.reload();
    await page.locator('[data-slip-print="packing"]:visible').first().click();
    await dlg.waitFor();
    assert.equal(await imgs.count(),1);
    assert.match(await dlg.innerText(),/Chưa có liên kết Sapo/);
    await dlg.locator('[data-x]').first().click();
    for(const [index,url] of codes.entries()){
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
      },sources[index]);
      const reached=index?page.waitForRequest(url):page.waitForURL(url);
      await page.locator('[data-home-scan]').click();
      await reached;
      if(!index)await page.locator('[data-slip-print="packing"]').first().waitFor();
    }
  }
  assert.deepEqual(errors,[]);console.log('PASS',width,codes);await context.close();
 }
}finally{await browser.close();server.close();await f.client.close();}
