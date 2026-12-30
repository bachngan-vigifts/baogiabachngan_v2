// Open the real packing route with local UI assets. All requests, including confirmation, are intercepted.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=new URL('../../trial-ui/',import.meta.url);
const out=process.env.PACKING_EVIDENCE;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
const origin='http://packing.test', day=d=>'2026-12-'+d;
try {
 for(const width of [390,1280,320])for(const mode of ['short','full','common','manager']){
  const kho=mode!=='manager',short=mode==='short';
  const page=await browser.newPage({viewport:{width,height:844},hasTouch:width<850,locale:'vi-VN',serviceWorkers:'block'});
  const errors=[],posts=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)});
  page.setDefaultTimeout(5000);
  const user=kho?{id:'kho',role:'employee',positionId:'warehouse',position:'Kho',permissions:['page.packing']}:{id:'mgr',role:'manager'};
  await page.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin)return route.abort();
   if(!u.pathname.startsWith('/api/staff/')){
    const file=new URL(u.pathname.slice(1)||'index.html',root);
    if(!file.href.startsWith(root.href))return route.abort();
    if(file.pathname.endsWith('/index.html'))return route.fulfill({contentType:'text/html; charset=utf-8',body:(await readFile(file,'utf8')).replace('<head>','<head><meta name="bn-api" content="/api/staff">')});
    return route.fulfill({path:fileURLToPath(file)}).catch(()=>route.abort());
   }
   const path=u.pathname.slice('/api/staff'.length);
   const json=data=>route.fulfill({json:data,headers:{'server-timing':'region;desc="ap-northeast-2"','content-type':'application/json'}});
   if(path==='/packing/short/confirm'&&req.method()==='POST'){
    posts.push(req.postDataJSON());
    return json({ok:true});
   }
   if(path==='/packing/short'){
    const saved=posts[0],qty=saved?.pickedCounts||{s0:2,s1:3};
    return json({slip:{id:'short',slipNo:'DG-TEST-05',status:saved?'packed':'sent',revision:1,source:'warehouse',sourceLabel:'Kho',totalQty:qty.s0+qty.s1},
     order:{id:'order',orderNo:'DH-TEST',customerName:'Khách thử nghiệm'},canConfirm:!saved,photos:[],fixedIssueWarehouse:{id:'adjust-wh',name:'Kho thử nghiệm'},
     lines:Object.entries(qty).map(([id,qty])=>({id,qty,sku:'PACK-ADJUST',name:'Bộ trà',unit:'Bộ'})),cartonCheck:saved?.cartonCheck});
   }
   return json({user:{...user,name:'Kiểm thử',email:'tester@example.invalid'},total:0,all:0,members:[],positions:[],orders:[],quotes:[],customers:[],tasks:[],counts:{total:0},products:[],items:[],warehouses:[],notifications:[],deliveries:[],inventory:[],policies:[]});
  });
  await page.addInitScript(()=>localStorage.setItem('bn-v2-session','fixture'));
  await page.clock.setFixedTime(new Date('2026-12-27T03:00:00Z'));
  await page.goto(origin+'/#/packing/short');
  const loc=s=>page.locator(s),dates=loc('.carton-date'),counts=loc('.pick-count'),pack=loc('#packing-date'),total=loc('#carton-total');
  const countOK=loc('#carton-count-ok'),dateOK=loc('#carton-date-ok'),confirm=loc('#slip-confirm');
  const shot=async name=>{if(out&&mode!=='common')await page.screenshot({path:out+'/'+mode+'-'+width+'-'+name+'.png',fullPage:true})};
  const check=async(c,d)=>assert.deepEqual([await countOK.isChecked(),await dateOK.isChecked()],[c,d]);
  const values=async(a,b)=>assert.deepEqual(await dates.evaluateAll(els=>els.map(e=>e.value)),[day(a),day(b)]);
  await dates.last().waitFor();
  assert.equal(await loc('.kho-compact').count(),kho?1:0);
  assert.equal(await loc('[data-pick-full]').count(),kho?2:0);
  assert.equal(await loc('#carton-all-ok').count(),0);
  for(const el of [dates.first(),dates.last(),countOK,dateOK,pack])assert.ok(await el.isVisible());
  await pack.fill(day(26));
  assert.deepEqual(await dates.evaluateAll(els=>els.map(e=>e.value)),['','']);
  if(kho)for(const b of await loc('[data-pick-full]').all())await b.click();
  else {await counts.first().fill('2');await counts.last().fill('3')}
  await dates.first().fill(day(24));
  await loc('[data-carton-same]').click();
  await values(24,24);
  await total.fill('2');
  await countOK.check();await dateOK.check();
  await dates.last().fill(day(25));await check(true,false);
  await loc('[data-carton-same]').click();await values(24,25);
  await dateOK.check();await pack.fill(day(23));await check(true,false);await values(24,25);
  await pack.fill(day(26));await values(24,25);
  if(mode==='common'){await dates.last().fill('');await loc('[data-carton-same]').click();await values(24,24)}
  await dateOK.check();await total.fill('1');await check(false,true);await total.fill('2');await countOK.check();
  if(kho){
   if(short){
    await loc('[data-pick-short]').last().click();await counts.last().fill('1');
   }else{
    await loc('[data-pick-full]').last().click();await loc('[data-pick-full]').last().click();
   }
  }else{await counts.last().fill('1');assert.match(await loc('.pick-actual small').last().innerText(),/Thiếu 2/);await counts.last().fill('3')}
  await check(false,true);
  const photo=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=120;c.height=80;const ctx=c.getContext('2d');ctx.fillStyle='#e9cb9d';ctx.fillRect(0,0,120,80);ctx.fillStyle='#35250d';ctx.fillText('DG-TEST-05',26,40);return c.toDataURL('image/jpeg').split(',')[1]});
  await loc('#slip-photo-input').setInputFiles({name:'fixture.jpg',mimeType:'image/jpeg',buffer:Buffer.from(photo,'base64')});
  await loc('#slip-photo-preview img').waitFor();
  assert.ok(await confirm.isDisabled());
  await check(false,true);
  await dateOK.uncheck();await check(false,false);
  await countOK.check();await check(true,false);assert.ok(await confirm.isDisabled());
  await dateOK.check();await check(true,true);
  await countOK.uncheck();await check(false,true);assert.ok(await confirm.isDisabled());
  await countOK.check();
  const lastDate=await dates.last().inputValue();
  await dates.last().fill('');await check(true,false);
  await dateOK.check();await check(true,true);assert.ok(await confirm.isDisabled());
  await dates.last().fill(lastDate);await check(true,false);
  await pack.fill('');await dateOK.check();assert.ok(await confirm.isDisabled());
  assert.equal(posts.length,0);
  await pack.fill(day(26));await check(true,false);
  await dateOK.check();
  if(!kho){
   await counts.last().fill('1');await countOK.check();assert.ok(await confirm.isDisabled());
   await counts.last().fill('3');await check(false,true);await countOK.check();
  }
  await confirm.waitFor();
  assert.equal((await confirm.innerText()).includes('đóng thiếu'),short);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(out&&mode!=='common'){
   await loc('#toasts .toast').last().waitFor({state:'hidden'});
   await loc('.slip-lines-card').evaluate(e=>e.scrollIntoView({block:'start',behavior:'instant'}));await shot('lines');
   await loc('.carton-check').evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));await shot('input');
  }
  await confirm.click();
  await loc('.slip-checked').waitFor();
  assert.equal(posts.length,1);
  const {photos,...payload}=posts[0];
  assert.equal(photos.length,1);
  assert.equal(payload.shortConfirm,short?true:undefined);
  assert.equal(payload.warehouseId,'adjust-wh');
  assert.deepEqual(payload.pickedCounts,{s0:2,s1:short?1:3});
  assert.deepEqual(payload.cartonCheck,{total:2,packingDate:day(26),printedDates:{s0:day(24),s1:day(mode==='common'?24:25)},countConfirmed:true,dateConfirmed:true});
  await page.reload();await loc('.slip-checked').waitFor();
  assert.match(await loc('.slip-checked').innerText(),/26\/12\/2026/);
  const rows=loc('#packing-body tbody tr');
  assert.ok((await rows.first().innerText()).includes('24/12/2026'));
  assert.ok((await rows.last().innerText()).includes(mode==='common'?'24/12/2026':'25/12/2026'));
  assert.equal(posts.length,1);assert.deepEqual(errors,[]);
  await shot('reopen');
  if(out)await writeFile(out+'/'+mode+'-'+width+'.json',JSON.stringify({width,mode,payload,photoCount:photos.length},null,2));
  console.log('PASS',width,mode);await page.close();
 }
}finally{await browser.close()}
