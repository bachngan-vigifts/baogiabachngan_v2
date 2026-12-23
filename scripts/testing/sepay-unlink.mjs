import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
try {
 for(const width of [390,1280]){
  const page=await browser.newPage({viewport:{width,height:850},isMobile:width===390});
  page.setDefaultTimeout(4500);
  page.on('pageerror',e=>{throw e});
  await page.route('**/*',async route=>{
   const {pathname,origin}=new URL(route.request().url());
   if(origin!=='https://fixture.test')return route.abort();
   if(pathname==='/')return route.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width"><link rel="stylesheet" href="sepay.css"><main></main>'});
   if(!/^\/sepay[\w-]*\.(js|css)$/.test(pathname))return route.abort();
   return route.fulfill({contentType:pathname.endsWith('.js')?'text/javascript':'text/css',body:await readFile(new URL('../../trial-ui'+pathname,import.meta.url))});
  });
  await page.goto('https://fixture.test/#/sepay');
  await page.evaluate(async()=>{
   const {initSepay}=await import('/sepay.js');
   const row={id:'test',providerId:'bank-test',orderId:'wrong',orderNo:'OLD102',paymentId:'voided',status:'receipt_issue',paymentVoidedAt:'2026-11-08',amount:100000,paymentAmount:100000,transferType:'in'};
   window.calls=[];
   const api=async(path,method,body)=>{
    if(method==='POST'){
     window.calls.push({path,body});
     await new Promise(resolve=>setTimeout(resolve,80));
     return {transactionId:row.id};
    }
    if(path==='/me')return {user:{id:'manager'}};
    if(path.includes('allocation-candidates'))return {candidates:[]};
    if(path.endsWith('/allocations'))return {revision:1,amount:row.amount,allocated:0,remaining:row.amount,allocations:[]};
    if(path.includes('transactions?'))return {transactions:[row],pagination:{total:1,offset:0},summary:{},capabilities:{canConfirm:true}};
    return {transaction:window.calls.length?{...row,status:'review',paymentId:null,orderId:null,detailed:true}:row,capabilities:{canUnlinkVoided:window.allowed && !window.calls.length},history:[]};
   };
   const ui=initSepay({api,root:document.querySelector('main'),go:hash=>{location.hash=hash;ui.show(hash.split('?')[1]);}});
   await ui.show();
  });
  await page.locator('[data-open]').click();
  const button=page.getByRole('button',{name:'Gỡ đối soát'});
  await page.locator('[data-detail] .sp-receipt').waitFor();
  assert.equal(await button.count(),0);
  await page.evaluate(()=>{window.allowed=true});
  await page.locator('[data-open]').click();
  await page.locator('[data-unlink] input').fill('Nhầm đơn');
  page.once('dialog',dialog=>dialog.dismiss());
  await button.click();
  assert.equal(await page.evaluate(()=>window.calls.length),0);
  page.once('dialog',dialog=>dialog.accept());
  await button.evaluate(el=>{el.click();el.click()});
  await page.locator('[data-search]').waitFor();
  assert.equal(new URL(page.url()).hash,'#/sepay?allocation=test');
  assert.deepEqual(await page.evaluate(()=>window.calls),[{path:'/sepay/transactions/test/unlink-voided',body:{paymentId:'voided',orderId:'wrong',providerId:'bank-test',amount:100000,reason:'Nhầm đơn',confirmed:true}}]);
  console.log(width,'OK');
  await page.close();
 }
} finally { await browser.close(); }
