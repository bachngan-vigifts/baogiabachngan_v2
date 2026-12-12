// Real Chromium, fake CRM and map only. No requests to Lalamove or production.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || '/opt/codex/cua_node/lib/node_modules/playwright/index.mjs');
const base = resolve('trial-ui');
const server = createServer(async (req,res) => {
 try { const file = resolve(base, '.' + new URL(req.url,'http://local').pathname); if (!file.startsWith(base+'/')) throw Error();
 const data = await readFile(file); res.setHeader('Content-Type', extname(file)==='.js'?'text/javascript':extname(file)==='.css'?'text/css; charset=utf-8':'text/html; charset=utf-8'); res.end(data);
 } catch { res.end('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"></head><body></body></html>'); }
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try {
 for (const env of ['sandbox','production']) for (const viewport of [{width:1440,height:900},{width:390,height:844}]) {
  const page=await browser.newPage({viewport});
  await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  await page.goto(origin);
  await page.evaluate(async(testEnv)=>{
   localStorage.setItem('trips.llmStart','Kho thử'); localStorage.setItem('trips.llmService','OBSOLETE');
   window.calls=[]; window.saved=0; window.booked=0; window.failBook=true;
   window.alerts=[]; window.confirm=()=>true;
   window.L={map:()=>{throw Error('fake map offline');}};
   const {openLalamove}=await import('/lalamove-book.js');
   const quote={total:100000,env:testEnv,breakdown:{base:100000}};
   window.modal=openLalamove(window.opts={title:'Đặt xe Lalamove',kind:{delivery:'Giao khách'},planDate:'2026-12-11',
    getStops:()=>[{kind:'delivery',refId:'D1',title:'Khách thử',docNo:'DG1',address:'Điểm giao thử',phone:'0901234567'}],
    esc:x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),money:n=>n.toLocaleString('vi-VN')+' đ',toast:m=>window.alerts.push(m),
    ensureTrip:async()=>{window.saved++; return {id:'T1',tripNo:'CX1'};}, onBooked:()=>window.booked++,
    api:async(path,method,body)=>{
     window.calls.push({path,body});
     if(path==='/delivery-trips/lalamove')return {enabled:true,env:testEnv,services:[{key:'VAN',name:'Xe van',description:'500 kg',specials:[]},{key:'BIKE',name:'Xe máy',description:'',specials:[]}]};
     if(path==='/delivery-trips/places')return {places:[]};
     if(path.endsWith('/locate')&&window.deferLocate)await new Promise(r=>window.releaseLocate=r);
     if(path.endsWith('/locate'))return {points:[{ref:'start',address:body.start,lat:'10.77',lng:'106.70',precision:'exact'},{ref:'delivery:D1',address:'Điểm giao thử',lat:'10.78',lng:'106.71',precision:'exact'}]};
     if(path.endsWith('/prices'))return {prices:[{serviceType:'VAN',total:100000},{serviceType:'BIKE',total:50000}]};
     if(path.endsWith('/quote')){if(window.deferQuote)await new Promise(r=>window.releaseQuote=r);return {...quote,total:body.serviceType==='BIKE'?50000:100000};}
     if(path.endsWith('/book')){await new Promise(r=>setTimeout(r,200)); if(window.failBook){window.failBook=false;throw Error('Giá vừa đổi');}return {booking:quote};}
     return {suggestions:[]};
    }});
  },env);
  const next=page.locator('[data-next]');
  await next.waitFor(); await page.waitForFunction(()=>!document.querySelector('[data-next]').disabled);
  assert.equal(await page.locator('[name="llb-car"]:checked').inputValue(),'VAN');
  await page.evaluate(()=>{window.deferLocate=true;});
  await page.locator('[data-retry]').click();await page.waitForFunction(()=>!!window.releaseLocate);
  await page.locator('[data-ref="start"] [data-addr]').fill('Địa chỉ giả mới');
  await page.evaluate(()=>{window.deferLocate=false;window.releaseLocate();});
  assert.equal(await next.isDisabled(),true,'stale locate must not restore quote or coordinates');
  await page.locator('[data-retry]').click();await page.waitForFunction(()=>!document.querySelector('[data-next]').disabled);
  const locate=await page.evaluate(()=>window.calls.filter(c=>c.path.endsWith('/locate')).at(-1).body);
  assert.equal(locate.start,'Địa chỉ giả mới');assert.ok(!locate.points.start,'old coordinates must not be sent for edited address');
  await next.click(); await page.locator('[data-sname]').fill('Người gửi thử'); await page.locator('[data-sphone]').fill('0911111111');
  await page.locator('[data-rname]').fill('Người nhận đã sửa');
  await page.locator('[data-back]').click(); await next.click();
  assert.equal(await page.locator('[data-rname]').inputValue(),'Người nhận đã sửa');
  await page.locator('[data-back]').click();
  await page.evaluate(()=>{window.deferQuote=true;});
  await page.locator('.llb-car > label').filter({hasText:'Xe máy'}).click();
  await page.waitForFunction(()=>!!window.releaseQuote);
  await page.locator('.llb-car > label').filter({hasText:'Xe van'}).click();
  await page.evaluate(()=>{window.deferQuote=false;window.releaseQuote();});
  assert.equal(await next.isDisabled(),true,'old quote cannot enable booking during debounce');
  await page.waitForFunction(()=>!document.querySelector('[data-next]').disabled);
  assert.match(await page.locator('[data-total]').innerText(),/100.000/);
  await next.click();
  await next.click(); await page.waitForFunction(()=>window.alerts.includes('Giá vừa đổi'));
  await page.waitForFunction(()=>!document.querySelector('[data-next]').disabled);
  await next.click(); await page.waitForFunction(()=>window.booked===1);
  assert.equal(await page.evaluate(()=>window.saved),1,'retry must reuse persisted trip');
  const payload=await page.evaluate(()=>window.calls.filter(c=>c.path.endsWith('/book')).at(-1).body);
  assert.equal(payload.points['delivery:D1'].name,'Người nhận đã sửa');assert.equal(payload.expectedTotal,100000);
  assert.equal(await page.locator('dialog.llb').count(),0);
  // Exercise the actual #/trips entry: select stop, create trip, open Lalamove, book.
  await page.evaluate(async()=>{
   const {initDeliveryTrips}=await import('/delivery-trips.js');
   const root=document.createElement('main');document.body.append(root);
   const stop={...window.opts.getStops()[0],date:'2026-12-11',window:{from:'2026-12-09',to:'2026-12-11'},area:{label:'Hồ Chí Minh'}};
   window.entryCalls=[];
   const api=async(path,method,body)=>{
    window.entryCalls.push({path,method,body});
    if(path.startsWith('/delivery-trips?'))return {stops:[stop],trips:[],suggestions:[]};
    if(path==='/shipping-carriers')return {carriers:[]};
    if(path==='/delivery-trips/lalamove/intents'&&method==='POST')return {id:'I2',env:body.expectedEnv,state:'prepared'};
    if(path==='/delivery-trips/lalamove/intents')return {intents:[{id:'UNKN',env:'production',state:'unknown',quotationId:'Q_TEST',guidance:'Không đặt lại; đối chiếu Lalamove.'}]};
    if(path==='/delivery-trips'&&method==='POST')throw Error('No operational trip before confirmed production result');
    return window.opts.api(path,method,body);
   };
   const board=initDeliveryTrips({...window.opts,api,root});await board.show();
  });
  assert.match(await page.locator('[data-intents]').innerText(),/Q_TEST/);
  await page.locator('[data-intent-refresh="UNKN"]').click();
  assert.equal(await page.locator('[data-tip]').count(),0);
  await page.locator('[data-pick]').check();await page.locator('[data-new]').click();
  await page.locator('[data-llm-open]').click();
  await page.waitForFunction(()=>!document.querySelector('.llb [data-next]').disabled);
  await page.screenshot({path:`/tmp/lalamove-${viewport.width}.png`});
  const bounds=await page.locator('.llb [data-next]').boundingBox();assert.ok(bounds.y+bounds.height<=viewport.height+1,'booking action stays in viewport');
  await page.locator('.llb [data-next]').click();await page.locator('[data-sname]').fill('Kho thử');await page.locator('[data-sphone]').fill('0911111111');
  await page.locator('.llb [data-next]').click();await page.waitForFunction(()=>!document.querySelector('.llb'));
  const entry=await page.evaluate(()=>window.entryCalls);
  assert.equal(entry.filter(c=>c.path==='/delivery-trips'&&c.method==='POST').length,0);
  assert.equal(entry.filter(c=>c.path==='/delivery-trips/lalamove/intents/I2/book').length,1);
  assert.equal(entry.find(c=>c.path==='/delivery-trips/lalamove/intents'&&c.method==='POST').body.plan.cost,0);
  await page.close(); console.log(`PASS trips entry / direct booking / retry / contacts ${viewport.width}px ${env}`);
 }
} finally {await browser.close();server.close();}
