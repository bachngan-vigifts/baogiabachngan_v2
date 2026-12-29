// AUDIT REPRO: hàng về từ đơn mua lập cho báo giá/đơn Y có bị giữ cho đơn X (duyệt sớm hơn) không?
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {and,eq} from 'drizzle-orm';
import {setupEarly} from '../helpers/purchase-early-fixture.ts';
import {approveFixtureOrder} from '../helpers/approval-cost-fixture.ts';
import {products,warehouses} from '../../src/modules/catalog/schema.ts';
import {warehouseSellers} from '../../src/modules/inventory/schema.ts';
import {postMoves} from '../../src/modules/inventory/api/ledger.ts';
import {incomingShipments,supplierOrderSources} from '../../src/modules/suppliers/schema.ts';
import {orderStockHolds,salesOrders} from '../../src/modules/sales/schema.ts';
import {memoryFileStore} from '../../src/core/storage/file-store.ts';
test('PO-a1 lập cho đơn Y; nhận 1.000 → giữ cho ai?',async()=>{
 const {db,call,cookies:c}=await setupEarly({files:memoryFileStore()});const sku='031106000';
 await db.insert(products).values({sku,name:'Cốc',unit:'Cái',brand:'Minh Long',updatedAt:'2026-10-01'});
 await db.insert(warehouses).values({id:'receive',name:'KHO NHẬN',kind:'stock'});
 await db.insert(warehouseSellers).values({warehouseId:'receive',positionId:'warehouse'});
 await db.update(incomingShipments).set({warehouse:'KHO NHẬN'});
 await postMoves(db,'mgr',[{sku,warehouseId:'receive',qty:1,kind:'opening',refType:'opening',refId:'o'}]);
 async function order(n:number){
  const q=await call('/quotes',c.emp,'POST',{type:'HRC',quoteNo:'HRC_F'+n,customer:'K'+n,vat:8,rows:[{name:'Cốc',sku,unit:'Cái',qty:1000,price:10000}]});
  await call('/quotes/'+q.data.id+'/approve',c.mgr,'POST',{revision:1});
  const o=await call('/orders',c.mgr,'POST',{quoteId:q.data.id,warehouseId:'receive'});assert.equal(o.status,201,JSON.stringify(o.data));
  const a=await approveFixtureOrder({db,call},'/orders/'+o.data.id+'/status',c.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});assert.equal(a.status,200,JSON.stringify(a.data));
  return {id:o.data.id,quoteId:q.data.id};
 }
 const X=await order(1); // duyệt trước, KHÔNG có đơn mua
 const Y=await order(2); // đơn mua PO-a1 lập cho báo giá của Y
 await db.insert(supplierOrderSources).values({id:'src-y',shipmentId:'a1',lineId:'line-a1',sourceType:'quote',sourceId:Y.quoteId,sourceNo:'HRC_F2',customerName:'K2',sku,quantity:1000,createdAt:'2026-10-21T00:00:00Z'});
 const r=await call('/purchase-orders/a1/receipts',c.kho,'POST',{clientKey:crypto.randomUUID(),receivedDate:'2026-10-24',warehouse:'KHO NHẬN',lines:[{lineId:'line-a1',goodQty:1000,damagedQty:0}]});
 console.log('FIFO receipt',r.status,JSON.stringify(r.data).slice(0,200));
 const held=async(id:string)=>(await db.select().from(orderStockHolds).where(and(eq(orderStockHolds.orderId,id),eq(orderStockHolds.status,'active')))).reduce((n,h)=>n+h.qty,0);
 console.log('FIFO held X(không mua) =',await held(X.id),' Y(có PO) =',await held(Y.id));
 assert.equal(await held(Y.id)>=999,true,'Hàng mua cho Y bị giữ cho đơn khác');
});
