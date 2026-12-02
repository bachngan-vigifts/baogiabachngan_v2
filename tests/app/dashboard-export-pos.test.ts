import {test} from 'node:test';import assert from 'node:assert/strict';
import {setup} from '../helpers/pos-fixture.ts';
import {salesOrders,salesOrderLines} from '../../src/modules/sales/schema.ts';
import {posShifts,posRegisters} from '../../src/modules/sales/pos-schema.ts';
import {eq} from 'drizzle-orm';
test('dashboard export derives POS branch from its register and keeps warehouse distinct',async()=>{
 const f=await setup();await f.open(f.mgr);const [shift]=await f.db.select().from(posShifts),[reg]=await f.db.select().from(posRegisters).where(eq(posRegisters.id,f.registerId));
 const stamp='2026-12-02T01:00:00Z';
 await f.db.insert(salesOrders).values({id:'export-pos',orderNo:'POS-EXPORT',quoteType:'HRC',customerName:'Khách thử',ownerId:'mgr',createdBy:'mgr',orderDate:'2026-12-02',status:'delivered',subtotal:100,total:108,channel:'pos',shiftId:shift!.id,warehouseId:reg!.warehouseId,createdAt:stamp,updatedAt:stamp});
 await f.db.insert(salesOrderLines).values({id:'export-pos-line',orderId:'export-pos',lineNo:1,sku:'ABC',name:'Sản phẩm',qty:1,amount:100,taxRate:8});
 const r=await f.call('/dashboard/export?from=2026-12&to=2026-12',f.mgr);assert.equal(r.status,200,JSON.stringify(r.data));
 const o=r.data.documents.find((d:any)=>d.id==='export-pos');assert.equal(o.branchId,reg!.id);assert.equal(o.branchName,reg!.name);assert.ok(o.warehouseName);assert.equal(o.total,108);assert.equal(r.data.lines.find((l:any)=>l.orderId===o.id).amount,100);
});
