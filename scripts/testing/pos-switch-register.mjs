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
window.catalogCalls=[];window.writes=[];
const api=async(path,method='GET')=>{
 if(method!=='GET'&&path!=='/pos/ghn/locations')window.writes.push(path);
 const id=new URL(path,location.origin).searchParams.get('registerId')||'r';
 if(path.startsWith('/pos/options')){
   await new Promise(resolve=>setTimeout(resolve,70));
   return {registers:['r','r2','off'].map((id,i)=>({id,name:['Quầy thử','Showroom Gốm','Chưa mở'][i],pricePolicyId:'vat'})),
     canChooseOpenRegister:true,canCloseCurrent:false,current:id==='off'?null:{id:'s-'+id,registerId:id,memberId:'emp',templateId:'morning'},
     policies:[{id:'vat',name:'Giá lẻ'}],templates:[{id:'morning',name:'Ca sáng',startsAt:'08:00',endsAt:'14:00'}],shifts:[]};
 }
 if(path.startsWith('/pos/catalog')){catalogCalls.push(id);return {products:[],nextOffset:null};}
 if(path.startsWith('/pos/ghn/locations'))return {locations:[]};
 if(path.startsWith('/pos/orders'))return {orders:[],counts:{all:0,web:0}};
 throw Error('Unexpected mock API: '+path);
};
window.pos=initPos({root:document.querySelector('#view-pos'),api,user:()=>({id:'emp',role:'manager'}),toast:()=>{},confirmBox:async()=>false,go:()=>{}});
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
  await page.goto(origin);
  await page.waitForFunction(()=>window.ready);
  if(mode)await page.locator('.pos-ref-modes button').nth(mode).click();
  for(const id of ['r2','off','r']){
   const picker=page.getByLabel('Chọn quầy',{exact:true});
   if(!await picker.isVisible())await page.locator(width===390?'.pos-mobile-menu summary':'.pos-ref-menu summary').first().click();
   await page.evaluate(()=>window.catalogCalls.length=0);
   await picker.selectOption(id);
   await page.waitForFunction(id=>window.catalogCalls.includes(id),id);
   assert.equal(await picker.inputValue(),id);
   assert.equal(await page.locator('.pos-shift-status.is-open').count(),id==='off'?0:1);
   assert.deepEqual(errors,[]);
  }
  assert.deepEqual(await page.evaluate(()=>window.writes),[]);
  console.log(width,mode,'OK');
  await page.close();
 }
}finally{await browser.close();server.close();}
