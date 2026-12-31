import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {and,eq} from 'drizzle-orm';
import {orderLineSources} from '../../src/modules/suppliers/source-allocation-schema.ts';
import {supplierOrderSources,incomingShipments,incomingShipmentLines} from '../../src/modules/suppliers/schema.ts';
import {orderStockHolds,salesOrders,salesOrderLines} from '../../src/modules/sales/schema.ts';
import {revertSourceReceipt} from '../../src/modules/suppliers/api/source-allocation.ts';
import {lineCoverage,arrivesInTime,purchaseState} from '../../src/modules/suppliers/domain/source-coverage.ts';
import {fixture,ok,sku} from '../helpers/warehouse-lifecycle-fixture.ts';

type F=Awaited<ReturnType<typeof fixture>>;
const allocate=(f:F,line:number,qty:number,extra:Record<string,unknown>={},cookie=f.cookies.emp)=>f.call(`/orders/${f.order.id}/sourcing/allocations`,cookie,'POST',
 {clientKey:crypto.randomUUID(),orderLineId:f.lines[line]!.id,kind:'purchase',sourceLineId:'line-a1',qty,...extra});
const active=async(f:F)=>(await f.db.select().from(orderLineSources).where(eq(orderLineSources.orderId,f.order.id))).filter(a=>a.status==='active');

test('độ phủ: kịp hạn = về trước ngày giao ≥ 2 ngày; chờ / trễ / nguồn thiếu không gợi ý lập thêm',()=>{
 assert.equal(arrivesInTime('2026-12-28','2026-12-30'),true);assert.equal(arrivesInTime('2026-12-29','2026-12-30'),false);assert.equal(arrivesInTime(null,'2026-12-30'),false);
 const facts={exists:true,cancelled:false,approved:true,submitted:true,supplierConfirmed:true,arrivalDate:'2026-12-20',overAllocated:false};
 assert.equal(purchaseState(facts,'2026-12-30'),'purchase_on_time');assert.equal(purchaseState({...facts,supplierConfirmed:false},'2026-12-30'),'purchase_pending');
 assert.equal(purchaseState({...facts,overAllocated:true},'2026-12-30'),'source_short');
 // Ví dụ 1.000 ly: 300 giữ, 200 điều chuyển đã duyệt, 150 NCC kịp hạn, 100 chờ duyệt mua → chưa bảo đảm 350, cần lập thêm 250.
 const c=lineCoverage({lineId:'l',qty:1000,deliveredQty:0,issued:0,held:300},[{orderLineId:'l',open:200,state:'transfer_confirmed'},{orderLineId:'l',open:150,state:'purchase_on_time'},{orderLineId:'l',open:100,state:'purchase_pending'}]);
 assert.equal(c.secured,650);assert.equal(c.unsecured,350);assert.equal(c.pending,100);assert.equal(c.toAdd,250);
});

test('phân bổ theo từng dòng cùng SKU, chặn vượt sức chứa nguồn và vượt nhu cầu dòng; gửi lặp không phân bổ thêm',async()=>{
 const f=await fixture();
 const key=crypto.randomUUID();
 const first=ok(await allocate(f,0,2,{clientKey:key}),201);
 assert.equal(ok(await allocate(f,0,2,{clientKey:key}),201).id,first.id,'gửi lặp trả kết quả cũ');
 assert.equal((await allocate(f,0,2,{clientKey:key,qty:1})).status,409,'cùng mã khác nội dung bị chặn');
 assert.equal((await allocate(f,0,1)).data.code,'SOURCE_OVER_NEED','dòng 2 bộ đã đủ nguồn');
 ok(await allocate(f,1,3),201);
 assert.equal((await active(f)).length,2);
 assert.deepEqual((await active(f)).map(a=>a.orderLineId).sort(),[f.lines[0]!.id,f.lines[1]!.id].sort(),'mỗi dòng một phân bổ riêng, không gộp theo SKU');
 // Nguồn 5 đã hết: đơn khác cùng nguồn bị chặn.
 await f.db.update(incomingShipmentLines).set({quantity:6}).where(eq(incomingShipmentLines.id,'line-a1'));
 const view=ok(await f.call(`/orders/${f.order.id}/sourcing`,f.cookies.emp));
 const line0=view.lines.find((l:any)=>l.lineId===f.lines[0]!.id);
 assert.equal(line0.remaining,2);assert.equal(line0.pending,2,'NCC chưa xác nhận: đang chờ');assert.equal(line0.toAdd,0);assert.equal(line0.secured,0);
 const managerView=ok(await f.call(`/orders/${f.order.id}/sourcing`,f.cookies.mgr));
 assert.equal(managerView.candidates.find((x:any)=>x.sourceLineId==='line-a1').purchaseId,'a1');
 assert.equal(view.candidates.find((x:any)=>x.sourceLineId==='line-a1').free,1);
 await f.db.update(incomingShipmentLines).set({quantity:4}).where(eq(incomingShipmentLines.id,'line-a1'));
 const short=ok(await f.call(`/orders/${f.order.id}/sourcing`,f.cookies.emp));
 assert.ok(short.allocations.every((a:any)=>a.state==='source_short'),'NCC giảm: không tự cắt, báo thiếu');
 assert.equal((await active(f)).length,2);
 assert.ok(short.lines.some((l:any)=>l.warnings.length));
});

