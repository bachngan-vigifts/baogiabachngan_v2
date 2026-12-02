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
 const [warehouse]= (await f.client.query<{name:string}>('select name from warehouses where id=$1',[reg!.warehouseId])).rows;assert.ok(warehouse);
 const o=r.data.documents.find((d:any)=>d.id==='export-pos');assert.equal(o.branchId,reg!.id);assert.equal(o.branchName,reg!.name);assert.equal(o.warehouseName,warehouse.name);assert.equal(o.total,108);assert.equal(r.data.lines.find((l:any)=>l.orderId===o.id).amount,100);
 await f.db.update(salesOrders).set({warehouseId:null}).where(eq(salesOrders.id,'export-pos'));
 const withoutWarehouse=await f.call('/dashboard/export?from=2026-12&to=2026-12',f.mgr);assert.equal(withoutWarehouse.status,200);
 const unassigned=withoutWarehouse.data.documents.find((d:any)=>d.id==='export-pos');assert.equal(unassigned.warehouseName,null);assert.equal(unassigned.branchId,reg!.id);assert.equal(unassigned.total,108);
});

test('dashboard.all never bypasses a POS store boundary even for an order owned by the viewer',async()=>{
 const f=await setup();await f.open(f.mgr);const [shift]=await f.db.select().from(posShifts),[reg]=await f.db.select().from(posRegisters).where(eq(posRegisters.id,f.registerId));
 await f.client.query("insert into staff_position_permissions(position_id,permission) values('sales-lock','dashboard.all'),('sales-lock','page.dashboard'),('sales-lock','page.orders') on conflict do nothing");
 await f.db.insert(posRegisters).values({...reg!,id:'foreign-register',name:'Quầy Minh Long'});
 await f.db.insert(posShifts).values({...shift!,id:'foreign-shift',registerId:'foreign-register',openKey:'foreign-shift',closedAt:shift!.openedAt,countedCash:500000,expectedCash:500000,cashDifference:0,reportSnapshot:'{}'});
 const stamp='2026-12-02T01:00:00Z';
 for(const [id,sid,total]of [['mine',shift!.id,100],['foreign','foreign-shift',200]] as const){
  await f.db.insert(salesOrders).values({id,orderNo:id,quoteType:'HRC',customerName:id==='foreign'?'HIDDEN-POS-CUSTOMER':'Mine',ownerId:'emp',createdBy:'emp',orderDate:'2026-12-02',status:'delivered',subtotal:total,total,channel:'pos',shiftId:sid,warehouseId:reg!.warehouseId,createdAt:stamp,updatedAt:stamp});
  await f.db.insert(salesOrderLines).values({id:id+'-line',orderId:id,lineNo:1,sku:id==='foreign'?'HIDDEN-SKU':'SKU',name:id,qty:1,amount:total});
 }
 const {PASSWORD}=await import('../helpers/staff-fixture.ts');const emp=(await f.call('/login','','POST',{email:'emp@x.vn',password:PASSWORD})).cookie;
 assert.equal((await f.call('/orders/foreign',emp)).status,404);assert.equal((await f.call('/orders/mine',emp)).status,200);
 const r=await f.call('/dashboard/export?from=2026-12&to=2026-12',emp);assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.summary.total,300);assert.equal(r.data.summary.branch.length,2);assert.deepEqual(r.data.documents.map((d:any)=>d.id),['mine']);assert.equal(r.data.lines.length,1);assert.equal(r.data.detailScope.excludedCount,1);assert.ok(!JSON.stringify(r.data).includes('HIDDEN-'));
});
