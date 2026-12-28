/** Local browser regression against the real app/router; synthetic data only. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {warehousePhotos} from '../../src/modules/inventory/schema.ts';
import {setup} from '../../tests/helpers/pos-fixture.ts';
import {salesOrders,salesOrderLines,deliveries,deliveryLines,packingSlips,packingSlipLines} from '../../src/modules/sales/schema.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const f=await setup(), today=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'}),now=new Date().toISOString();
await f.db.insert(salesOrders).values({id:'calendar-order',orderNo:'CAL-DEMO',quoteType:'HRC',customerName:'Công ty minh họa',ownerId:'emp',createdBy:'emp',orderDate:today,status:'confirmed',createdAt:now,updatedAt:now});
await f.db.insert(salesOrderLines).values({id:'calendar-line',orderId:'calendar-order',lineNo:1,sku:'CAL-SKU',name:'Ly kiểm thử <b>nội dung</b> – thông tin sản phẩm rất dài, in logo và đóng hộp riêng theo yêu cầu của khách hàng doanh nghiệp',unit:'Cái',qty:10,unitPrice:1000,taxRate:8,amount:10000});
for(const [i,status] of ['planned','in_transit','delivered','cancelled'].entries()){
 await f.db.insert(deliveries).values({id:'calendar-'+i,deliveryNo:'CAL-'+i,orderId:'calendar-order',plannedDate:today,timeSlot:'09:00',receiverName:'Người nhận minh họa',receiverPhone:'0900000000',address:i%2?'Cần Thơ':'Sóc Trăng',carrier:'Tự giao',status,createdBy:'emp',createdAt:now,updatedAt:now});
 await f.db.insert(deliveryLines).values({deliveryId:'calendar-'+i,orderLineId:'calendar-line',qty:1});
}
for (let i=2; i<=20; i++) {
 const id='item-'+i, sku='SKU-'+i;
 await f.db.insert(salesOrderLines).values({id,orderId:'calendar-order',lineNo:i,sku,name:'Bộ trà sứ trắng ('+sku+')',unit:'Bộ',qty:100,unitPrice:1000,taxRate:8,amount:100000});
 await f.db.insert(deliveryLines).values({deliveryId:'calendar-1',orderLineId:id,qty:100});
}
await f.files.put('delivery-proof.png',Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6zS8AAAAASUVORK5CYII=','base64'),'image/png');
await f.db.insert(warehousePhotos).values({id:'calendar-proof',refType:'delivery',refId:'calendar-2',fileKey:'delivery-proof.png',createdBy:'emp',createdAt:now});
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url)),out='/tmp/delivery-calendar-browser',writes=[];
await mkdir(out,{recursive:true});
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost');if(u.pathname.startsWith('/api/staff/')){
 const chunks=[];for await(const c of req)chunks.push(c);if(req.method!=='GET')writes.push({path:u.pathname,method:req.method});
 const token=req.headers.authorization?.replace(/^Bearer /,'');const r=await f.call(u.pathname.slice(10)+u.search,token?'__Host-bn-session='+token:'',req.method,chunks.length?JSON.parse(Buffer.concat(chunks).toString()):undefined);
 res.writeHead(r.status,{'content-type':'application/json','server-timing':'region;desc="ap-northeast-2"'}).end(JSON.stringify(r.data));return;}
 const p=u.pathname==='/'?'/index.html':u.pathname;let b=await readFile(root+p);if(p.endsWith('.html'))b=Buffer.from(b.toString().replace('<head>','<head><meta name="bn-api" content="/api/staff">'));
 res.setHeader('content-type',p.endsWith('.js')?'text/javascript':p.endsWith('.css')?'text/css':p.endsWith('.ttf')?'font/ttf':'text/html;charset=utf-8');res.end(b);
}catch(e){res.writeHead(404).end(e.message);}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']}),user=(await f.call('/me',f.mgr)).data.user;
try{for(const width of [1440,390]){
 const context=await browser.newContext({viewport:{width,height:1050},locale:'vi-VN'});await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await context.addInitScript(({user,token})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{user,token:f.mgr.split('=')[1]});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/#/deliveries');
 const view=page.locator('#view-deliveries');await view.locator('.dc-grid').waitFor();
 await page.waitForFunction(()=>document.querySelector('#deliveries-filter-summary').textContent.startsWith('4 chuyến'));
 assert.equal(await view.getByText('Lịch mẫu',{exact:true}).count(),0);assert.equal(await view.locator('.dc-grid>.dc-day').count(),42);
 const openFilters=async()=>{if(width===390)await view.locator('.crm-filter-trigger').click();};
 const applyFilters=async()=>{if(width===390)await view.locator('.crm-filter-foot .primary').click();};
 await openFilters();
 assert.equal(await view.locator('#deliveries-status [data-status=cancelled]').isVisible(),true,'cancelled is a filter, not a delete action');
 if(width===390)await view.getByLabel('Đóng bộ lọc').click();
 await view.locator('.dc-event').first().click();await page.locator('.delivery-calendar-dialog').waitFor();assert.equal(await page.locator('.delivery-calendar-dialog li b').count(),0,'product name remains text');assert.equal(await page.locator('.delivery-calendar-dialog a[href=\"tel:0900000000\"]').count(),1,'call action remains accessible after truncating the table');
 await page.locator('.delivery-calendar-dialog button[aria-label="Đóng chi tiết chuyến giao"]').click();
 await view.locator('.dc-in_transit').first().click();
 const dialog=page.locator('.delivery-calendar-dialog[open]');
 await dialog.locator('.dc-items li').last().waitFor();
 assert.equal(await dialog.locator('.dc-items li').count(),20);
 assert.equal(await dialog.locator('.dc-trip-links button').count(),2);
 for (const w of width===390?[390,320]:[width]) {
  await page.setViewportSize({width:w,height:w===320?568:820});
  await dialog.locator('.modal-body').evaluate(body=>body.scrollTop=0);
  await dialog.screenshot({path:out+'/trip-'+w+'.png'});
  const fits=await dialog.evaluate(d=>{
   const body=d.querySelector('.modal-body'), foot=d.querySelector('.modal-foot');
   body.scrollTop=body.scrollHeight;
   return d.offsetWidth<=722 && d.offsetWidth<=innerWidth && d.offsetHeight<=innerHeight &&
    body.scrollWidth<=body.clientWidth && foot.scrollWidth<=foot.clientWidth &&
    d.querySelector('.dc-items li:last-child').getBoundingClientRect().bottom<=foot.getBoundingClientRect().top+1;
  });
  assert.ok(fits,'trip layout '+w);
 }
 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'detached'});
 await page.setViewportSize({width,height:1050});
 await view.locator('.dc-delivered').first().click();await page.locator('.delivery-calendar-dialog').waitFor();assert.equal(await page.locator('.delivery-calendar-dialog a:has(img)').count(),1,'proof photo remains accessible in details');assert.match(await page.locator('.delivery-calendar-dialog a:has(img)').getAttribute('href'),/^data:image\/png/);
 await page.locator('.delivery-calendar-dialog button[aria-label="Đóng chi tiết chuyến giao"]').click();
 await openFilters();await view.locator('.delivery-advanced-filters summary').click();await view.locator('#deliveries-product').fill('NOT-FOUND');await applyFilters();
 await page.waitForFunction(()=>document.querySelector('#deliveries-filter-summary').textContent.startsWith('0 chuyến'));
 assert.equal(await view.locator('.dc-event').count(),0);
 await openFilters();await view.locator(width===390?'.crm-filter-foot .secondary':'#deliveries-clear').click();await applyFilters();await page.waitForFunction(()=>document.querySelector('#deliveries-filter-summary').textContent.startsWith('4 chuyến'));
 await openFilters();await view.locator('#deliveries-address').fill('Sóc Trăng');await applyFilters();await page.waitForFunction(()=>document.querySelector('#deliveries-filter-summary').textContent.startsWith('2 chuyến'));
 await openFilters();await view.locator(width===390?'.crm-filter-foot .secondary':'#deliveries-clear').click();await applyFilters();await page.waitForFunction(()=>document.querySelector('#deliveries-filter-summary').textContent.startsWith('4 chuyến'));
 if(width!==390)await view.locator('.delivery-advanced-filters summary').click();
 for(const [label,n] of [['Tuần',7],['Ngày',1],['Tháng',42]]){
  await view.locator('.dc-tools').getByRole('button',{name:label,exact:true}).click();
  await page.waitForFunction(n=>document.querySelectorAll('.dc-grid>.dc-day').length===n,n);
 }
 await page.screenshot({path:out+'/calendar-'+width+'.png',fullPage:true});
 await view.locator('[data-shipment-tab=products]').click();await view.locator('.dc-products').waitFor();assert.equal(await view.locator('.dc-products tbody tr').count(),23);
 assert.equal(await view.locator('.dc-products td b').count(),0);
 await view.locator('[data-shipment-tab=list]').click();await view.locator('#deliveries-table').waitFor();assert.equal(await view.locator('#deliveries-list tr').count(),4);
 assert.ok(await view.locator('[data-ship]').count()>0,'existing delivery actions remain available');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
 assert.equal(await view.locator('.ff-legend li').count(),6);
 for(const tab of ['products','list']){
  await view.locator('[data-shipment-tab='+tab+']').click();
  const table=view.locator(tab==='list'?'#deliveries-table .ff-table':'.dc-products.ff-table');await table.waitFor();
  if(width===390 && tab==='list'){
   const cards=table.locator('tbody tr.crm-list-card');
   assert.equal(await cards.count(),4);
   assert.ok(await cards.evaluateAll(rows=>rows.every(row=>getComputedStyle(row).display==='grid' && row.getBoundingClientRect().right<=innerWidth)));
   continue;
  }
  const geometry=await table.locator('tbody tr').evaluateAll(rows=>rows.map(tr=>({height:tr.getBoundingClientRect().height,display:getComputedStyle(tr).display,wrap:[...tr.querySelectorAll('.ff-cell')].every(n=>getComputedStyle(n).whiteSpace==='nowrap')})));
  assert.equal(geometry.length,tab==='list'?4:23);for(const r of geometry){assert.ok(r.height<=56,JSON.stringify(r));assert.equal(r.display,'table-row');assert.equal(r.wrap,true);}
 }
 await view.locator('#deliveries-list tr').first().getByRole('button',{name:/^CAL-[0-9]+$/}).click();await page.locator('.delivery-calendar-dialog').waitFor();
 assert.match(await page.locator('.delivery-calendar-dialog').textContent(),/khách hàng doanh nghiệp/);
 await page.locator('.delivery-calendar-dialog button[aria-label="Đóng chi tiết chuyến giao"]').click();
 await view.locator('[data-shipment-tab=calendar]').click();await view.locator('.dc-event').first().waitFor();
 for(const r of await view.locator('.dc-event').evaluateAll(nodes=>nodes.map(n=>({height:n.getBoundingClientRect().height,nowrap:getComputedStyle(n).whiteSpace,full:n.getAttribute('aria-label')})))){assert.ok(r.height<=46,JSON.stringify(r));assert.equal(r.nowrap,'nowrap');assert.match(r.full,/khách hàng doanh nghiệp/);}
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.screenshot({path:out+'/compact-calendar-'+width+'.png',fullPage:true});
 console.log('PASS '+width+'px: real calendar, day/week/month, product/address filters, empty state, product table, escaped labels, existing actions, no JS errors/overflow');await context.close();
}
assert.deepEqual(writes.filter(x=>!x.path.endsWith('/csp-report')),[],'viewing/filtering must not write business data');
for (const width of [1440,390]) {
 const id='quick-'+width,line=id+'-line',slip=id+'-pack';
 await f.db.insert(salesOrders).values({id,orderNo:id,quoteType:'B2B',stockMode:'untracked',customerName:'Khách thử',ownerId:'emp',createdBy:'emp',orderDate:today,status:'confirmed',createdAt:now,updatedAt:now});
 await f.db.insert(salesOrderLines).values({id:line,orderId:id,lineNo:1,sku:'CAL-SKU',name:'Ly thử',unit:'Cái',qty:2,unitPrice:1000,taxRate:8,amount:2000});
 await f.db.insert(deliveries).values({id,deliveryNo:id,orderId:id,plannedDate:today,status:'planned',createdBy:'emp',createdAt:now,updatedAt:now});
 await f.db.insert(deliveryLines).values({deliveryId:id,orderLineId:line,qty:2});
 await f.db.insert(packingSlips).values({id:slip,slipNo:slip,orderId:id,plannedDeliveryDate:today,totalQty:2,status:'sent',createdBy:'emp',createdAt:now,updatedAt:now});
 await f.db.insert(packingSlipLines).values({id:slip,slipId:slip,orderLineId:line,sku:'CAL-SKU',name:'Ly thử',unit:'Cái',qty:2});
 const context=await browser.newContext({viewport:{width,height:850},locale:'vi-VN',hasTouch:width<500});
 await context.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await context.addInitScript(({user,token})=>{localStorage.setItem('bn-v2-session',token);localStorage.setItem('bn-v2-session-profile',JSON.stringify({session:token,user}));},{user,token:f.mgr.split('=')[1]});
 const page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.setDefaultTimeout(18000);
 try {
 await page.goto(origin+'/#/deliveries');
 const cell=page.locator('.dc-day.selected'), day=page.locator('.dc-day-dialog[open]'), row=day.locator('.dc-day-row').filter({hasText:id});
 const start=writes.length;
 await cell.locator('.dc-more').click();
 await row.waitFor();
 assert.equal(await day.locator('[data-to=cancelled]').count(),0);
 assert.equal(await day.locator('[data-ship=calendar-2],[data-ship=calendar-3]').count(),0);
 assert.ok(await day.locator('.modal-body').evaluate(el=>el.scrollWidth<=el.clientWidth));
 await page.keyboard.press('Escape');
 await cell.click({position:{x:4,y:4}});
 const lookup='**/deliveries/*/packing*';
 await page.route(lookup,r=>r.fulfill({status:409,contentType:'application/json',body:JSON.stringify({error:'Chuyến đã thay đổi'})}),{times:1});
 await row.locator('.dc-pack').click();
 await page.locator('.dc-pack-dialog .modal-body').getByText(/Chuyến đã thay đổi/).waitFor();
 await page.keyboard.press('Escape');
 assert.equal(writes.length,start);
 await row.locator('.dc-pack').click();
 const pack=page.locator('.dc-pack-dialog[open]');
 await pack.locator('.dc-slip-choice').click();
 await pack.locator('#slip-confirm').waitFor({state:'attached'});
 assert.ok(await pack.locator('#slip-confirm').isDisabled());
 assert.ok(await pack.locator('section.modal-body').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'packing form fits viewport');
 await page.keyboard.press('Escape');
 await pack.waitFor({state:'detached'});
 assert.equal(await page.locator('#view-packing #packing-body').count(),1);
 assert.equal(writes.length,start);
 await row.locator('.dc-pack').click();
 await pack.locator('.dc-slip-choice').click();
 await pack.locator('.pick-count').fill('2');
 await pack.locator('.carton-date').fill(today);
 await pack.locator('#packing-date').fill(today);
 await pack.locator('#carton-total').fill('1');
 for (const selector of ['#carton-count-ok','#carton-date-ok']) await pack.locator(selector).check();
 const buffer=await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
 await pack.locator('#slip-photo-input').setInputFiles({name:'box.png',mimeType:'image/png',buffer:Buffer.from(buffer,'base64')});
 await pack.locator('#slip-confirm').click();
 await pack.waitFor({state:'detached'});
 await row.locator('[data-to=in_transit]').click();
 await row.locator('[data-to=in_transit]').waitFor({state:'detached'});
 await row.locator('[data-to=delivered]').click();
 await page.locator('.photo-box [data-act=no]').click();
 await row.locator('[data-to=delivered]').click();
 await page.locator('.photo-box [name=carrier]').fill('Xe công ty');
 await page.locator('.photo-box [name=fee]').fill('30000');
 await page.locator('.photo-box [data-act=ok]').click();
 await row.getByText('Đã giao',{exact:true}).first().waitFor();
 await row.locator('[data-ship]').waitFor({state:'detached'});
 await row.waitFor();
 assert.equal(await row.locator('.dc-pack').count(),0);
 assert.deepEqual(writes.slice(start).filter(w=>!['/api/staff/warehouse-workspace/source-sync','/api/staff/csp-report'].includes(w.path)).map(w=>w.path.split('/').pop()),['confirm','status','status']);
 assert.deepEqual(errors,[]);
 console.log('PASS quick actions '+width);
 } catch(e){console.error(errors,await page.locator('dialog[open]').allTextContents().then(a=>a.join(' ').slice(-900)),writes.slice(-4));throw e;}
 finally{await context.close();}
}
}finally{await browser.close();server.close();await f.client.close();}
