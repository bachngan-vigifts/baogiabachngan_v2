import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {fixture,ok,sku} from '../helpers/warehouse-lifecycle-fixture.ts';
import {postMoves} from '../../src/modules/inventory/api/ledger.ts';
import {incomingShipments} from '../../src/modules/suppliers/schema.ts';

/** Trang Sản phẩm › Tồn theo kho: tồn, đang giao dịch (khớp lượng mọi chỗ bán trừ), đang về, có thể bán, kèm chứng từ. */
test('tồn chi tiết theo kho: đang giao dịch có chứng từ giữ, đang về có đơn mua, có thể bán = tồn − giao dịch; người không mua hàng không thấy chi tiết đơn mua',async()=>{
 const f=await fixture(),c=f.cookies;
 await postMoves(f.db,'mgr',[{sku,warehouseId:'vig',qty:8,kind:'adjust',refType:'adjustment',refId:'stock-8'}]);
 ok(await f.call(`/orders/${f.order.id}/holds`,c.emp,'POST',{clientKey:crypto.randomUUID()}),201);
 await f.db.update(incomingShipments).set({approvalStatus:'approved',receivingWarehouseId:'vig'}).where(eq(incomingShipments.id,'a1'));
 const d=ok(await f.call(`/products/${sku}/stock-detail`,c.mgr));
 const vig=d.warehouses.find((w:any)=>w.id==='vig');
 assert.deepEqual([vig.onHand,vig.held,vig.sellable],[8,5,3],JSON.stringify(vig));
 assert.deepEqual(vig.heldDocs.map((x:any)=>[x.kind,x.qty,x.href.startsWith('#/orders/')]),[['order',5,true]]);
 assert.ok(vig.incoming>=5,'đơn mua a1 đang về kho VIGIFTS');
 assert.ok(vig.incomingDocs.some((x:any)=>x.kind==='purchase'&&x.href==='#/purchases/a1'));
 const other=d.warehouses.find((w:any)=>w.id==='other');assert.deepEqual([other.onHand,other.held,other.sellable],[10,0,10]);
 assert.equal(d.totals.onHand,18);assert.equal(d.totals.sellable,13);
 // Nhân viên kinh doanh: thấy số lượng đang về, không thấy chi tiết đơn mua.
 const emp=ok(await f.call(`/products/${sku}/stock-detail`,c.emp));
 assert.equal(emp.canSeeIncomingDocs,false);assert.deepEqual(emp.warehouses.find((w:any)=>w.id==='vig').incomingDocs,[]);
 assert.equal(emp.warehouses.find((w:any)=>w.id==='vig').incoming,vig.incoming);
 assert.equal((await f.call('/products/khong-co/stock-detail',c.mgr)).status,404);
 assert.equal((await f.call(`/products/${sku}/stock-detail`,'')).status,401);
});
