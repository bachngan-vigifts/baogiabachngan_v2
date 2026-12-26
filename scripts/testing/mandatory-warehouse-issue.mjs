/** Real Chromium DOM/mobile regression using the actual packing renderer and handlers; all APIs mocked. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const source=await readFile(new URL('../../trial-ui/app.js',import.meta.url),'utf8');
const renderer=source.slice(source.indexOf('let slipDraft = null'),source.indexOf('/** Kho dự kiến xuất của đơn CRM'));
assert.ok(renderer.includes('async function openPacking'));
const html=`<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<section id="view-packing"><div class="editor-head"></div><div id="packing-title"></div><div id="breadcrumb"></div><div id="packing-status"></div><a id="packing-back"></a><div id="packing-actions"></div><main id="packing-body"></main></section>
<script>
const $=s=>document.querySelector(s),$$=(s,root=document)=>[...root.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const PACK_STATUS={},pill=()=>'',kg=String,fmtNum=String,fmtDate=String,duePill=String;
const orderReference=o=>({label:'Đơn',number:o.orderNo}),docHref=()=>'',isWarehouse=()=>true,KHO_HOME='#/packing';
const toast=()=>{},tasksView=()=>({badge(){}});
const state={packingSession:new AbortController()};window.posts=[];let done=false;
const api=async(path,method,body)=>{
 if(path==='/stock-warehouses')return {warehouses:[{id:'vig',name:'KHO VIGIFTS'},{id:'other',name:'Kho khác'}]};
 if(method==='POST'){
   posts.push({path,body:structuredClone(body)});
   if(window.holdConfirmation)await new Promise(resolve=>window.finishConfirmation=resolve);
   done=true;
   return {ok:true};
 }
 if(path==='/packing/mock')return {slip:{id:'mock',slipNo:'DG_TEST',source:new URLSearchParams(location.search).get('source'),sourceLabel:'Nguồn bổ sung',status:done?'packed':'sent',totalQty:32},
  order:{id:'order',orderNo:'DH_TEST',customerName:'Khách thử'},lines:[{id:'a',name:'Bộ trà',sku:'00123',qty:29,unit:'Bộ'},{id:'b',name:'Bộ trà',sku:'00123',qty:3,unit:'Bộ'}],photos:[],canConfirm:!done};
 throw Error('Unexpected mock API: '+path);
};
${renderer}
const delays = new Map();
const compressImage = async file => {
 if(file.name.startsWith('slow')) await new Promise(resolve=>delays.set(file.name,resolve));
 if(file.name==='error')throw new Error('Không đọc được ảnh');
 return 'data:image/jpeg;base64,'+btoa(file.name);
};
location.hash='#/packing/mock';openPacking('mock').then(()=>window.ready=true);
</script>`;
const server=createServer((_req,res)=>{res.setHeader('Content-Type','text/html;charset=utf-8');res.end(html);}).listen(0,'127.0.0.1');
await new Promise(resolve=>server.once('listening',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
try{
 for(const width of [390,1280])for(const source of ['warehouse','supplier','agent','store','other']){
  const context=await browser.newContext({viewport:{width,height:844}});
  await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/?source='+source);await page.waitForFunction(()=>window.ready);
  const fields=page.locator('.pick-count');
  assert.equal(await fields.first().inputValue(),'');
  await fields.first().fill('29');
  await fields.last().fill('3');
  const upload = (...names)=>page.locator('#slip-photo-input').setInputFiles(names.map(name=>({name,mimeType:'image/jpeg',buffer:Buffer.from(name)})));
  const release = name=>page.evaluate(name=>delays.get(name)(),name);
  const photos = page.locator('#slip-photo-preview img');
  if(source==='warehouse'){
    await upload('slow-old');
    await page.evaluate(()=>openPacking('mock'));
    await release('slow-old');
    assert.equal(await photos.count(),0);
    await fields.first().fill('29');
    await fields.last().fill('3');
    await upload('slow-swap');
    await upload('new');
    await release('slow-swap');
    assert.equal(await photos.count(),1);
    assert.equal(await photos.first().getAttribute('src'),'data:image/jpeg;base64,bmV3');
    await page.locator('[data-photo-del]').click();
    await upload('ok','error');
    assert.equal(await photos.count(),0);
  }
  await upload('final');
  assert.equal(await page.locator('#slip-confirm-wh').count(),1,source);
  assert.equal(await page.locator('#slip-confirm').isDisabled(),true,'photo/counts alone cannot bypass warehouse');
  await page.locator('#slip-confirm-wh').selectOption('vig');
  const dates=page.locator('.carton-date'),btn=page.locator('#slip-confirm');
  assert.ok(await btn.isDisabled());
  await dates.first().fill('2024-02-29');
  await dates.last().fill('2025-01-02');
  await page.fill('#packing-date','2025-01-03');
  await page.fill('#carton-total','4');
  await page.check('#carton-count-ok');
  assert.ok(await btn.isDisabled());
  await page.check('#carton-date-ok');
  await dates.last().fill('2025-01-01');
  assert.ok(!await page.isChecked('#carton-date-ok'));
  await page.check('#carton-date-ok');
  await page.fill('#carton-total','1.5');
  assert.ok(!await page.isChecked('#carton-count-ok'));
  await page.check('#carton-count-ok');
  assert.ok(await btn.isDisabled());
  await page.fill('#carton-total','4');
  await page.check('#carton-count-ok');
  assert.equal(await page.locator('#slip-confirm').isEnabled(),true);assert.match(await page.locator('#slip-confirm').textContent(),/Xác nhận xuất kho/);
  if(source==='warehouse'){
    await upload('slow-extra');
    assert.ok(await page.locator('#slip-confirm').isDisabled());
    await page.locator('[data-photo-del]').click();
    await release('slow-extra');
    assert.equal(await photos.count(),0);
    await upload('final');
  }
  for (const [value,message] of [['28','Thiếu 1'],['30','Dư 1'],['',''],['1e2','Nhập số hợp lệ']]) {
    await fields.first().fill(value);
    assert.equal(await page.locator('#pick-status-0').textContent(),message);
    assert.ok(await page.locator('#slip-confirm').isDisabled());
  }
  await fields.first().fill('29');
  assert.ok(!await page.isChecked('#carton-count-ok'));
  await page.check('#carton-count-ok');
  if(source==='warehouse')await page.evaluate(()=>window.holdConfirmation=true);
  await page.locator('#slip-confirm').click();await page.waitForFunction(()=>window.posts.length===1);
  const [post]=await page.evaluate(()=>window.posts);assert.equal(post.path,'/packing/mock/confirm');assert.equal(post.body.warehouseId,'vig');assert.deepEqual(post.body.photos,['data:image/jpeg;base64,ZmluYWw=']);assert.deepEqual(post.body.pickedCounts,{a:29,b:3});
  assert.deepEqual(post.body.cartonCheck,{total:4,packingDate:'2025-01-03',countConfirmed:true,dateConfirmed:true,printedDates:{a:'2024-02-29',b:'2025-01-01'}});
  if(source==='warehouse'){
    assert.ok(await page.locator('#slip-photo-input').isDisabled());
    await page.evaluate(()=>openPacking('mock'));
    assert.equal(await page.inputValue('#carton-total'),'');
    assert.equal(await dates.first().inputValue(),'');
    assert.ok(!await page.isChecked('#carton-date-ok'));
    await upload('next');
    await fields.first().fill('12');
    await page.evaluate(()=>window.finishConfirmation());
    assert.equal(await fields.first().inputValue(),'12');
    assert.equal(await photos.first().getAttribute('src'),'data:image/jpeg;base64,bmV4dA==');
    assert.equal(await page.evaluate(()=>posts.length),1);
  }
  assert.deepEqual(errors,[]);console.log(JSON.stringify({width,source,warehouseRequired:true,confirmWarehouse:post.body.warehouseId}));
  await context.close();
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
