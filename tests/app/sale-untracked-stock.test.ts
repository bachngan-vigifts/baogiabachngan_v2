import {confirmCartons} from '../helpers/confirm-cartons.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq,sql} from 'drizzle-orm';
import {stockMoves} from '../../src/modules/inventory/schema.ts';
import {quotations} from '../../src/modules/quotes/schema.ts';
import {salesOrders,orderStockHolds} from '../../src/modules/sales/schema.ts';
import {auditLogs} from '../../src/core/db/schema.ts';
import {fixture,ok,photo,sku} from '../helpers/warehouse-lifecycle-fixture.ts';

/** Đơn của fixture thành đơn sinh từ báo giá Sale (B2B + mẫu sale, đủ ảnh thiết kế, giá nhập, NCC). */
async function asSale(f:Awaited<ReturnType<typeof fixture>>){
 const [order]=await f.db.select().from(salesOrders).where(eq(salesOrders.id,f.order.id));
 const [quote]=await f.db.select().from(quotations).where(eq(quotations.id,order!.quoteId!));
 const data=JSON.parse(quote!.data);
 data.template='sale';data.rows=data.rows.map((r:any)=>({...r,discount:0,designImage:true,image:'https://example.test/design.png',costPrice:1000,supplierInfo:'NCC kiểm thử'}));
 await f.db.update(quotations).set({data:JSON.stringify(data)}).where(eq(quotations.id,quote!.id));
 return quote!.id;
}
const movesOf=async(f:Awaited<ReturnType<typeof fixture>>)=>(await f.db.select().from(stockMoves)).filter(m=>m.refType!=='opening');

test('đơn Sale không quản lý tồn: bán khi kho 0, đóng hàng không chọn kho, giao xong, trả hàng không nhập kho; không phát sinh sổ kho',async()=>{
 const f=await fixture(),c=f.cookies;await asSale(f);
 assert.equal(await f.balance(),0);
 // Đơn thường vẫn bị chặn khi chưa xuất kho.
 assert.equal((await f.call(`/deliveries/${f.trip.id}/status`,c.emp,'PUT',{status:'in_transit'})).data.code,'STOCK_NOT_PACKED');
 ok(await f.call(`/orders/${f.order.id}/stock-mode`,c.emp,'POST',{mode:'untracked',reason:'Đơn Sale in ấn'}),403);
 ok(await f.call(`/orders/${f.order.id}/stock-mode`,c.mgr,'POST',{mode:'untracked',reason:'x'}),400);
 const switched=ok(await f.call(`/orders/${f.order.id}/stock-mode`,c.mgr,'POST',{mode:'untracked',reason:'Đơn Sale in ấn, không quản lý tồn'}));
 assert.equal(switched.stockMode,'untracked');
 const [o]=await f.db.select().from(salesOrders).where(eq(salesOrders.id,f.order.id));assert.equal(o!.stockMode,'untracked');assert.equal(o!.holdsStock,false);
 assert.ok((await f.db.select().from(auditLogs)).some(a=>a.action==='stock-mode-untracked'&&a.entityId===f.order.id));
 assert.equal((await f.call(`/orders/${f.order.id}/holds`,c.emp,'POST',{clientKey:crypto.randomUUID()})).data.code,'HOLD_UNTRACKED_ORDER');
 const exportStage=ok(await f.call('/orders/'+f.order.id,c.emp)).progress.stages.find((x:any)=>x.key==='export');
 assert.equal(exportStage.label,'Không quản lý tồn');assert.equal(exportStage.done,true);
 // Đóng hàng: phiếu không cần kho, xác nhận không trừ kho dù kho 0.
 for(const i of [0,1]){
  const slip=await f.pack(i);
  const view=ok(await f.call('/packing/'+slip.id,c.kho));assert.equal(view.requiresWarehouseIssue,false);assert.equal(view.order.stockMode,'untracked');
  ok(await confirmCartons(f.call,'/packing/'+slip.id+'/confirm',c.kho,'POST',{photos:[photo]}));
 }
 assert.equal(await f.balance(),0);assert.deepEqual(await movesOf(f),[]);
 ok(await f.call(`/deliveries/${f.trip.id}/status`,c.emp,'PUT',{status:'in_transit'}));
 ok(await f.call(`/deliveries/${f.trip.id}/status`,c.emp,'PUT',{status:'delivered',carrier:'Xe công ty',shippingFee:50000}));
 assert.equal((await f.db.select().from(salesOrders).where(eq(salesOrders.id,f.order.id)))[0]!.status,'delivered');
 // Không quay lại quản lý tồn sau khi đã đóng / giao.
 assert.equal((await f.call(`/orders/${f.order.id}/stock-mode`,c.mgr,'POST',{mode:'managed',reason:'Thử quay lại quản lý tồn'})).data.code,'STOCK_MODE_ALREADY_FULFILLED');
 // Trả hàng giảm công nợ: không nhập kho, không cần căn cứ nhập.
 const base=`/orders/${f.order.id}/returns`;
 const r=ok(await f.call(base,c.emp,'POST',{key:crypto.randomUUID(),warehouseId:'vig',reason:'Khách trả hàng Sale',purpose:'credit',lines:[{orderLineId:f.lines[0]!.id,qty:1,disposition:'restock'}]}),201);
 ok(await f.call(base+'/'+r.id+'/approve',c.mgr,'POST',{}));
 ok(await f.call(base+'/'+r.id+'/receive',c.emp,'POST',{confirmed:true}));
 assert.equal(await f.balance(),0);assert.deepEqual(await movesOf(f),[]);
 const report=ok(await f.call('/warehouse-workflow-audit'));
 assert.equal(report.dispatchedOrders.rows.some((x:any)=>x.orderId===f.order.id),false);
});

