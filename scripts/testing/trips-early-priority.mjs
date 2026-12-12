// Local Chromium and fake CRM only: no carrier/geocoder/production requests.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'/opt/codex/cua_node/lib/node_modules/playwright/index.mjs');
const base=resolve('trial-ui');
const server=createServer(async(req,res)=>{
 try{const file=resolve(base,'.'+new URL(req.url,'http://local').pathname);if(!file.startsWith(base+'/'))throw Error();
 res.setHeader('Content-Type',extname(file)==='.js'?'text/javascript':extname(file)==='.css'?'text/css':'text/html');res.end(await readFile(file));}
 catch{res.end('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"></head><body><main id="view-trips"></main></body></html>');}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try{
 for(const width of [1440,390])for(const instant of ['2026-12-11T16:59:00Z','2026-12-11T17:01:00Z']){
  const page=await browser.newPage({viewport:{width,height:900},timezoneId:'UTC'}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  await page.clock.install({time:new Date(instant)});await page.goto(origin+'/#/trips');
  const today=instant.includes('16:59')?'2026-12-11':'2026-12-12';
  await page.evaluate(async(today)=>{
   window.calls=[];window.alerts=[];
   const add=n=>{const d=new Date(today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
   const stop=(id,n,kind='early_pickup')=>({kind,refId:id,date:n===null?'':add(n),createdAt:add(-6),docNo:id,title:'NCC giả',address:'Địa chỉ giả',phone:'',area:{label:n%2?'Khu A':'Khu B'},window:{from:add(-7),to:add(7)},route:''});
   window.rows=[...Array.from({length:9},(_,i)=>stop('E'+(i-4),i-4)).reverse(),stop('NO_DATE',null),stop('Xin hàng trước chỉ là tên',0,'supplier_order'),stop('DELIVERY',0,'delivery')];
   const {initDeliveryTrips}=await import('/delivery-trips.js');
   window.board=initDeliveryTrips({root:document.querySelector('main'),esc:v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),money:n=>String(n),toast:m=>window.alerts.push(m),api:async(path,method='GET',body)=>{
    window.calls.push({path,method,body});
    if(path==='/delivery-trips/lalamove')return {enabled:false};
    if(path==='/shipping-carriers')return {carriers:[]};
    if(path.startsWith('/delivery-trips?'))return {stops:window.rows,suggestions:[],trips:[]};
    throw Error('Unexpected fixture call '+path);
   }});await window.board.show();
  },today);
  const priority=page.locator('[data-priority]');
  assert.deepEqual(await priority.locator('[data-pick]').evaluateAll(es=>es.map(e=>e.dataset.pick)),Array.from({length:7},(_,i)=>'early_pickup:E'+(i-3)));
  assert.equal(await page.locator('[data-free] > :first-child').getAttribute('data-priority'),'');
  const all=await page.locator('[data-free] [data-pick]').evaluateAll(es=>es.map(e=>e.dataset.pick));assert.equal(all.length,12);assert.equal(new Set(all).size,12);
  assert.equal(await page.locator('.trip-area:not([data-priority]) [data-pick="early_pickup:E-4"]').count(),1);
  assert.equal(await page.locator('.trip-area:not([data-priority]) [data-pick="early_pickup:E4"]').count(),1);
  assert.equal(await page.locator('.trip-area:not([data-priority]) [data-pick="early_pickup:NO_DATE"]').count(),1);
  await page.locator('[data-pick="early_pickup:E0"]').check();
  await page.locator('[data-f="area"]').selectOption('Khu A');
  assert.deepEqual(await priority.locator('[data-pick]').evaluateAll(es=>es.map(e=>e.dataset.pick)),[-3,-1,1,3].map(n=>'early_pickup:E'+n));
  assert.equal(await page.locator('[data-new]').isEnabled(),true,'hidden selected point is retained');
  await page.locator('[data-clear]').click();assert.equal(await page.locator('[data-pick="early_pickup:E0"]').isChecked(),true);
  await page.locator('[data-f="kind"]').selectOption('delivery');assert.equal(await priority.count(),0);
  await page.locator('[data-clear]').click();await page.locator('[data-f="q"]').fill('E2');
  assert.equal(await page.locator('[data-free] [data-pick]').count(),1);await page.locator('[data-clear]').click();
  await page.locator('[data-pick="early_pickup:E1"]').check();await page.locator('[data-new]').click();
  assert.equal(await page.locator('.trip-dialog [data-list] > li').count(),2,'selected points reach trip composer');
  await page.locator('.trip-dialog [data-close]').first().click();
  assert.deepEqual(errors,[]);assert.deepEqual(await page.evaluate(()=>window.alerts),[]);
  assert.equal(await page.evaluate(()=>window.calls.some(c=>c.method!=='GET')),false,'no mutation or quote request');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal page overflow');
  console.log(`PASS ${width}px UTC browser, ICT day ${today}: 7 dates, boundaries, filters, selection, trip composer`);await page.close();
 }
}finally{await browser.close();await new Promise(r=>server.close(r));}
