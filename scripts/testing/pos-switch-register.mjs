// Isolated browser fixture. No external requests or real payment data.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, extname } from 'node:path';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const repo = fileURLToPath(new URL('../../', import.meta.url));
const html = `<!doctype html><html class="app-shell" lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/trial-ui/style.css"><link rel="stylesheet" href="/trial-ui/pos.css">
<link rel="stylesheet" href="/trial-ui/typography.css"><link rel="stylesheet" href="/trial-ui/mobile-actions.css">
<script type="module" src="/trial-ui/mobile-actions-init.js"></script>
<div class="workspace"><main class="main"><header class="topbar">CRM thử nghiệm</header><section class="view" id="view-pos"></section></main></div>
<script type="module">
import {initPos} from '/trial-ui/pos.js';
window.catalogCalls=[];window.writes=[];window.notices=[];window.options=[];
const product={sku:'SP1',name:'Bộ trà thử nghiệm',price:773280,available:10};
const api=async(path,method='GET',body)=>{
 if(method!=='GET'&&path!=='/pos/ghn/locations')window.writes.push({path,body});
 const id=new URL(path,location.origin).searchParams.get('registerId')||'r';
 if(path.startsWith('/pos/options')){
   options.push(id);
   const behavior=window.next;window.next='';
   if(behavior==='slow')await new Promise(resolve=>window.release=resolve);
   if(behavior==='fail')throw Error('Lỗi mạng thử nghiệm');
   await new Promise(resolve=>setTimeout(resolve,70));
   return {registers:['r','r2','off'].map((id,i)=>({id,warehouseId:behavior==='wrongStock'?'other':'wh-'+id,name:['Quầy thử','Showroom Gốm','Chưa mở'][i],pricePolicyId:'vat'})),
     canChooseOpenRegister:true,canCloseCurrent:false,current:id==='off'?null:{id:'s-'+id,registerId:behavior==='wrong'?'r':id,memberId:'emp',templateId:'morning'},
     policies:[{id:'vat',name:'Giá lẻ'}],templates:[{id:'morning',name:'Ca sáng',startsAt:'08:00',endsAt:'14:00'}],shifts:[]};
 }
 if(path.startsWith('/pos/catalog')){
  catalogCalls.push(id);
  if(window.delayCatalog){window.delayCatalog=false;await new Promise(resolve=>window.releaseCatalog=resolve);}
  return {products:[{...product,name:product.name+' '+id,sku:id==='r'?'SP1':'SP2'}],nextOffset:null};
 }
 if(path.startsWith('/pos/customers'))return {canListRetail:true,customers:[{id:'buyer',name:'Khách thử nghiệm',phone:'0900000000'}]};
 if(path==='/pos/preview')return {lines:[{...product,qty:1,listUnitPrice:773280,listAmount:773280,total:773280}],subtotal:716000,tax:57280,total:773280};
 if(path==='/pos/qr')return {id:'qr1',amount:773280,content:'POS_TEST',url:'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>',expiresAt:new Date(Date.now()+600000).toISOString()};
 if(path==='/pos/qr/qr1/status')return {paid:!!window.paid,consumed:false};
 if(path.startsWith('/pos/ghn/locations'))return {locations:[]};
 if(path.startsWith('/pos/orders'))return {orders:[],counts:{all:0,web:0}};
 throw Error('Unexpected mock API: '+path);
};
window.pos=initPos({root:document.querySelector('#view-pos'),api,user:()=>({id:'emp',role:'manager'}),toast:m=>notices.push(m),confirmBox:async()=>false,go:()=>{}});
await pos.load();window.ready=true;
</script>`;
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = resolve(repo, '.' + path);
    if (path !== '/' && !file.startsWith(resolve(repo, 'trial-ui') + '/')) { res.writeHead(404).end(); return; }
    res.setHeader('Content-Type', {'.js':'text/javascript','.css':'text/css'}[extname(path)] || 'text/html');
    res.end(path === '/' ? html : await readFile(file));
  } catch { res.writeHead(404).end(); }
}).listen(0, '127.0.0.1');
await new Promise(r => server.once('listening', r));
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium',args:['--no-sandbox']});
try{
 for(const [width,mode] of [[1280,0],[1280,1],[1280,2],[390,0]]){
  const page=await browser.newPage({viewport:{width,height:860}});
  page.setDefaultTimeout(4000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await page.goto(origin+'/#/pos');
  await page.waitForFunction(()=>window.ready);
  if(mode)await page.locator('.pos-ref-modes button').nth(mode).click();
  const picker=page.getByLabel('Chọn quầy',{exact:true});
  async function menu(){
   if(!await picker.isVisible())await page.locator(width===390?'.pos-mobile-menu summary':'.pos-ref-menu summary').first().click();
  }
  async function choose(id){
   await menu();
   await page.evaluate(()=>window.catalogCalls.length=0);
   await picker.selectOption(id);
  }
  for(const id of ['r2','off','r']){
   await choose(id);
   await page.waitForFunction(id=>window.catalogCalls.includes(id),id);
   assert.equal(await picker.inputValue(),id);
   assert.equal(await page.locator('.pos-shift-status.is-open').count(),id==='off'?0:1);
   assert.deepEqual(errors,[]);
  }
  assert.deepEqual(await page.evaluate(()=>window.writes),[]);
  if(!mode){
   await page.evaluate(()=>window.next='slow');
   await choose('r2');
   await page.waitForFunction(()=>!!window.release);
   assert.equal(await page.locator('.pos-shift-status.is-open,.pos-product').count(),0);
   await page.keyboard.press('F9');
   await choose('r');
   await page.waitForFunction(()=>catalogCalls.includes('r'));
   await page.evaluate(()=>window.release());
   await page.waitForTimeout(150);
   assert.equal(await picker.inputValue(),'r');
   assert.deepEqual(await page.evaluate(()=>catalogCalls),['r']);
   for(const failure of ['fail','wrong','wrongStock']){
    await page.evaluate(x=>window.next=x,failure);
    await choose('r2');
    await page.getByText('Thử lại quầy',{exact:true}).waitFor({state:'attached'});
    await menu();
    const retry=page.getByRole('button',{name:'Thử lại quầy'});
    await retry.waitFor();
    await page.keyboard.press('F9');
    assert.equal(await page.locator('.pos-shift-status.is-open,.pos-product').count(),0);
    assert.deepEqual(await page.evaluate(()=>window.writes),[]);
    await retry.click();
    await page.waitForFunction(()=>catalogCalls.includes('r2'));
    await choose('r');
    await page.waitForFunction(()=>catalogCalls.includes('r'));
   }
   await page.evaluate(()=>window.delayCatalog=true);
   await choose('r2');
   await page.waitForFunction(()=>!!window.releaseCatalog);
   await choose('r');
   await page.waitForFunction(()=>catalogCalls.includes('r'));
   await page.evaluate(()=>window.releaseCatalog());
   await page.waitForTimeout(120);
   assert.equal(await page.locator('.pos-product').filter({hasText:'SP2'}).count(),0);
   await page.getByRole('searchbox',{name:'Tìm hoặc quét sản phẩm'}).fill('SP1');
   await page.locator('.pos-product:visible').first().click();
   const blocked=async()=>{
    const count=await page.evaluate(()=>options.length);
    await choose('r2');
    assert.equal(await picker.inputValue(),'r');
    assert.equal(await page.evaluate(()=>options.length),count);
    assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('bn-pos-invoices:v1:'+JSON.stringify(['emp','r','s-r']))).entries[0].draft.cart[0].sku),'SP1');
   };
   await blocked();
   if(await picker.isVisible())await page.locator(width===390?'.pos-mobile-menu summary':'.pos-ref-menu summary').first().click();
   await page.locator('.pos-customer-trigger').click();
   await page.getByRole('combobox',{name:'Tìm khách hàng',exact:true}).fill('Khách');
   await page.locator('.pos-customer-option').first().click();
   if(width===390)await page.locator('.pos-open-payment:visible').first().click();
   await page.locator('[data-method=transfer]:visible').first().click();
   await page.locator('.pos-create-qr:visible').first().click();
   await page.locator('.pos-qr-modal').waitFor();
   await page.keyboard.press('Escape');
   if(width===390)await page.keyboard.press('Escape');
   await blocked();
   await page.evaluate(()=>window.paid=true);
   await page.waitForFunction(()=>notices.some(m=>m.startsWith('SePay đã xác nhận')));
   await blocked();
   assert.ok(await page.evaluate(()=>notices.filter(m=>m.includes('Giữ nguyên quầy')).length>=2));
   assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('bn-pos-invoices:v1:'+JSON.stringify(['emp','r','s-r']))).entries[0].draft.qr.id),'qr1');
   const writes=await page.evaluate(()=>window.writes.filter(x=>x.path!=='/pos/preview'));
   assert.deepEqual(writes.map(x=>[x.path,x.body.registerId,x.body.shiftId]),[['/pos/qr','r','s-r']]);
   assert.deepEqual(errors,[]);
  }
  console.log(width,mode,'OK');
  await page.close();
 }
}finally{await browser.close();server.close();}