test('hai người phân bổ cùng lúc không vượt nguồn',async()=>{
 const f=await fixture();
 await f.db.update(incomingShipmentLines).set({quantity:3}).where(eq(incomingShipmentLines.id,'line-a1'));
 const rs=await Promise.all([allocate(f,1,2),allocate(f,1,2,{},f.cookies.mgr)]);
 assert.deepEqual(rs.map(r=>r.status).sort(),[201,409]);
 assert.equal((await active(f)).reduce((n,a)=>n+a.qty,0),2);
});

test('nhận hàng NCC về đúng kho bán tự giữ hàng cho dòng đã phân bổ; huỷ phiếu nhận trả lại; huỷ đơn giải phóng phân bổ',async()=>{
 const f=await fixture(),c=f.cookies;
 ok(await allocate(f,0,2),201);ok(await allocate(f,1,2),201);
 const receipt=ok(await f.call('/purchase-orders/a1/receipts',c.kho,'POST',{clientKey:crypto.randomUUID(),warehouse:'KHO VIGIFTS',receivedDate:'2026-10-24',lines:[{lineId:'line-a1',goodQty:3,damagedQty:0}]}),201);
 const holds=await f.db.select().from(orderStockHolds).where(eq(orderStockHolds.orderId,f.order.id));
 assert.deepEqual(holds.filter(h=>h.status==='active').map(h=>[h.orderLineId,h.qty]),[[f.lines[0]!.id,2],[f.lines[1]!.id,1]],'theo thứ tự phân bổ, tối đa lượng nhận');
 const rows=await f.db.select().from(orderLineSources).where(eq(orderLineSources.orderId,f.order.id));
 assert.equal(rows.find(a=>a.orderLineId===f.lines[0]!.id)!.status,'fulfilled');
 assert.equal(rows.find(a=>a.orderLineId===f.lines[1]!.id)!.fulfilledQty,1);
 const view=ok(await f.call(`/orders/${f.order.id}/sourcing`,c.emp));
 assert.equal(view.lines.find((l:any)=>l.lineId===f.lines[0]!.id).held,2);
 await f.db.transaction(tx=>revertSourceReceipt(tx as any,'receipt:'+receipt.receiptId,'mgr'));
 assert.equal((await f.db.select().from(orderStockHolds).where(and(eq(orderStockHolds.orderId,f.order.id),eq(orderStockHolds.status,'active')))).length,0);
 assert.equal((await active(f)).length,2,'phân bổ mở lại');
 ok(await f.call(`/orders/${f.order.id}/status`,c.mgr,'PUT',{status:'cancelled'}));
 const after=await f.db.select().from(orderLineSources).where(eq(orderLineSources.orderId,f.order.id));
 assert.ok(after.every(a=>a.status==='released'&&a.releasedReason.startsWith('Huỷ')));
});