test('đổi chế độ kho: chỉ đơn Sale, không đổi khi đã có bút toán kho; quay lại quản lý tồn trước khi đóng hàng',async()=>{
 const f=await fixture(),c=f.cookies;
 assert.equal((await f.call(`/orders/${f.order.id}/stock-mode`,c.mgr,'POST',{mode:'untracked',reason:'Không phải đơn Sale'})).data.code,'STOCK_MODE_NOT_SALE');
 await asSale(f);
 // Có bút toán xuất thật → giữ managed.
 await f.db.insert(stockMoves).values({id:crypto.randomUUID(),sku,warehouseId:'vig',qty:-1,kind:'issue',refType:'sales_order',refId:f.order.id,refNo:'X',note:'',createdBy:'mgr',createdAt:new Date().toISOString()} as any);
 assert.equal((await f.call(`/orders/${f.order.id}/stock-mode`,c.mgr,'POST',{mode:'untracked',reason:'Đơn Sale in ấn'})).data.code,'STOCK_MODE_HAS_MOVES');
 await f.db.delete(stockMoves).where(eq(stockMoves.refId,f.order.id));
 await f.db.insert(orderStockHolds).values({id:'h1',orderId:f.order.id,orderLineId:f.lines[0]!.id,sku,warehouseId:'vig',qty:1,source:'manual',status:'active',expiresAt:'2999-01-01T00:00:00.000Z',createdBy:'mgr',createdAt:new Date().toISOString()});
 assert.equal(ok(await f.call(`/orders/${f.order.id}/stock-mode`,c.mgr,'POST',{mode:'untracked',reason:'Đơn Sale in ấn'})).releasedHolds,1);
 assert.equal((await f.db.select().from(orderStockHolds).where(eq(orderStockHolds.id,'h1')))[0]!.status,'released');
 ok(await f.call(`/orders/${f.order.id}/stock-mode`,c.mgr,'POST',{mode:'managed',reason:'Lấy hàng từ kho thật'}));
 const [o]=await f.db.select().from(salesOrders).where(eq(salesOrders.id,f.order.id));assert.equal(o!.stockMode,'managed');assert.equal(o!.holdsStock,true);
 assert.equal((await f.call(`/deliveries/${f.trip.id}/status`,c.emp,'PUT',{status:'in_transit'})).data.code,'STOCK_NOT_PACKED');
});

