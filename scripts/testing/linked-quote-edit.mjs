/** Local real CRM router/PGlite; never edits a production quote. */
import assert from 'node:assert/strict';

import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {approveFixtureOrder} from '../../tests/helpers/approval-cost-fixture.ts';
import {setup} from '../../tests/helpers/pos-fixture.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const f=await setup(),user=(await f.call('/me',f.mgr)).data.user,token=f.mgr.split('=')[1];
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url));let writes=0;
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost'),path=u.pathname;
 if(path.startsWith('/api/staff/')){let body;const chunks=[];for await(const chunk of req)chunks.push(chunk);if(chunks.length)body=JSON.parse(Buffer.concat(chunks).toString());
 if(req.method==='PUT'&&path.startsWith('/api/staff/quotes/'))writes++;
 const bearer=req.headers.authorization?.replace(/^Bearer /,'')||'';const r=await f.call(path.slice('/api/staff'.length)+u.search,bearer?'__Host-bn-session='+bearer:'',req.method,body);
 res.writeHead(r.status,{'content-type':'application/json'}).end(JSON.stringify(r.data));return;}
 let data=await readFile(root+(path==='/'?'index.html':path));if(path==='/'||path==='/index.html')data=Buffer.from(data.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));
 res.setHeader('content-type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.ttf')?'font/ttf':'text/html');res.end(data);
 }catch(e){res.writeHead(500).end(e.message);}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});