test('điều chuyển: chỉ về đúng kho bán; huỷ phiếu trả phân bổ; nhận xong tự giữ hàng',async()=>{
 const f=await fixture(),c=f.cookies;
 const make=async()=>ok(await f.call('/stock-transfers',c.mgr,'POST',{fromWarehouseId:'other',toWarehouseId:'vig',reason:'Hàng cho đơn',lines:[{sku,qty:3}],mode:'approve'}),201);
 const t=await make();
 const [tl]=await f.db.select().from((await import('../../src/modules/inventory/schema.ts')).stockTransferLines).where(eq((await import('../../src/modules/inventory/schema.ts')).stockTransferLines.transferId,t.id));
 ok(await allocate(f,1,3,{kind:'transfer',sourceLineId:tl!.id}),201);
 const view=ok(await f.call(`/orders/${f.order.id}/sourcing`,c.emp));
 assert.equal(view.lines.find((l:any)=>l.lineId===f.lines[1]!.id).secured,3,'điều chuyển đã duyệt = bảo đảm');
 ok(await f.call(`/stock-transfers/${t.id}/cancel`,c.mgr,'POST',{revision:t.revision??1,reason:'Không cần nữa'}));
 assert.equal((await active(f)).length,0);
 // Phiếu mới: chuyển rồi nhận xong → tự giữ hàng tại kho bán cho đúng dòng.
 const t2=await make();
 const [tl2]=await f.db.select().from((await import('../../src/modules/inventory/schema.ts')).stockTransferLines).where(eq((await import('../../src/modules/inventory/schema.ts')).stockTransferLines.transferId,t2.id));
 ok(await allocate(f,1,3,{kind:'transfer',sourceLineId:tl2!.id}),201);
 const v1=ok(await f.call(`/stock-transfers/${t2.id}`,c.mgr));ok(await f.call(`/stock-transfers/${t2.id}/ship`,c.mgr,'POST',{revision:v1.revision}));
 const v2=ok(await f.call(`/stock-transfers/${t2.id}`,c.mgr));
 ok(await f.call(`/stock-transfers/${t2.id}/receive`,c.mgr,'POST',{revision:v2.revision,lines:v2.lines.map((l:any)=>({sku:l.sku,qty:l.qty}))}));
 const held=await f.db.select().from(orderStockHolds).where(and(eq(orderStockHolds.orderId,f.order.id),eq(orderStockHolds.status,'active')));
 assert.deepEqual(held.map(h=>[h.orderLineId,h.qty,h.warehouseId]),[[f.lines[1]!.id,3,'vig']]);
 // Sai kho đến bị chặn.
 const wrong=ok(await f.call('/stock-transfers',c.mgr,'POST',{fromWarehouseId:'vig',toWarehouseId:'other',reason:'Kho khác',lines:[{sku,qty:1}],mode:'approve'}),201);
 const inv=await import('../../src/modules/inventory/schema.ts');
 const [wl]=await f.db.select().from(inv.stockTransferLines).where(eq(inv.stockTransferLines.transferId,wrong.id));
 assert.equal((await allocate(f,1,1,{kind:'transfer',sourceLineId:wl!.id})).data.code,'SOURCE_WAREHOUSE_MISMATCH');
});

test('đơn Sale không phân bổ; người khác không phải Manager không huỷ được phân bổ',async()=>{
 const f=await fixture(),c=f.cookies;
 const a=ok(await allocate(f,0,1),201);
 const other=await f.call(`/orders/${f.order.id}/sourcing/allocations/${a.id}/release`,c.sa,'POST',{reason:'Thử huỷ hộ'});
 assert.notEqual(other.status,200);
 ok(await f.call(`/orders/${f.order.id}/sourcing/allocations/${a.id}/release`,c.emp,'POST',{reason:'Không dùng nguồn này'}));
 await f.db.update(salesOrders).set({stockMode:'untracked'}).where(eq(salesOrders.id,f.order.id));
 assert.equal((await allocate(f,0,1)).data.code,'SOURCE_UNTRACKED_ORDER');
 assert.equal(ok(await f.call(`/orders/${f.order.id}/sourcing`,c.emp)).untracked,true);
});