test('đơn Sale mới có hãng trống cần Manager xác minh từng dòng; báo giá Sale không giữ hàng',async()=>{
 const f=await fixture(),c=f.cookies;const quoteId=await asSale(f);
 ok(await f.call(`/orders/${f.order.id}/status`,c.mgr,'PUT',{status:'cancelled'}));
 assert.equal((await f.call(`/quotes/${quoteId}/hold`,c.emp,'POST',{})).data.code,'SALE_UNTRACKED');
 const next=ok(await f.call('/orders',c.emp,'POST',{quoteId,warehouseId:'vig'}),201);
 const detail=ok(await f.call('/orders/'+next.id,c.mgr));
 assert.equal(detail.order.lineInventory,true);
 assert.equal(detail.order.stockMode,'managed');
 assert.ok(detail.lines.length>0);
 let revision=detail.order.revision;
 for(const line of detail.lines){
   assert.equal(line.inventoryPolicy,'review');
   ok(await f.call('/orders/'+next.id+'/exempt-line-stock',c.mgr,'POST',{
     lineId:line.id,revision:revision++,confirmOutsideBrands:true,reason:'Đã đối chiếu hãng ngoài nhóm trên chứng từ thử'
   }));
 }
 const [o]=await f.db.select().from(salesOrders).where(eq(salesOrders.id,next.id));
 assert.equal(o!.stockMode,'untracked');assert.equal(o!.holdsStock,false);
 assert.equal((await f.db.select().from(orderStockHolds).where(eq(orderStockHolds.orderId,next.id))).length,0);
 // Không đẩy Sapo cho đơn Sale (Sapo sẽ tự trừ tồn).
 assert.equal(ok(await f.call('/orders/'+next.id,c.mgr)).order.canCreateSapo,false);
 assert.equal((await f.call('/orders/'+next.id+'/sapo',c.mgr,'POST',{})).data.code,'SAPO_SALE_UNTRACKED');
});

test('migration chuyển đơn Sale chưa có bút toán kho sang không quản lý tồn, giữ nguyên đơn đã có bút toán; chạy lại an toàn',async()=>{
 const {readFileSync}=await import('node:fs');
 const migration=readFileSync(new URL('../../migrations/postgres/20261222090000_sale_untracked_stock.sql',import.meta.url),'utf8');
 const f=await fixture();await asSale(f);
 await f.db.insert(orderStockHolds).values({id:'h-m',orderId:f.order.id,orderLineId:f.lines[0]!.id,sku,warehouseId:'vig',qty:1,source:'manual',status:'active',expiresAt:'2999-01-01T00:00:00.000Z',createdBy:'mgr',createdAt:new Date().toISOString()});
 const client=f.client;
 await client.exec(migration);await client.exec(migration);
 const [o]=await f.db.select().from(salesOrders).where(eq(salesOrders.id,f.order.id));
 assert.equal(o!.stockMode,'untracked');assert.equal(o!.holdsStock,false);
 assert.equal((await f.db.select().from(orderStockHolds).where(eq(orderStockHolds.id,'h-m')))[0]!.status,'released');
 assert.equal((await f.db.select().from(auditLogs)).filter(a=>a.action==='stock-mode-untracked'&&a.entityId===f.order.id).length,1);
 const g=await fixture();await asSale(g);
 await g.db.insert(stockMoves).values({id:crypto.randomUUID(),sku,warehouseId:'vig',qty:-1,kind:'issue',refType:'sales_order',refId:g.order.id,refNo:'X',note:'',createdBy:'mgr',createdAt:new Date().toISOString()} as any);
 await g.client.exec(migration);
 assert.equal((await g.db.select().from(salesOrders).where(eq(salesOrders.id,g.order.id)))[0]!.stockMode,'managed');
});

import {tasks} from '../../src/modules/tasks/schema.ts';
import {orderProgressMarks} from '../../src/modules/sales/schema.ts';
import {warehouseAssignmentHooks} from '../../src/core/contracts/warehouse-source.ts';
import {reconcileTaskSet,reconcileAutoTasks} from '../../src/modules/tasks/api/auto-tasks.ts';

