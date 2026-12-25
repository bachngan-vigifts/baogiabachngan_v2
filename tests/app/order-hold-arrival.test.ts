import {test} from 'node:test';
import assert from 'node:assert/strict';
import {and,eq} from 'drizzle-orm';
import {approveFixtureOrder} from '../helpers/approval-cost-fixture.ts';
import {fixture,ok,sku} from '../helpers/warehouse-lifecycle-fixture.ts';
import {orderStockHolds,salesOrders,salesOrderLines} from '../../src/modules/sales/schema.ts';
import {orderLineSources} from '../../src/modules/suppliers/source-allocation-schema.ts';
import {reservedBySku} from '../../src/modules/sales/api/pos-store.ts';
import {revertSourceReceipt} from '../../src/modules/suppliers/api/source-allocation.ts';

/**
 * Chống bán trùng (anh chốt 25/12/2026):
 *  - Hàng nhận NCC về kho bán, phần không gắn dòng đơn nào, tự giữ bù cho đơn / HĐKT đã duyệt đang thiếu – duyệt sớm trước,
 *    tối đa lượng vừa về; huỷ phiếu nhận thì nhả đúng phần đó.
 *  - Nguồn chọn lúc sinh đơn (đơn mua NCC gắn dòng đơn) về kho khi đơn còn nháp: khoanh luôn cho đơn, đơn khác không lấy được.
 */
type F=Awaited<ReturnType<typeof fixture>>;
const active=async(f:F,orderId:string)=>(await f.db.select().from(orderStockHolds).where(and(eq(orderStockHolds.orderId,orderId),eq(orderStockHolds.status,'active'))));
const heldQty=async(f:F,orderId:string)=>(await active(f,orderId)).reduce((n,h)=>n+h.qty,0);
async function newOrder(f:F,qty:number,approve=true){
 const c=f.cookies;
 const q=ok(await f.call('/quotes',c.emp,'POST',{type:'B2B',quoteNo:'ARR-'+crypto.randomUUID(),customer:'Khách sau',vat:8,rows:[{sku,name:'Bộ trà',unit:'Bộ',qty,price:2000}]}),201);
 ok(await f.call('/quotes/'+q.id+'/approve',c.mgr,'POST',{revision:1}));
 const o=ok(await f.call('/orders',c.emp,'POST',{quoteId:q.id,warehouseId:'vig'}),201);
 if(approve)ok(await approveFixtureOrder(f as any,`/orders/${o.id}/status`,c.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true}));
 return o.id as string;
}
const receive=(f:F,qty:number)=>f.call('/purchase-orders/a1/receipts',f.cookies.kho,'POST',{clientKey:crypto.randomUUID(),warehouse:'KHO VIGIFTS',receivedDate:'2026-10-24',lines:[{lineId:'line-a1',goodQty:qty,damagedQty:0}]});

test('hàng về không gắn đơn: tự giữ bù cho đơn đã duyệt đang thiếu, duyệt sớm trước, tối đa lượng vừa về; huỷ phiếu nhận nhả lại',async()=>{
 const f=await fixture();
 assert.equal(await heldQty(f,f.order.id),0,'duyệt lúc kho hết hàng: chưa giữ được');
 const later=await newOrder(f,4),draft=await newOrder(f,3,false);
 await f.db.update(salesOrders).set({approvedAt:'2026-01-01T00:00:00.000Z'}).where(eq(salesOrders.id,f.order.id));
 await f.db.update(salesOrders).set({approvedAt:'2026-01-02T00:00:00.000Z'}).where(eq(salesOrders.id,later));
 const r=ok(await receive(f,4),201);
 assert.equal(await heldQty(f,f.order.id),4,'đơn duyệt trước nhận trước (cần 5, về 4)');
 assert.equal(await heldQty(f,later),0);assert.equal(await heldQty(f,draft),0,'đơn nháp không giữ bù');
 assert.ok((await active(f,f.order.id)).every(h=>h.expiresAt==='9999-12-31T23:59:59.999Z'&&h.clientKey==='arr:receipt:'+r.receiptId));
 const more=ok(await receive(f,1),201);void more;
 assert.equal(await heldQty(f,f.order.id),5);assert.equal(await heldQty(f,later),0,'đơn đầu đủ rồi mới tới đơn sau');
 assert.equal(((await reservedBySku(f.db,[sku],'vig')).get(sku)??0),5,'phần giữ chặn đơn khác bán trùng');
 // Huỷ phiếu nhận đầu: nhả đúng 4 đã giữ bù từ phiếu đó.
 await f.db.transaction(tx=>revertSourceReceipt(tx as any,'receipt:'+r.receiptId,'mgr'));
 assert.equal(await heldQty(f,f.order.id),1);
});

test('nguồn đơn mua chọn lúc sinh đơn về khi đơn còn nháp: khoanh luôn cho đơn, đơn khác không giữ được phần đó',async()=>{
 const f=await fixture(),c=f.cookies;
 const draft=await newOrder(f,2,false);
 const [line]=await f.db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId,draft));
 ok(await f.call(`/orders/${draft}/sourcing/allocations`,c.emp,'POST',{clientKey:crypto.randomUUID(),orderLineId:line!.id,kind:'purchase',sourceLineId:'line-a1',qty:2}),201);
 ok(await receive(f,2),201);
 assert.equal(await heldQty(f,draft),2,'hàng nguồn về: giữ cho đơn nháp đã chọn nguồn');
 assert.equal((await f.db.select().from(orderLineSources).where(eq(orderLineSources.orderId,draft)))[0]!.status,'fulfilled');
 assert.equal(((await reservedBySku(f.db,[sku],'vig')).get(sku)??0),2,'đơn khác thấy phần này đang giữ');
 assert.equal(await heldQty(f,f.order.id),0,'đơn đã duyệt đang thiếu không lấy được hàng đã khoanh cho đơn khác');
 ok(await approveFixtureOrder(f as any,`/orders/${draft}/status`,c.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true}));
 assert.ok((await active(f,draft)).every(h=>h.expiresAt==='9999-12-31T23:59:59.999Z'));assert.equal(await heldQty(f,draft),2,'duyệt không giữ trùng');
});
