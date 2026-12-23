import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {orderLineSources} from '../../src/modules/suppliers/source-allocation-schema.ts';
import {incomingShipments,incomingShipmentLines} from '../../src/modules/suppliers/schema.ts';
import {stockTransfers} from '../../src/modules/inventory/schema.ts';
import {salesOrders} from '../../src/modules/sales/schema.ts';
import {fixture,ok,sku} from '../helpers/warehouse-lifecycle-fixture.ts';

type F=Awaited<ReturnType<typeof fixture>>;
const po=(f:F,line:number,qty:number,cookie=f.cookies.mgr)=>f.call('/purchase-orders',cookie,'POST',{clientKey:crypto.randomUUID(),orders:[{supplierId:'a',receivingWarehouseId:'vig',warehouse:'KHO VIGIFTS',note:'Lập từ hồ sơ',
 lines:[{sku,name:'Bộ trà',unit:'Bộ',quantity:qty,sources:[{type:'order',id:f.order.id,quantity:qty,orderLineId:f.lines[line]!.id}]}]}]});
const shipments=async(f:F)=>(await f.db.select().from(incomingShipments)).length;

test('lập nháp đơn mua từ hồ sơ: tạo đơn mua nháp và gắn ngay cho đúng dòng; vượt nhu cầu thì không tạo gì',async()=>{
 const f=await fixture(),before=await shipments(f);
 const r=ok(await po(f,1,3),201);
 const [ship]=await f.db.select().from(incomingShipments).where(eq(incomingShipments.id,r.ids[0]));
 assert.equal(ship!.approvalStatus,'pending');assert.equal(ship!.receivingWarehouseId,'vig');
 const [pl]=await f.db.select().from(incomingShipmentLines).where(eq(incomingShipmentLines.shipmentId,ship!.id));
 const alloc=await f.db.select().from(orderLineSources).where(eq(orderLineSources.sourceLineId,pl!.id));
 assert.deepEqual(alloc.map(a=>[a.orderLineId,a.qty,a.kind,a.status]),[[f.lines[1]!.id,3,'purchase','active']]);
 const view=ok(await f.call(`/orders/${f.order.id}/sourcing`,f.cookies.emp));
 const line1=view.lines.find((l:any)=>l.lineId===f.lines[1]!.id);
 assert.equal(line1.pending,3);assert.equal(line1.toAdd,0,'đã lập đủ thì không gợi ý lập thêm');
 const n=await shipments(f);
 assert.equal((await po(f,1,1)).data.code,'SOURCE_OVER_NEED');
 assert.equal(await shipments(f),n,'lỗi phân bổ → không có đơn mua nào được tạo');
 assert.equal(n,before+1);
});

test('xin điều chuyển từ hồ sơ: phiếu chờ duyệt và gắn ngay; vượt số trên phiếu hoặc sai kho thì không tạo phiếu',async()=>{
 const f=await fixture(),c=f.cookies;
 const body=(qty:number,alloc:number,to='vig')=>({clientKey:crypto.randomUUID(),fromWarehouseId:'other',toWarehouseId:to,reason:'Hàng cho đơn',lines:[{sku,qty}],allocations:[{orderId:f.order.id,orderLineId:f.lines[0]!.id,sku,qty:alloc}]});
 const t=ok(await f.call('/stock-transfers',c.emp,'POST',body(2,2)),201);
 assert.equal(t.status,'pending');
 const view=ok(await f.call(`/orders/${f.order.id}/sourcing`,c.emp));
 assert.equal(view.lines.find((l:any)=>l.lineId===f.lines[0]!.id).pending,2);
 assert.ok(view.transferFrom.some((w:any)=>w.warehouseId==='other'&&w.stock[sku]>0),'giao diện biết kho khác còn hàng');
 const count=async()=>(await f.db.select().from(stockTransfers)).length,n=await count();
 assert.equal((await f.call('/stock-transfers',c.emp,'POST',body(1,2))).status,400);
 assert.equal((await f.call('/stock-transfers',c.emp,'POST',{...body(1,1),fromWarehouseId:'vig',toWarehouseId:'other'})).data.code,'SOURCE_WAREHOUSE_MISMATCH');
 assert.equal(await count(),n,'không có phiếu thừa');
});

test('đơn Sale: lập nháp đơn mua có gắn dòng bị từ chối, không tạo đơn mua',async()=>{
 const f=await fixture(),before=await shipments(f);
 await f.db.update(salesOrders).set({stockMode:'untracked'}).where(eq(salesOrders.id,f.order.id));
 assert.equal((await po(f,0,1)).data.code,'SOURCE_UNTRACKED_ORDER');
 assert.equal(await shipments(f),before);
});
