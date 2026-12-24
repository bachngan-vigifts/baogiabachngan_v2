import {assignedReturns} from '../../tests/helpers/assigned-returns.ts';
import {eq} from 'drizzle-orm';
import {postMoves} from '../../src/modules/inventory/api/ledger.ts';
import {markProgress} from '../../src/modules/sales/api/progress.ts';
import {salesContracts,salesOrders,salesOrderLines,deliveryLines,paymentSchedules,customerPayments,deliveries} from '../../src/modules/sales/schema.ts';
import {quotations} from '../../src/modules/quotes/schema.ts';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';import {readFile} from 'node:fs/promises';
import {setupWarehouseOps} from '../../tests/helpers/warehouse-approval-fixture.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
import {PASSWORD} from '../../tests/helpers/staff-fixture.ts';
import {hashPassword} from '../../src/core/auth/password.ts';
import {employees,credentials} from '../../src/modules/staff/schema.ts';
const f=await setupWarehouseOps(), docs=new Map();
await f.db.insert(employees).values({id:'admin-b',name:'Admin B',email:'admin-b@x.vn',role:'employee',positionId:'sale-admin',createdAt:new Date().toISOString()});
await f.db.insert(credentials).values({memberId:'admin-b',passwordHash:await hashPassword(PASSWORD,1000),version:0});
const second=(await f.call('/login','','POST',{email:'admin-b@x.vn',password:PASSWORD})).cookie;
for(const contract of [false,true]){
const q=await f.call('/quotes',f.emp,'POST',{type:'HRC',quoteNo:contract?'UI_HANDOFF_CONTRACT':'UI_HANDOFF_ORDER',date:'2026-11-21',customer:'Khách thử UI',customerTaxCode:'1800000001',vat:8,rows:[{sku:'00123',name:'Ly',unit:'Cái',qty:contract?2:100,price:1000}]});assert.equal(q.status,201);assert.equal((await f.call('/quotes/'+q.data.id+'/approve',f.mgr,'POST',{revision:1})).status,200);
const doc=await f.call(contract?'/contracts':'/orders',f.emp,'POST',{quoteId:q.data.id,warehouseId:'pos-wh',pushSapo:false,...(contract?{legalEntity:'BN'}:{})});
assert.equal(doc.status,201);
docs.set(contract?'contracts':'orders',doc.data.orderId||doc.data.id);
assert.equal((await f.call('/orders/'+(doc.data.orderId||doc.data.id)+'/sale-admin-assignment',f.emp,'POST',{assigneeId:'ops-admin',revision:0})).status,200);
}
const root=new URL('../../trial-ui/',import.meta.url).pathname,writes=[];
const server=createServer(async(req,res)=>{try{const url=new URL(req.url,'http://localhost');if(url.pathname.startsWith('/api/staff/')){const chunks=[];for await(const c of req)chunks.push(c);const body=chunks.length?JSON.parse(Buffer.concat(chunks).toString()):undefined;const bearer=req.headers.authorization?.replace(/^Bearer /,'')||'';const r=await f.call(url.pathname.slice('/api/staff'.length)+url.search,bearer?'__Host-bn-session='+bearer:'',req.method,body);if(req.method!=='GET')writes.push({path:url.pathname,method:req.method,status:r.status});res.writeHead(r.status,{'content-type':'application/json'}).end(JSON.stringify(r.data));return;}let data=await readFile(root+(url.pathname==='/'?'index.html':url.pathname));if(url.pathname==='/'||url.pathname==='/index.html')data=Buffer.from(data.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));res.setHeader('content-type',url.pathname.endsWith('.js')?'text/javascript':url.pathname.endsWith('.css')?'text/css':'text/html');res.end(data);}catch(e){res.writeHead(404).end(e.message);}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});const errors=[];
async function openSession(cookie,width){
  const user=(await f.call('/me',cookie)).data.user,token=cookie.split('=')[1];
  const ctx=await browser.newContext({viewport:{width,height:900}});
  await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  await ctx.addInitScript(({token,user})=>{
    localStorage.setItem('bn-api-region-manual-off','1');
    localStorage.setItem('bn-v2-session',token);
    localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));
  },{token,user});
  const page=await ctx.newPage();
  page.setDefaultTimeout(5500);
  page.on('pageerror',e=>{errors.push(e.message); console.error(e.message);});
  return page;
}
try {
 for (const [cookie,width] of [[f.sa,1280],[f.sa,390],[f.mgr,1280],[f.mgr,390]]) {
  const page=await openSession(cookie,width);
  await page.goto(origin+'/#/contracts');
  await page.locator('#contracts-list').getByText('Sale Admin: Sale Admin kiểm thử').first().waitFor();
  await page.locator('#view-contracts [data-assigned-link]').click();
  const rows=page.locator('.assigned-row');
  await rows.nth(1).waitFor();
  assert.equal(await rows.count(),2);
  assert.equal(await rows.getByText('Sale Admin: Sale Admin kiểm thử',{exact:true}).count(),2);
  assert.equal(await page.inputValue('#assigned-filters [name=status]'),'noncancelled');
  assert.equal(await rows.locator(".assigned-next strong").count(),2);
  assert.ok(await rows.evaluateAll(rs=>rs.every(r=>r.scrollWidth<=r.clientWidth+1)));
  assert.equal(await page.locator('[data-nav=assigned]').evaluate(a=>a.hidden),false);
  assert.ok(await rows.first().evaluate(r=>r.getBoundingClientRect().right<=window.innerWidth+1));
  assert.equal(await page.locator('#assigned-admin').isVisible(),cookie===f.mgr);
  if(cookie===f.mgr){
    await page.selectOption('#assigned-admin','unassigned');
    await page.locator('#assigned-empty').waitFor();
    await page.selectOption('#assigned-admin','ops-admin');
    await rows.nth(1).waitFor();
  }
  await page.selectOption('#assigned-filters [name=kind]','contract');
  await rows.nth(1).waitFor({state:'detached'});
  await rows.first().waitFor();
  assert.match(await rows.first().getAttribute('href'),/^#\/contracts\//);
  await page.locator('#assigned-filters button[type=reset]').click();
  await rows.nth(1).waitFor();
  await page.fill('#assigned-filters input','UI_HANDOFF_ORDER');
  await page.waitForFunction(()=>document.querySelectorAll('.assigned-row').length===1);
  assert.match(await rows.first().getAttribute('href'),/^#\/orders\//);
  await rows.first().click();
  await page.waitForURL(/#\/orders\//);
  await page.goto(origin+'/#/orders');
  await page.locator('#orders-list').getByText('Sale Admin: Sale Admin kiểm thử').first().waitFor();
  console.log('PASS',cookie===f.sa?'admin':'manager',width);
  await page.context().close();
 }
 for (const width of [1280,390]) {
  const [a,b,manager] = await Promise.all([f.sa,second,f.mgr].map(cookie=>openSession(cookie,width)));
  for (const [key,id] of docs) {
    const route = origin+'/#/'+key;
    const list = manager.locator('#'+key+'-list');
    const label = name=>list.getByText('Sale Admin: '+name,{exact:true}).first().waitFor();
    const change = async assigneeId=>{
      const path='/orders/'+id+'/sale-admin-assignment';
      const {revision}=(await f.call(path,f.mgr)).data;
      assert.equal((await f.call(path,f.mgr,'POST',{assigneeId,revision})).status,200);
    };
    const mine = async (page,expected)=>{
      await page.goto(origin+'/#/assigned');
      await page.locator('#assigned-count').getByText(expected+' hồ sơ',{exact:true}).waitFor();
      assert.equal(await page.locator('.assigned-row[href$="'+id+'"]').count(),expected===2 || page===b && expected===1 ? 1 : 0);
      await page.goto(origin+'/#/'+key);
    };
    await manager.goto(route);
    await label('Sale Admin kiểm thử');
    await manager.fill('#'+key+'-search','UI_HANDOFF');
    const pattern=new RegExp('/api/staff/'+key+'\\?.*q=UI_HANDOFF');
    await manager.waitForResponse(pattern);
    await label('Sale Admin kiểm thử');
    await mine(a,2); await mine(b,0);
    const captured=Promise.withResolvers(), release=Promise.withResolvers(), done=Promise.withResolvers();
    let calls=0;
    await manager.route(pattern, async r=>{
      if (++calls!==1) return r.continue();
      const response=await r.fetch();
      captured.resolve();
      await release.promise;
      await r.fulfill({response});
      done.resolve();
    });
    await manager.goto(origin+'/#/assigned');
    await manager.goto(route);
    await captured.promise;
    await change('admin-b');
    await mine(a,1); await mine(b,1);
    await a.goto(origin+'/#/assigned');
    const mineRows=a.locator('.assigned-row');
    await mineRows.first().waitFor();
    assert.equal(await mineRows.count(),1);
    assert.match(await mineRows.first().innerText(),/Sale Admin: Sale Admin kiểm thử/);
    await a.goto(origin+'/#/'+key);
    await manager.goto(origin+'/#/assigned');
    await manager.goto(route);
    await label('Admin B');
    release.resolve();
    await done.promise;
    await manager.waitForTimeout(300);
    assert.equal(calls,2);
    assert.equal(await manager.inputValue('#'+key+'-search'),'UI_HANDOFF');
    assert.ok((await list.textContent()).includes('Sale Admin: Admin B'));
    await change(null);
    await mine(b,0);
    await manager.goto(origin+'/#/assigned');
    await manager.goto(route);
    await label('Chưa giao');
    await manager.unroute(pattern);
    await change('ops-admin');
    console.log('PASS reassignment, stale response, removal',key,width);
  }
  await Promise.all([a,b,manager].map(page=>page.context().close()));
 }
 // Distinct accounts with identical names must stay separately selectable.
 await f.db.update(employees).set({name:'Sale Admin kiểm thử'}).where(eq(employees.id,'admin-b'));
 const splitPath='/orders/'+docs.get('orders')+'/sale-admin-assignment';
 const assignOrder=async assigneeId=>{
   const {revision}=(await f.call(splitPath,f.mgr)).data;
   assert.equal((await f.call(splitPath,f.mgr,'POST',{assigneeId,revision})).status,200);
 };
 await assignOrder('admin-b');
 for (const width of [1280,390]) {
   const page=await openSession(f.mgr,width);
   await page.goto(origin+'/#/assigned');
   await page.locator('.assigned-row').nth(1).waitFor();
   const names=await page.locator('#assigned-admin option').allTextContents();
   assert.equal(new Set(names).size,names.length);
   for(const [admin,key] of [['admin-b','orders'],['ops-admin','contracts']]){
     await page.selectOption('#assigned-admin',admin);
     await page.locator('#assigned-count').getByText('1 hồ sơ',{exact:true}).waitFor();
     assert.equal(await page.locator('.assigned-row').count(),1);
     assert.equal(await page.locator('.assigned-row').getAttribute('href'),'#/'+key+'/'+docs.get(key));
   }
   await page.context().close();
   console.log('PASS same-name Admin filter',width);
 }
 await assignOrder('ops-admin');
 // Same rows and live app routes, with only the local fixture advanced between refreshes.
 const orderId=docs.get('orders'), contractId=docs.get('contracts'), createdAt=new Date().toISOString();
 const [order]=await f.db.update(salesOrders).set({status:'confirmed'}).where(eq(salesOrders.id,orderId)).returning();
 const [contractOrder]=await f.db.update(salesOrders).set({status:'confirmed'}).where(eq(salesOrders.id,contractId)).returning();
 await f.db.update(salesContracts).set({status:'signed',signedDate:'2026-12-22',depositRate:50,depositAmount:Math.round(contractOrder.total/2)})
   .where(eq(salesContracts.orderId,contractId));
 await f.db.delete(paymentSchedules).where(eq(paymentSchedules.orderId,contractId));
 const [quote]=await f.db.select().from(quotations).where(eq(quotations.id,order.quoteId));
 const data=JSON.parse(quote.data);
 data.rows[0].printDescription='In logo thử';
 await f.db.update(quotations).set({data:JSON.stringify(data)}).where(eq(quotations.id,order.quoteId));
 await f.db.update(salesOrders).set({expectedDeliveryDate:'2026-12-30'}).where(eq(salesOrders.id,orderId));
 await f.call('/tasks?refresh=1',f.emp);
 for(const width of [1280,390]){
   const page=await openSession(f.sa,width);
   await page.clock.setFixedTime(new Date('2026-12-24T17:00:01Z'));
   await page.goto(origin+'/#/assigned');
   const notice=page.locator('.assigned-next .sample-notice');
   await notice.getByText(/trễ 1 ngày/).waitFor();
   assert.match(await notice.innerText(),/24.12/);
   await page.context().close();
   const owner=await openSession(f.emp,width);
   await owner.clock.setFixedTime(new Date('2026-12-24T17:00:01Z'));
   await owner.goto(origin+'/#/orders/'+orderId);
   await owner.locator('.sample-notice').getByText(/trễ 1 ngày/).first().waitFor();
   await owner.goto(origin+'/#/tasks');
   await owner.locator('.task-row').filter({hasText:'Phối hợp nguồn mẫu'}).first().waitFor();
   await owner.context().close();
   console.log('PASS sample coordination before export',width);
 }
 // Hai tab mở khi Sale chưa quản lý tồn. Manager đổi chế độ trước khi nhân viên bấm xong.
 const sale={...data,type:'B2B',template:'sale',rows:data.rows.map(r=>({...r,designImage:true,image:'https://example.test/design.png',costPrice:1000,supplierInfo:'NCC thử',discount:0}))};
 await f.db.update(quotations).set({data:JSON.stringify(sale)}).where(eq(quotations.id,order.quoteId));
 const mode=async mode=>assert.equal((await f.call('/orders/'+orderId+'/stock-mode',f.mgr,'POST',{mode,reason:'Thử đổi chế độ kho'})).status,200);
 await mode('untracked');
 await f.call('/tasks?refresh=1',f.emp);
 const tabs=[];
 for (const width of [1280,390]) {
   const page=await openSession(f.emp,width);
   await page.goto(origin+'/#/tasks');
   const box=page.locator('.task-row').filter({hasText:/In mẫu /}).locator('[data-toggle]');
   await box.waitFor();
   tabs.push({page,box,width});
 }
 await mode('managed');
 for (const {page,box,width} of tabs) {
   const response=page.waitForResponse(r=>r.request().method()==='PUT' && r.url().includes('/api/staff/tasks/'));
   await box.click();
   const result=await response;
   assert.equal(result.status(),409);
   assert.ok(Number.isInteger(result.request().postDataJSON().revision));
   const progress=(await f.call('/orders/'+orderId,f.emp)).data.progress;
   assert.equal(progress.current,'export');
   assert.ok(progress.sampleReminder);
   await page.context().close();
   console.log('PASS stale sample after stock mode change',width);
 }
 await f.db.update(quotations).set({data:JSON.stringify(data)}).where(eq(quotations.id,order.quoteId));
 const createdBy=order.ownerId;
 await postMoves(f.db,createdBy,[{warehouseId:'pos-wh',sku:'00123',kind:'opening',qty:100,refType:'opening',refId:'assigned-ui'},{warehouseId:'pos-wh',sku:'00123',kind:'sale',qty:-100,refType:'sales_order',refId:orderId}]);
 await f.db.insert(deliveries).values({id:'trip',deliveryNo:'TEST',orderId,createdBy,createdAt,updatedAt:createdAt,plannedDate:'2026-12-22',status:'planned'});
 const views=[];
 for (const width of [1280,390]) {
   const page=await openSession(f.sa,width);
   await page.goto(origin+'/#/assigned');
   const action=key=>page.locator('.assigned-row[href$="'+docs.get(key)+'"] .assigned-next strong');
   await action('contracts').getByText('Cần kiểm tra dữ liệu',{exact:true}).waitFor();
   await action('orders').getByText('Theo dõi in mẫu',{exact:true}).waitFor();
   views.push({page,action,width});
 }
 await markProgress(f.db,orderId,['sample'],'task',createdBy);
 for(const {page,action} of views) {
   await page.click('#assigned-refresh');
   await action('orders').getByText('Theo dõi sản xuất',{exact:true}).waitFor();
 }
 await markProgress(f.db,orderId,['production'],'task',createdBy);
 await f.db.update(deliveries).set({status:'delivered'}).where(eq(deliveries.id,'trip'));
 await f.db.update(salesOrders).set({status:'delivered'}).where(eq(salesOrders.id,orderId));
 await f.db.update(salesOrderLines).set({deliveredQty:100}).where(eq(salesOrderLines.orderId,orderId));
 const [line]=await f.db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId,orderId));
 await f.db.insert(deliveryLines).values({deliveryId:'trip',orderLineId:line.id,qty:60});
 await f.db.insert(deliveries).values({id:'part2',deliveryNo:'PART2',orderId,createdBy,createdAt,updatedAt:createdAt,
   plannedDate:'2026-12-23',status:'delivered',carrier:'Nhà máy giao trực tiếp'});
 await f.db.insert(deliveryLines).values({deliveryId:'part2',orderLineId:line.id,qty:40});
 await f.db.insert(customerPayments).values({id:'paid',amount:order.total,method:'cash',orderId,createdBy,createdAt,paidAt:createdAt});
 await f.db.insert(paymentSchedules).values({id:'extra',kind:'balance',amount:100,orderId,createdAt});
 for (const {page,action,width} of views) {
   await page.click('#assigned-refresh');
   await action('orders').getByText('Cần kiểm tra dữ liệu',{exact:true}).waitFor();
   await page.selectOption('#assigned-filters [name=status]','active');
   await action('orders').waitFor({state:'detached'});
   await action('contracts').waitFor();
   await page.selectOption('#assigned-filters [name=status]','delivered');
   await action('orders').getByText('Cần kiểm tra dữ liệu',{exact:true}).waitFor();
   assert.ok(await page.locator('.assigned-row').evaluate(r=>r.scrollWidth<=r.clientWidth+1));
   console.log('PASS printing, production, missing deposit schedule and paid mismatch',width);
 }
 const verify=async expected=>{
   for(const {page,action} of views){
     await page.click('#assigned-refresh');
     await action('orders').getByText(expected,{exact:true}).waitFor();
   }
 };
 await f.db.delete(paymentSchedules).where(eq(paymentSchedules.id,'extra'));
 await f.db.update(customerPayments).set({amount:1000}).where(eq(customerPayments.id,'paid'));
 await verify('Theo dõi thu phần còn lại');
 await f.db.update(salesOrderLines).set({deliveredQty:60}).where(eq(salesOrderLines.orderId,orderId));
 await verify('Cần kiểm tra dữ liệu');
 await f.db.update(salesOrderLines).set({deliveredQty:100}).where(eq(salesOrderLines.orderId,orderId));
 await verify('Theo dõi thu phần còn lại');
 await f.db.update(deliveries).set({status:'cancelled'}).where(eq(deliveries.id,'part2'));
 await verify('Cần kiểm tra dữ liệu');
 await f.db.update(deliveries).set({status:'delivered'}).where(eq(deliveries.id,'part2'));
 await verify('Theo dõi thu phần còn lại');
 await f.db.delete(deliveryLines).where(eq(deliveryLines.orderLineId,line.id));
 await verify('Cần kiểm tra dữ liệu');
 await f.db.insert(deliveryLines).values([{deliveryId:'trip',orderLineId:line.id,qty:60},{deliveryId:'part2',orderLineId:line.id,qty:40}]);
 await verify('Theo dõi thu phần còn lại');
 for (const {width} of views) console.log('PASS 60/40, cancelled trip, missing legacy documents',width);
 const {credit,refund,voidRefund}=await assignedReturns(f.db,orderId,createdBy);
 await credit('R1',500);
 await refund('RF1','R1',600);
 await verify('Cần kiểm tra dữ liệu');
 await voidRefund('RF1');
 await refund('RF2','R1',500);
 await verify('Theo dõi thu phần còn lại');
 await credit('cancelled-credit',order.total-500,0,true);
 await verify('Theo dõi thu phần còn lại');
 await credit('R2',order.total-500);
 await verify('Đối chiếu tiền cần hoàn');
 await refund('RF3','R2',500);
 await verify('Kiểm tra điều kiện thanh lý');
 for (const {page,width} of views) {
   await page.locator('.assigned-next small').getByText('Không còn phải thu sau trả hàng',{exact:true}).waitFor();
   console.log('PASS partial, cancelled and full credit, surplus and settled',width);
 }
 await f.db.update(salesOrders).set({invoiceStatus:'requested'}).where(eq(salesOrders.id,orderId));
 await verify('Đối chiếu hoá đơn với kế toán');
 await f.db.insert(paymentSchedules).values({id:'extra-again',kind:'balance',amount:100,orderId,createdAt});
 await verify('Cần kiểm tra dữ liệu');
 for(const {page,width} of views){
   console.log('PASS incomplete delivery, excess refund and corrected refund',width);
   await page.context().close();
 }
 assert.deepEqual(errors,[]);
} finally { await browser.close();server.close();await f.client.close(); }