try{for(const width of [390,1634])for(const route of ['orders','contracts']){
 const context=await browser.newContext({viewport:{width,height:900},hasTouch:width===390});
 await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await context.addInitScript(({token,user})=>{localStorage.setItem("bn-v2-session",token);localStorage.setItem("bn-v2-session-profile",JSON.stringify({session:token,user}));},{token,user});
 const q=await f.call('/quotes',f.mgr,'POST',{type:'HRC',quoteNo:'HRC_EDIT_'+width+route,date:'2026-12-24',customer:'Khách thử',customerTaxCode:'0312345679',vat:8,vatChoice:8,
  rows:[{name:'Tô',sku:'TEST-A',unit:'Cái',qty:80,price:56950,taxRate:8},{name:'Hũ',sku:'TEST-B',unit:'Cái',qty:10,price:82000,discountType:'amount',discount:12300,taxRate:8}]});
 assert.equal(q.status,201,JSON.stringify(q.data.error));
 const made=await f.call('/'+route,f.mgr,'POST',{quoteId:q.data.id,warehouseId:'pos-wh',legalEntity:'BN',depositRate:50,paymentDays:5,pushSapo:false});
 assert.equal(made.status,201,JSON.stringify(made.data.error));
 const page=await context.newPage();
 page.setDefaultTimeout(7000);
 page.on('dialog',d=>d.accept());
 page.on('pageerror',e=>console.error(e.message));
 await page.goto(origin+'/#/quotes/'+q.data.id);
 const qty=page.locator('#line-list [data-k=qty]').first();
 await qty.waitFor({state:'attached'});
 const products=page.locator('[data-quote-step=products]');
 if(await products.isVisible())await products.click();
 await qty.fill('82');await qty.blur();
 const saved=page.waitForResponse(r=>r.request().method()==='PUT'&&r.url().endsWith('/quotes/'+q.data.id));
 await page.locator(width===390?'#save-quote-m':'#save-quote').click();
 const response=await saved;
 const result=await response.json();
 assert.equal(response.status(),200,JSON.stringify(result.error));
 assert.ok(!result.data.customerId);
 const d=(await f.call('/orders/'+(made.data.orderId||made.data.id),f.mgr)).data;
 assert.equal(d.lines[0].qty,82);
 assert.equal(d.order.total,Math.round((82*56950+697000)*1.08));
 if(route==='contracts') assert.equal(d.contract.value,d.order.total);
 await page.reload(); await qty.waitFor({state:'attached'});
 assert.equal(await qty.inputValue(),'82');
 if(await products.isVisible())await products.click();
 for(const [key,value] of [['price','81000'],['discount','12000']]){
   const field=page.locator('#line-list [data-k='+key+']').nth(1);
   await field.fill(value);await field.blur();
 }
 const changed=page.waitForResponse(r=>r.request().method()==='PUT'&&r.url().endsWith('/quotes/'+q.data.id));
 await page.locator(width===390?'#save-quote-m':'#save-quote').click();
 const second=await changed;
 assert.equal(second.status(),200,JSON.stringify((await second.json()).error));
 const fresh=(await f.call('/orders/'+(made.data.orderId||made.data.id),f.mgr)).data;
 assert.equal(fresh.lines[1].unitPrice,69000);
 assert.equal(fresh.order.total,Math.round((82*56950+690000)*1.08));
 if(route==='contracts')assert.equal(fresh.contract.value,fresh.order.total);
 assert.equal(fresh.schedules.reduce((sum,item)=>sum+item.amount,0),fresh.order.total);
 await page.reload();await qty.waitFor({state:'attached'});
 if(await products.isVisible())await products.click();
 if(process.env.QUOTE_EVIDENCE)await page.screenshot({path:process.env.QUOTE_EVIDENCE+'/'+width+'-'+route+'.png'});
 console.log('PASS',width,route,d.order.total,fresh.order.total);
 const vatQuote=await f.call('/quotes',f.mgr,'POST',{type:'HRC',quoteNo:'VAT_EDIT_'+width+route,date:'2026-12-30',
   customer:'Khách thử',customerTaxCode:'0312345679',vat:8,vatChoice:8,rows:[{name:'Đĩa',sku:'041821000',unit:'Cái',qty:20,price:46000,discountType:'percent',discount:16,taxRate:8}]});
 assert.equal(vatQuote.status,201);
 const linked=await f.call('/'+route,f.mgr,'POST',{quoteId:vatQuote.data.id,warehouseId:'pos-wh',legalEntity:'BN',depositRate:50,paymentDays:5,pushSapo:false});
 assert.equal(linked.status,201,JSON.stringify(linked.data.error));
 const path='/orders/'+(linked.data.orderId||linked.data.id);
 if(route==='orders'){
   const approval=await approveFixtureOrder(f,path+'/status',f.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});
   assert.equal(approval.status,200,JSON.stringify(approval.data.error));
 }
 await page.goto(origin+'/#/quotes/'+vatQuote.data.id);
 await page.waitForFunction(()=>document.querySelector('#line-list [data-k=qty]')?.value==='20');
 const review=page.locator('[data-quote-step=review]');
 for(const rate of [10,8]){
   if(await review.isVisible())await review.click();
   const toggle=page.locator('[data-quote-vat="'+rate+'"]');
   await toggle.click();
   assert.equal(await toggle.getAttribute('aria-pressed'),'true');
   if(process.env.QUOTE_EVIDENCE)await page.screenshot({animations:'disabled',path:process.env.QUOTE_EVIDENCE+'/'+width+'-'+route+'-vat'+rate+'.png'});
   const saving=page.waitForResponse(r=>r.request().method()==='PUT'&&r.url().endsWith('/quotes/'+vatQuote.data.id));
   await page.locator(width===390?'#save-quote-m':'#save-quote').click();
   const put=await saving;
   assert.equal(put.status(),200,JSON.stringify((await put.json()).error));
   const after=(await f.call(path,f.mgr)).data;
   assert.equal(after.lines[0].taxRate,rate);
   assert.equal(after.order.total,rate===10?850080:834624);
   assert.equal(after.schedules.reduce((sum,item)=>sum+item.amount,0),after.order.total);
   if(route==='contracts')assert.equal(after.contract.value,after.order.total);
   await page.reload();
   await page.waitForFunction(rate=>document.querySelector('[data-quote-vat="'+rate+'"]:enabled')?.getAttribute('aria-pressed')==='true',rate);
   console.log('PASS VAT reload',width,route,rate,after.order.total);
 }
 if(route==='orders'){
   const held=await f.call('/quotes',f.mgr,'POST',{type:'HRC',quoteNo:'HOLD_'+width,customer:'Khách thử',date:'2026-12-30',vat:8,
     rows:[{sku:'00123',name:'Ly sứ',unit:'Cái',qty:10,price:1000,taxRate:8}]});
   assert.equal(held.status,201);
   const linkedOrder=await f.call('/orders',f.mgr,'POST',{quoteId:held.data.id,warehouseId:'pos-wh',pushSapo:false});
   assert.equal(linkedOrder.status,201);
   const orderPath='/orders/'+linkedOrder.data.id;
   const confirm=await approveFixtureOrder(f,orderPath+'/status',f.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});
   assert.equal(confirm.status,200);
   await page.goto(origin+'/#/quotes/'+held.data.id);
   await page.waitForFunction(()=>document.querySelector('#line-list [data-k=qty]')?.value==='10');
   if(await products.isVisible())await products.click();
   await qty.fill('1');await qty.blur();
   const rejected=page.waitForResponse(r=>r.request().method()==='PUT'&&r.url().endsWith('/quotes/'+held.data.id));
   await page.locator(width===390?'#save-quote-m':'#save-quote').click();
   const conflict=await rejected;
   assert.equal(conflict.status(),409);
   assert.equal((await conflict.json()).code,'ORDER_HOLD_CONFLICT');
   assert.equal((await f.call(orderPath,f.mgr)).data.lines[0].qty,10);
   assert.equal((await f.call('/quotes/'+held.data.id,f.mgr)).data.data.rows[0].qty,10);
   if(process.env.QUOTE_EVIDENCE)await page.screenshot({path:process.env.QUOTE_EVIDENCE+'/'+width+'-hold.png'});
   assert.equal((await f.call(orderPath+'/holds/release',f.mgr,'POST',{reason:'Kết thúc kiểm thử'})).status,200);
   console.log('PASS',width,'held quantity protected on Save');
   await page.reload(); // Discard the intentionally rejected edit before switching fixtures.
   await page.waitForFunction(()=>document.querySelector('#line-list [data-k=qty]')?.value==='10');
   const sample=await f.call('/quotes',f.mgr,'POST',{type:'B2B',quoteNo:'DUP_'+width,customer:'Khách thử',date:'2026-12-24',vat:8,vatChoice:8,
     rows:['A','B'].map((logo,i)=>({sku:'00123',name:'Ly sứ',unit:'cái',qty:i+2,price:(i+1)*100000,taxRate:8,printDescription:'Logo '+logo,deliveryDate:i?'2027-01-02':'2026-12-31'}))});
   assert.equal(sample.status,201);
   const created=await f.call('/orders',f.mgr,'POST',{quoteId:sample.data.id,warehouseId:'pos-wh',pushSapo:false});
   assert.equal(created.status,201);
   const orderId=created.data.id;
   const approved=await approveFixtureOrder(f,'/orders/'+orderId+'/status',f.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});
   assert.equal(approved.status,200,JSON.stringify(approved.data.error));
   const readLines=async()=>(await f.call('/orders/'+orderId,f.mgr)).data.lines;
   const initial=await readLines();
   const trip=await f.call('/deliveries',f.mgr,'POST',{orderId,plannedDate:'2026-12-31',address:'Kho thử',lines:[{orderLineId:initial[0].id,qty:1}]});
   assert.equal(trip.status,201);
   await page.goto(origin+'/#/quotes/'+sample.data.id);
   await page.waitForFunction(()=>document.querySelector('#line-list [data-k=qty]')?.value==='2');
   if(await products.isVisible())await products.click();
   for(const [i,n] of [3,2].entries())for(const [key,value] of [['qty',n],['price',(n-1)*100000]]){
     const field=page.locator('#line-list [data-k='+key+']').nth(i);
     await field.fill(String(value));await field.blur();
   }
   const attempted=page.waitForResponse(r=>r.request().method()==='PUT'&&r.url().endsWith('/quotes/'+sample.data.id));
   await page.locator(width===390?'#save-quote-m':'#save-quote').click();
   const reply=await attempted;
   assert.equal(reply.status(),409,JSON.stringify(await reply.json()));
   assert.equal((await reply.json()).code,'QUOTE_VAT_LINKED');
   assert.deepEqual(await readLines(),initial);
   if(process.env.QUOTE_EVIDENCE)await page.screenshot({path:process.env.QUOTE_EVIDENCE+'/'+width+'-protected.png'});
   console.log('PASS',width,'duplicate, protected trip and holds');
 }
 await context.close();
}
assert.equal(writes,20);
}finally{await browser.close();server.close();await f.client.close();}