test('migration chỉ chuyển liên kết đơn mua cũ khi rõ ràng (đúng một dòng cùng SKU), chạy lại an toàn',async()=>{
 const migration=readFileSync(new URL('../../migrations/postgres/20261223090000_order_line_sources.sql',import.meta.url),'utf8');
 const f=await fixture(),client=f.client;
 await f.db.insert(supplierOrderSources).values({id:'old-link',shipmentId:'a1',lineId:'line-a1',sourceType:'order',sourceId:f.order.id,sourceNo:'DH',sku,quantity:2,createdAt:new Date().toISOString()});
 await client.exec(migration);
 assert.equal((await f.db.select().from(orderLineSources)).length,0,'hai dòng cùng SKU: mơ hồ, không đoán');
 await f.db.update(salesOrderLines).set({sku:'KHAC'}).where(eq(salesOrderLines.id,f.lines[1]!.id));
 await client.exec(migration);await client.exec(migration);
 const rows=await f.db.select().from(orderLineSources);
 assert.equal(rows.length,1);assert.equal(rows[0]!.orderLineId,f.lines[0]!.id);assert.equal(rows[0]!.qty,2);
 await f.db.update(incomingShipments).set({cancelledAt:new Date().toISOString()}).where(eq(incomingShipments.id,'a1'));
});

test('sửa báo giá làm giảm dòng đơn dưới lượng đã phân bổ bị chặn; huỷ phân bổ rồi sửa được',async()=>{
 const f=await fixture(),c=f.cookies;
 // Bỏ chuyến giao của fixture để chỉ còn phân bổ nguồn là lý do chặn.
 await f.db.update((await import('../../src/modules/sales/schema.ts')).deliveries).set({status:'cancelled'});
 const a=ok(await allocate(f,1,3),201);
 const [o]=await f.db.select().from(salesOrders).where(eq(salesOrders.id,f.order.id));
 const edit=async()=>{const v=ok(await f.call('/quotes/'+o!.quoteId,c.mgr));v.data.rows[1].qty=1;return f.call('/quotes/'+o!.quoteId,c.mgr,'PUT',{revision:v.revision,data:v.data});};
 const blocked=await edit();
 assert.equal(blocked.status,409,JSON.stringify(blocked.data));assert.equal(blocked.data.code,'ORDER_LINE_IN_USE');
 assert.equal((await f.db.select().from(salesOrderLines).where(eq(salesOrderLines.id,f.lines[1]!.id)))[0]!.qty,3);
 ok(await f.call(`/orders/${f.order.id}/sourcing/allocations/${a.id}/release`,c.emp,'POST',{reason:'Khách giảm số lượng'}));
 ok(await edit());
 assert.equal((await f.db.select().from(salesOrderLines).where(eq(salesOrderLines.id,f.lines[1]!.id)))[0]!.qty,1);
});

import { RULES } from '../../src/modules/tasks/api/auto-tasks.ts';
import { quotations } from '../../src/modules/quotes/schema.ts';
test('nguồn mẫu chỉ nhắc bên mua theo phân bổ đang mở, không lộ đơn bán hay nhân đôi khi trùng SKU', async()=>{
 const f=await fixture();
 ok(await allocate(f,0,2),201);ok(await allocate(f,1,3),201);
 const [order]=await f.db.update(salesOrders).set({expectedDeliveryDate:'2026-12-30'}).where(eq(salesOrders.id,f.order.id)).returning();
 const [q]=await f.db.select().from(quotations).where(eq(quotations.id,order!.quoteId!));
 const data=JSON.parse(q!.data);data.rows[0].printDescription='In logo';
 await f.db.update(quotations).set({data:JSON.stringify(data)}).where(eq(quotations.id,q!.id));
 const buyer=async()=> (await RULES.productionSteps!(f.db,'2026-12-25')).filter(t=>t.source==='purchase');
 const result=await buyer();
 assert.deepEqual(result.map(t=>[t.assigneeId,t.link,t.dueDate]),[['mgr','#/purchases/a1','2026-12-24']]);
 assert.ok(!JSON.stringify(result).includes(order!.customerName));
 for(const a of await active(f)) ok(await f.call(`/orders/${f.order.id}/sourcing/allocations/${a.id}/release`,f.cookies.emp,"POST",{reason:"Không dùng nguồn này"}));
 assert.deepEqual(await buyer(),[]);
});
