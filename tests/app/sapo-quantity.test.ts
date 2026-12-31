import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setupWarehouseOps,makeCrm} from '../helpers/warehouse-approval-fixture.ts';
import {salesOrders,salesOrderLines} from '../../src/modules/sales/schema.ts';
import {encryptCookie} from '../../src/modules/integrations/domain/sapo-session.ts';
import {sapoOrderStatuses,sapoRuntimeSessions} from '../../src/modules/integrations/schema.ts';
import {salesSapoFallbackItems} from '../../src/modules/sales/api/sapo-push-tracking.ts';

const SECRET='s'.repeat(40), HOOK='https://n8nthai.moarchvn.com/webhook/crm-sapo-order-quantity-v1';
async function fixture(on=true) {
  const f=await setupWarehouseOps(), d=await makeCrm(f,'sapo-qty',2);
  const id=d.order.id, path='/quotes/'+d.order.quoteId;
  await f.db.update(salesOrders).set({sapoOrderId:'4321',sapoOrderCode:'DH-1',sapoPushedAt:new Date().toISOString()}).where(eq(salesOrders.id,id));
  const sent:{url:string;auth:string;body:any}[]=[];
  let reply:()=>Response=()=>Response.json({success:true});
  // Sapo giả: chỉ trả trạng thái đơn; mọi lần gọi được ghi lại để chắc CRM chỉ đọc.
  const reads:string[]=[];let sapo:()=>Response=()=>Response.json({order:{id:4321,status:'draft'}});
  await f.db.insert(sapoRuntimeSessions).values({id:'active',encryptedCookie:await encryptCookie(SECRET,'_admin_session_id=abc'),updatedBy:'mgr',updatedAt:new Date().toISOString()});
  Object.assign(f.env,{sapoFetch:async(url:any,init:any)=>{reads.push(init.method+' '+new URL(String(url)).pathname);return sapo();},sapoSyncToken:SECRET,...(on?{sapoOrderUpdate:{webhookUrl:HOOK,webhookToken:'t'.repeat(40)}}:{}),
    sapoWebhookFetch:async(url:any,init:any)=>{sent.push({url:String(url),auth:init.headers.authorization,body:JSON.parse(init.body)});return reply();}});
  const save=async(edit:(data:any)=>void,who=f.mgr)=>{const {revision,data}=(await f.call(path,f.mgr)).data;edit(data);return f.call(path,who,'PUT',{revision,data,linkedOrderId:id});};
  const machine=async(kind:string,body:object,token=SECRET)=>{const r=await f.router.handle(new Request('https://trial.test/api/staff/integrations/sapo/order-quantity/'+kind,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(body)}),f.env);return {status:r.status,data:await r.json() as any};};
  const state=async()=>(await f.call('/orders/'+id,f.mgr)).data.order.sapoQuantity;
  const age=(minutes:number)=>f.db.update(sapoOrderStatuses).set({updatedAt:new Date(Date.now()-minutes*60_000).toISOString()}).where(eq(sapoOrderStatuses.quoteNumber,'qty:'+id));
  const qty=async()=>(await f.db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId,id)))[0]!.qty;
  return {f,id,save,machine,state,age,qty,sent,reads,setSapo:(r:()=>Response)=>{sapo=r;},setReply:(r:()=>Response)=>{reply=r;}};
}

test('chưa bật luồng n8n: vẫn chặn như cũ, không gửi gì',async()=>{
  const {save,sent,qty}=await fixture(false);
  const r=await save(d=>d.rows[0].qty=3);
  assert.equal(r.status,409);assert.equal(r.data.code,'QUOTE_SAPO_LINKED');assert.equal(await qty(),2);assert.equal(sent.length,0);
});