test('Sale: task mẫu và sản xuất cũ không vượt chặn kho, hai tab và replay không ghi lại dấu',async()=>{
 const f=await fixture(),c=f.cookies,id=f.order.id,quoteId=await asSale(f);
 const [quote]=await f.db.select().from(quotations).where(eq(quotations.id,quoteId));
 const data=JSON.parse(quote!.data); data.rows[0].printDescription='In logo thử';
 await f.db.update(quotations).set({data:JSON.stringify(data)}).where(eq(quotations.id,quoteId));
 const mode=async(mode:string)=>ok(await f.call('/orders/'+id+'/stock-mode',c.mgr,'POST',{mode,reason:'Kiểm thử đổi chế độ'}));
 const task=async(key:string)=>(await f.db.select().from(tasks).where(eq(tasks.autoKey,key+':'+id)))[0]!;
 const marks=()=>f.db.select().from(orderProgressMarks).where(eq(orderProgressMarks.orderId,id));
 const done=(t:typeof tasks.$inferSelect,cookie=c.emp)=>f.call('/tasks/'+t.id,cookie,'PUT',{status:'done',revision:t.revision});
 await mode('untracked');await reconcileAutoTasks(f.db);
 const sample=await task('print-sample');assert.equal(sample.status,'todo');
 await mode('managed');
 for(const actor of [c.emp,c.mgr]) assert.equal((await done(sample,actor)).status,409);
 assert.deepEqual(await task('print-sample'),sample);
 await reconcileAutoTasks(f.db);
 assert.equal((await done(sample)).status,409);
 const reminder=await task('sample-source');
 assert.equal((await done(reminder)).status,409);
 assert.deepEqual(await marks(),[]);
 await mode('untracked');await reconcileAutoTasks(f.db);
 const current=await task('print-sample');
 assert.equal((await done(sample)).status,409);
 // Mô phỏng lỗi: DB từ chối dấu mẫu thì thay đổi trạng thái cũng phải rollback.
 await f.db.execute(sql.raw("ALTER TABLE order_progress_marks ADD CONSTRAINT test_reject_sample CHECK (stage <> 'sample')"));
 try {
  assert.equal((await done(current)).status,500);
  assert.deepEqual(await task('print-sample'),current);
  assert.deepEqual(await marks(),[]);
 } finally {await f.db.execute(sql.raw('ALTER TABLE order_progress_marks DROP CONSTRAINT test_reject_sample'));}
 // Tạm dừng lượt tự đóng sau SELECT, để hai tab hoàn thành qua API rồi mới ghi.
 const original=warehouseAssignmentHooks.assignees;
 let recorded:typeof current|undefined;
 try {
  warehouseAssignmentHooks.assignees=async(db,ids)=>{
   if(db===f.db && ids.includes(current.id)){
    warehouseAssignmentHooks.assignees=original;
    const attempts=await Promise.all([done(current),done(current)]);
    assert.ok(attempts.some(a=>a.status===200));
    assert.ok(attempts.every(a=>a.status===409 || a.status===200));
    recorded=await task('print-sample');
    assert.equal(recorded.completedBy,'emp');
    assert.ok(recorded.completedAt);
   }
   return original?.(db,ids)??new Map();
  };
  const stale=await reconcileTaskSet(f.db,new Map(),new Date('2026-01-01T00:00:00Z'),eq(tasks.id,current.id));
  assert.ok(recorded);
  assert.deepEqual(await task('print-sample'),recorded);
  assert.equal(stale.closed,0);
 } finally {warehouseAssignmentHooks.assignees=original;}
 const proof=await marks();assert.deepEqual(proof.map(m=>m.stage),['sample']);
 assert.equal(ok(await done(current)).alreadyApplied,true);
 await reconcileAutoTasks(f.db);
 const production=await task('production');
 await mode('managed');
 assert.equal((await done(production,c.mgr)).status,409);
 assert.equal((await done(production)).status,409);
 assert.deepEqual(await marks(),proof);
 await mode('untracked');
 // Đổi chế độ đồng thời với hoàn thành. Chỉ hai thứ tự tuần tự hợp lệ.
 const [finish]=await Promise.all([done(production),mode('managed')]);
 const afterRace=await marks();
 assert.ok([200,409].includes(finish.status));
 assert.equal(afterRace.filter(m=>m.stage==='production').length,finish.status===200?1:0);
 assert.deepEqual(afterRace.filter(m=>m.stage==='sample'),proof);
 await f.db.update(salesOrders).set({status:'cancelled'}).where(eq(salesOrders.id,id));
 assert.equal((await done(production,c.mgr)).status,409);
 assert.deepEqual(await marks(),afterRace);
 assert.deepEqual(await movesOf(f),[]);
});
