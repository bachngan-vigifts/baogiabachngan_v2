/** Local real router + production submission/product review components. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {setup} from '../../tests/helpers/pos-fixture.ts';
import {salesOrders,salesOrderLines,packingSlips,packingSlipLines} from '../../src/modules/sales/schema.ts';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright'),f=await setup();
const root=fileURLToPath(new URL('../../trial-ui/',import.meta.url));
const html=`<!doctype html><html lang="vi"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/mobile-design.css"><body><button id="send">Gửi duyệt</button><div id="preview"></div><script type="module">
import {requestOrderApproval,submissionSummary} from '/order-submit.js';import {verifyBox} from '/verify.js';import {approvalProductTable} from '/approval-product-table.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const api=async(p,m='GET',b)=>{const r=await fetch('/api/staff'+p,{method:m,headers:{'content-type':'application/json'},...(b?{body:JSON.stringify(b)}:{})});const d=await r.json();if(!r.ok)throw Error(d.message||d.error);return d;};
document.querySelector('#send').onclick=async()=>{window.done=await requestOrderApproval({id:window.orderId,api,verifyBox,esc});};
window.preview=(lines,plan,record)=>{document.querySelector('#preview').innerHTML=approvalProductTable({lines,sourcePlan:plan,label:'đơn',total:200000},{esc,fmtNum:v=>String(v),money:v=>v+' đ'})+submissionSummary(record,esc);};window.ready=true;
</script></body></html>`;
const server=createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost');if(u.pathname.startsWith('/api/staff/')){const chunks=[];for await(const c of req)chunks.push(c);const r=await f.call(u.pathname.slice(10)+u.search,f.emp,req.method,chunks.length?JSON.parse(Buffer.concat(chunks).toString()):undefined);res.writeHead(r.status,{'content-type':'application/json'}).end(JSON.stringify(r.data));return;}const path=u.pathname;res.setHeader('content-type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html;charset=utf-8');res.end(path==='/'?html:await readFile(root+path));}catch(e){res.writeHead(404).end(e.message);}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
const origin='http://127.0.0.1:'+server.address().port,browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
try{for(const width of [1440,390]){
 const id='shipping-'+width,now=new Date().toISOString();await f.db.insert(salesOrders).values({id,orderNo:id,ownerId:'emp',createdBy:'emp',quoteType:'HRC',customerName:'Fixture',channel:'crm',status:'draft',orderDate:'2026-12-07',subtotal:200000,total:200000,createdAt:now,updatedAt:now});
 const line={id:id+'-line',orderId:id,lineNo:1,sku:'00123',name:'Sản phẩm fixture',qty:2,unit:'cái',unitPrice:100000,amount:200000,taxRate:0};await f.db.insert(salesOrderLines).values(line);
 for(const [index,type]of ['stock','purchase'].entries()){const slip=id+'-'+type;await f.db.insert(packingSlips).values({id:slip,slipNo:slip,orderId:id,planSource:type,sourceNote:index?'NCC fixture · DMH-001':'Kho fixture',status:'draft',createdBy:'emp',createdAt:now,updatedAt:now});await f.db.insert(packingSlipLines).values({id:slip+'-line',slipId:slip,orderLineId:line.id,sku:line.sku,name:line.name,qty:1,unit:'cái'});}
 const page=await browser.newPage({viewport:{width,height:1000}});await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());await page.goto(origin);await page.waitForFunction(()=>window.ready);await page.evaluate(id=>window.orderId=id,id);await page.locator('#send').click();
 for(const [name,value]of Object.entries({deliveryDate:'2026-12-20',deliveryAddress:'Địa chỉ fixture',receiverName:'Người nhận fixture',receiverPhone:'0901234567'}))await page.locator('[name='+name+']').fill(value);
 assert.equal(await page.locator('[name=shippingFee]').isVisible(),false);
 await page.locator('[name=shippingPayer]').selectOption(width===390?'receiver':'sender');await page.locator('[name=paymentMethod]').selectOption('transfer');
 for(const box of await page.locator('[data-check]').all())await box.check();assert.equal(await page.locator('[data-ok]').isDisabled(),true);
 await page.locator('[name=shippingFee]').fill('1500.5');assert.equal(await page.locator('[data-ok]').isDisabled(),true);
 await page.locator('[name=shippingFee]').fill(width===390?'0':'150.000');await page.locator('[data-ok]').click();await page.waitForFunction(()=>window.done===true);
 const review=await f.call('/orders/'+id+'/approval-preflight',f.mgr),detail=await f.call('/orders/'+id,f.emp);assert.equal(review.status,200);assert.equal(review.data.shippingFee,width===390?0:150000);assert.equal(detail.data.order.total,200000);
 await page.evaluate(({line,plan,record})=>window.preview([line,{...line,id:line.id+'-duplicate'}],plan,record),{line,plan:review.data.sourcePlan.map(p=>p.planSource==='purchase'?{...p,orderLineId:null}:p),record:JSON.parse(detail.data.order.submissionReview)});
 await page.getByText('Đặt NCC · 1 cái',{exact:true}).waitFor();assert.equal(await page.getByText('Đặt NCC · 1 cái',{exact:true}).count(),1);assert.equal(await page.locator('tbody').getByText('Đặt NCC · 1 cái',{exact:true}).count(),0);await page.getByText('Nguồn chung theo SKU · chưa phân bổ từng dòng',{exact:true}).waitFor();await page.getByText('Lấy kho · 1 cái',{exact:true}).waitFor();await page.screenshot({path:'/tmp/order-review-'+width+'.png',fullPage:true});console.log(JSON.stringify({width,fee:review.data.shippingFee,sources:review.data.sourcePlan.length,totalUnchanged:true}));await page.close();
}}finally{await browser.close();server.close();}