test('đổi số lượng: gửi luồng riêng, claim lấy số từ CRM, chỉ khớp khi đọc lại đúng',async()=>{
  const {f,id,save,machine,state,qty,sent}=await fixture();
  const r=await save(d=>d.rows[0].qty=3);
  assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.sapoQuantity.status,'updating');assert.equal(await qty(),3);
  assert.equal(sent.length,1);assert.equal(sent[0]!.url,HOOK);assert.equal(sent[0]!.auth,'Bearer '+'t'.repeat(40));
  const body=sent[0]!.body;
  assert.deepEqual([body.event,body.sapo_order_id,body.items.map((i:any)=>[i.sku,i.quantity])],['crm_update_sapo_order_quantity','4321',[['00123',3]]]);
  const job={request_id:body.request_id,crm_order_id:id};
  assert.equal((await machine('claim',job,'x'.repeat(40))).status,401);
  assert.equal((await save(d=>d.rows[0].qty=4)).data.code,'QUOTE_SAPO_LINKED','đang cập nhật thì chưa cho sửa tiếp');
  const claim=await machine('claim',job);
  assert.deepEqual([claim.status,claim.data.ok,claim.data.sapo_order_id,claim.data.items[0].quantity],[200,true,'4321',3]);
  const done=await machine('result',{...job,status:'updated',sapo_order_id:4321,items:[{sku:'00123',quantity:3}]});
  assert.equal(done.data.ok,true);assert.equal((await state()).status,'updated');
  assert.equal((await f.call('/orders/'+id+'/sapo-quantity',f.mgr,'POST',{})).status,409);
  assert.equal((await machine('claim',job)).status,409,'xong rồi thì không sửa lại');
  assert.deepEqual(await salesSapoFallbackItems(f.db as any,new Date(Date.now()+1e9).toISOString()),[],'không lẫn vào hàng chờ TẠO đơn');
});

test('đọc lại sai số lượng, sai đơn, thừa dòng đều là chưa khớp; gửi lại thì yêu cầu cũ hết hiệu lực',async()=>{
  const {f,id,save,machine,state,sent}=await fixture();
  await save(d=>d.rows[0].qty=3);
  const old={request_id:sent[0]!.body.request_id,crm_order_id:id}, good={status:'updated',sapo_order_id:'4321',items:[{sku:'00123',quantity:3}]};
  for(const bad of [{items:[{sku:'00123',quantity:2}]},{sapo_order_id:'9'},{items:[...good.items,{sku:'X',quantity:1}]},{items:undefined}]){
    const r=(await machine('result',{...old,...good,...bad})).data;assert.deepEqual([r.ok,r.status],[true,'failed'],'đã nhận báo cáo nhưng chưa khớp');
  }
  const s=await state();assert.deepEqual([s.status,s.canRetry],['failed',true]);
  assert.equal((await f.call('/orders/'+id+'/sapo-quantity',f.emp,'POST',{})).status,403);
  const again=await f.call('/orders/'+id+'/sapo-quantity',f.mgr,'POST',{});
  assert.equal(again.status,200,JSON.stringify(again.data));assert.equal(sent.length,2);
  assert.notEqual(sent[1]!.body.request_id,old.request_id);
  assert.equal((await machine('claim',old)).data.code,'SAPO_QUANTITY_STALE');
  assert.equal((await machine('result',{...old,...good})).status,409);
});

test('n8n lỗi hoặc mất kết nối: CRM vẫn lưu, báo chưa khớp; quá giờ thì gửi lại được',async()=>{
  const {save,state,setReply,qty,age,f,id}=await fixture();
  setReply(()=>Response.json({success:false},{status:200}));
  const r=await save(d=>d.rows[0].qty=3);
  assert.equal(r.status,200);assert.equal(r.data.sapoQuantity.status,'failed');assert.equal(await qty(),3);
  setReply(()=>{throw Error('mất mạng');});
  assert.match((await save(d=>d.rows[0].qty=4)).data.sapoQuantity.message,/Chưa rõ/);
  setReply(()=>Response.json({success:true}));
  assert.equal((await f.call('/orders/'+id+'/sapo-quantity',f.mgr,'POST',{})).data.sapoQuantity.status,'updating');
  await age(31);
  const s=await state();assert.deepEqual([s.status,s.canRetry],['failed',true]);assert.match(s.message,/Quá thời gian/);
});

