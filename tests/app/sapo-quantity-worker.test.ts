import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {eq} from 'drizzle-orm';
import {setupWarehouseOps,makeCrm} from '../helpers/warehouse-approval-fixture.ts';
import {salesOrders,salesOrderLines} from '../../src/modules/sales/schema.ts';
import {encryptCookie} from '../../src/modules/integrations/domain/sapo-session.ts';
import {sapoRuntimeSessions} from '../../src/modules/integrations/schema.ts';

/**
 * Chạy script của Madam Sen với API CRM thật (router + CSDL thử) và MỘT đơn Sapo giả dùng chung cho cả hai bên,
 * để bắt chỗ hai phía hiểu khác nhau mà bài thử riêng từng bên không thấy.
 */
const SCRIPT='../../scripts/sapo_order_quantity_from_crm_v1.js';
const {run,crmBase}=await import(SCRIPT) as any;
// `npm test` chỉ nhặt *.test.ts: nạp luôn bộ thử riêng của script để GitHub cũng chạy.
const UNIT='../integrations/sapo-order-quantity-v1.test.mjs';
await import(UNIT);
const SECRET='s'.repeat(40), CRM='https://crm.test/functions/v1/baogia-v2-api';
async function fixture(t:any){
  const f=await setupWarehouseOps(), d=await makeCrm(f,'sapo-worker',2), id=d.order.id;
  await f.db.update(salesOrders).set({sapoOrderId:'4321',sapoOrderCode:'DH-1',sapoPushedAt:new Date().toISOString()}).where(eq(salesOrders.id,id));
  await f.db.insert(sapoRuntimeSessions).values({id:'active',encryptedCookie:await encryptCookie(SECRET,'_admin_session_id=abc'),updatedBy:'mgr',updatedAt:new Date().toISOString()});
  const order:any={id:4321,status:'draft',fulfillment_status:'unshipped',fulfillments:[],invoices:[],einvoice_status:'uncreated',business_version:1,
    order_line_items:[{id:1,variant_id:11,sku:'00123',quantity:2,price:1000,discount_rate:0,discount_value:0,discount_items:[]}]};
  const puts:any[]=[], jobs:any[]=[], stateDir=fs.mkdtempSync(path.join(os.tmpdir(),'sapo-worker-'));
  t.after(()=>fs.rmSync(stateDir,{recursive:true,force:true}));
  let onPut=(body:any)=>{order.order_line_items=body.order_line_items;};
  const sapo=async(url:any,init:any)=>{
    if(!String(url).endsWith('/orders/4321.json'))return new Response('{}',{status:404});
    if(init.method==='PUT'){const b=JSON.parse(init.body).order;puts.push(b);onPut(b);}
    return Response.json({order});
  };
  Object.assign(f.env,{sapoSyncToken:SECRET,sapoFetch:sapo,sapoOrderUpdate:{webhookUrl:'https://n8nthai.moarchvn.com/webhook/crm-sapo-order-quantity-v1',webhookToken:'t'.repeat(40)},
    sapoWebhookFetch:async(_:any,init:any)=>{jobs.push(JSON.parse(init.body));return Response.json({success:true});}});
  const fetchFn=async(url:string,init:any)=>{
    if(!url.startsWith(CRM))return sapo(url,init);
    return f.router.handle(new Request('https://trial.test'+url.slice(CRM.length),{method:init.method,headers:init.headers,body:init.body}),f.env);
  };
  const save=async(qty:number)=>{const {revision,data}=(await f.call('/quotes/'+d.order.quoteId,f.mgr)).data;data.rows[0].qty=qty;return f.call('/quotes/'+d.order.quoteId,f.mgr,'PUT',{revision,data,linkedOrderId:id});};
  const work=(job=jobs.at(-1))=>run({request_id:job.request_id,crm_order_id:job.crm_order_id},{fetchFn,crmOrigin:crmBase(CRM+'/'),crmToken:SECRET,readCookie:()=>'x',sapoRoot:'https://sapo.test/admin',stateDir});
  const state=async()=>(await f.call('/orders/'+id,f.mgr)).data.order.sapoQuantity;
  return {f,id,order,puts,jobs,save,work,state,setPut:(h:(b:any)=>void)=>{onPut=h;}};
}

test('đổi số lượng trên CRM: script sửa đúng đơn Sapo, CRM báo đã khớp, chạy lại không ghi thêm',async t=>{
  const x=await fixture(t);
  assert.equal((await x.save(5)).status,200);
  const r=await x.work();
  assert.deepEqual([r.status,r.result_reported],['updated',true],JSON.stringify(r));
  assert.equal(x.order.order_line_items[0].quantity,5);assert.equal(x.order.order_line_items[0].price,1000);
  assert.equal((await x.state()).status,'updated');
  await x.work();assert.equal(x.puts.length,1);
});

test('script báo lỗi: CRM nhận báo cáo, hiện đúng lý do và cho gửi lại',async t=>{
  const x=await fixture(t);
  await x.save(5);x.order.status='finalized';
  const r=await x.work();
  assert.deepEqual([r.status,r.result_reported],['failed',true],JSON.stringify(r));assert.equal(x.puts.length,0);
  const s=await x.state();assert.deepEqual([s.status,s.canRetry],['failed',true]);assert.match(s.message,/nháp/);
  x.order.status='draft';
  assert.equal((await x.f.call('/orders/'+x.id+'/sapo-quantity',x.f.mgr,'POST',{})).status,200);
  assert.equal((await x.work()).status,'updated');assert.equal((await x.state()).status,'updated');
});

test('Sapo nhận lệnh nhưng không đổi số: không báo khớp; yêu cầu cũ hoặc đơn đã giao thì không đụng Sapo',async t=>{
  const x=await fixture(t);
  await x.save(5);x.setPut(()=>{});
  const r=await x.work();assert.deepEqual([r.status,r.result_reported],['failed',true],JSON.stringify(r));assert.equal((await x.state()).status,'failed');
  const old=x.jobs[0],n=x.puts.length;
  await x.f.call('/orders/'+x.id+'/sapo-quantity',x.f.mgr,'POST',{});
  await x.f.db.update(salesOrderLines).set({deliveredQty:1}).where(eq(salesOrderLines.orderId,x.id));
  await assert.rejects(x.work(),/không xác nhận/);assert.equal(x.puts.length,n);
  assert.equal((await x.work(old)).status,'failed');assert.equal(x.puts.length,n);
});

test('địa chỉ API CRM: nhận đường dẫn Edge Function, từ chối http ngoài máy, đường dẫn lạ, mật khẩu trong địa chỉ',()=>{
  assert.equal(crmBase(CRM),CRM);assert.equal(crmBase('https://crm.test/'),'https://crm.test');assert.equal(crmBase('http://127.0.0.1:1234'),'http://127.0.0.1:1234');
  for(const bad of ['','http://crm.test','https://crm.test/khac',CRM+'/api/staff','https://a:b@crm.test','https://crm.test/?x=1'])assert.throws(()=>crmBase(bad),/CRM_API_ORIGIN/);
});