test('không gửi khi đổi giá, chiết khấu, sản phẩm, VAT; khi lưu mà không đổi số lượng; khi đã giao hoặc có hoá đơn',async()=>{
  const {f,id,save,sent,machine}=await fixture();
  for(const edit of [(d:any)=>d.rows[0].price=1500,(d:any)=>d.rows[0].discount=10,(d:any)=>d.rows[0].sku='B',(d:any)=>{d.vat=d.vatChoice=10;},(d:any)=>{d.rows[0].qty=3;d.rows[0].price=1500;},(d:any)=>d.rows.push({sku:'B',name:'B',unit:'Cái',qty:1,price:1})])
    assert.equal((await save(edit)).data.code,'QUOTE_SAPO_LINKED');
  assert.equal((await save(d=>d.internalNote='ghi chú')).status,200);
  await f.db.update(salesOrders).set({invoiceStatus:'requested'}).where(eq(salesOrders.id,id));
  assert.match((await save(d=>d.rows[0].qty=3)).data.error,/hoá đơn/);
  await f.db.update(salesOrders).set({invoiceStatus:'none'}).where(eq(salesOrders.id,id));
  await f.db.update(salesOrderLines).set({deliveredQty:1}).where(eq(salesOrderLines.orderId,id));
  assert.match((await save(d=>d.rows[0].qty=3)).data.error,/đã giao/);
  assert.equal(sent.length,0);
  await f.db.update(salesOrderLines).set({deliveredQty:0}).where(eq(salesOrderLines.orderId,id));
  assert.equal((await save(d=>d.rows[0].qty=3)).status,200);
  await f.db.update(salesOrderLines).set({deliveredQty:1}).where(eq(salesOrderLines.orderId,id));
  const claim=await machine('claim',{request_id:sent[0]!.body.request_id,crm_order_id:id});
  assert.equal(claim.data.ok,false,'giao hàng trong lúc chờ thì không sửa Sapo');
});

test('đơn Sapo hết nháp hoặc không đọc được trạng thái: chặn lưu, CRM giữ nguyên, không gửi n8n',async()=>{
  const {f,id,save,sent,reads,qty,setSapo}=await fixture();
  const order=(status:unknown,extra={})=>()=>Response.json({order:{id:4321,status,...extra}});
  const before=(await f.call('/quotes/'+(await f.db.select().from(salesOrders).where(eq(salesOrders.id,id)))[0]!.quoteId,f.mgr)).data.revision;
  for(const [reply,text] of [[order('finalized'),/không còn là đơn nháp/],[order('cancelled'),/không còn là đơn nháp/],[order(undefined),/Không đọc được/],[order('draft',{id:99}),/Không đọc được/],
    [()=>new Response('{}',{status:404}),/Không tìm thấy/],[()=>new Response('{}',{status:400}),/Chưa kiểm tra được/],[()=>new Response('',{status:302,headers:{location:'/admin/login'}}),/hết hạn/]] as [()=>Response,RegExp][]){
    setSapo(reply);const r=await save(d=>d.rows[0].qty=3);
    assert.deepEqual([r.status,r.data.code],[409,'QUOTE_SAPO_LINKED']);assert.match(r.data.error,text);assert.match(r.data.error,/chưa được lưu/);
  }
  assert.equal(await qty(),2);assert.equal(sent.length,0);
  assert.ok(reads.every(r=>r.startsWith('GET ')),'chỉ đọc Sapo');
  assert.equal((await f.call('/quotes/'+(await f.db.select().from(salesOrders).where(eq(salesOrders.id,id)))[0]!.quoteId,f.mgr)).data.revision,before);
  setSapo(order('draft'));assert.equal((await save(d=>d.rows[0].qty=3)).status,200);assert.equal(sent.length,1);
});

test('chưa kết nối Sapo thì chặn; không đổi số lượng hoặc chưa bật thì không hỏi Sapo',async()=>{
  const {f,save,reads,sent}=await fixture();
  assert.equal((await save(d=>d.internalNote='ghi chú')).status,200);assert.equal(reads.length,0);
  await f.db.delete(sapoRuntimeSessions);
  assert.match((await save(d=>d.rows[0].qty=3)).data.error,/Chưa kết nối Sapo/);assert.equal(sent.length,0);
  const off=await fixture(false);await off.save(d=>d.rows[0].qty=3);assert.equal(off.reads.length,0);
});

test('gửi lại cũng bị chặn khi đơn Sapo đã hết nháp',async()=>{
  const {f,id,save,sent,setReply,setSapo}=await fixture();
  setReply(()=>Response.json({success:false}));await save(d=>d.rows[0].qty=3);
  setSapo(()=>Response.json({order:{id:4321,status:'finalized'}}));
  const r=await f.call('/orders/'+id+'/sapo-quantity',f.mgr,'POST',{});
  assert.equal(r.status,409);assert.match(r.data.error,/không còn là đơn nháp/);assert.equal(sent.length,1);
});
