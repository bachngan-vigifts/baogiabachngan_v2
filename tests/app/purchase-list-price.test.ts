import test from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setupEarly} from '../helpers/purchase-early-fixture.ts';
import {productMovements} from '../../src/modules/catalog/schema.ts';
import {incomingShipments,incomingShipmentLines,supplierReceipts,supplierReceiptLines} from '../../src/modules/suppliers/schema.ts';
test('manager receives latest purchase fallback; staff cannot see it; manual price survives save and approval',async()=>{
 const f=await setupEarly();

  await f.db.update(incomingShipments).set({approvalStatus:'pending',submittedAt:new Date().toISOString()}).where(eq(incomingShipments.id,'a1'));
  await f.db.update(incomingShipmentLines).set({price:null,quantity:1}).where(eq(incomingShipmentLines.id,'line-a1'));
  await f.db.update(incomingShipmentLines).set({price:1000000,purchaseDiscount:58,printFee:0}).where(eq(incomingShipmentLines.id,'line-b1'));
  await f.db.insert(supplierReceipts).values({id:'verified',receiptNo:'VERIFIED',shipmentId:'b1',receivedDate:'2026-12-01',receivedBy:'mgr',clientKey:'verified',createdAt:'2026-12-01'});
  await f.db.insert(supplierReceiptLines).values({receiptId:'verified',lineId:'line-b1',sku:'031106000',goodQty:1});
  for(const [id,price,date] of [['old',300000,'2026-11-01'],['new',420000,'2026-12-01']] as const)
   await f.db.insert(productMovements).values({id,refKey:id==='new'?'receipt:verified:line-b1':id,unit:'Cái',sku:'031106000',kind:'purchase',qty:1,unitPrice:price,occurredAt:date,recordedAt:date});
  const detail=await f.call('/purchase-orders/a1',f.cookies.mgr);assert.equal(detail.status,200);assert.equal(detail.data.purchaseCostFallbacks['031106000'],420000);
  for(const who of ['sa','kt','ncc']){const r=await f.call('/purchase-orders/a1',f.cookies[who]);assert.equal(r.data.purchaseCostFallbacks,undefined);}
  for(const change of [{unit:'Thùng'},{unit:'Cái',printFee:10000},{printFee:0,price:900000}]){
   await f.db.update(incomingShipmentLines).set(change).where(eq(incomingShipmentLines.id,'line-b1'));
   assert.deepEqual((await f.call('/purchase-orders/a1',f.cookies.mgr)).data.purchaseCostFallbacks,{});
  }
  await f.db.update(incomingShipmentLines).set({unit:'Cái',printFee:0,price:1000000}).where(eq(incomingShipmentLines.id,'line-b1'));
  await f.db.update(supplierReceipts).set({cancelledAt:'2026-12-02'}).where(eq(supplierReceipts.id,'verified'));
  assert.deepEqual((await f.call('/purchase-orders/a1',f.cookies.mgr)).data.purchaseCostFallbacks,{});
  await f.db.update(supplierReceipts).set({cancelledAt:null}).where(eq(supplierReceipts.id,'verified'));
  await f.db.insert(productMovements).values({id:'unproven',refKey:'sapo-import-no-receipt',sku:'031106000',unit:'Cái',kind:'purchase',qty:1,unitPrice:100,occurredAt:'2026-12-03',recordedAt:'2026-12-03'});
  assert.deepEqual((await f.call('/purchase-orders/a1',f.cookies.mgr)).data.purchaseCostFallbacks,{});
  await f.db.delete(productMovements).where(eq(productMovements.id,'unproven'));
  const netRows=[{lineId:'line-a1',price:420000,purchaseDiscount:0,taxRate:8,priceBasis:'purchase-net'}];
  const netSaved=await f.call('/purchase-orders/a1/prices',f.cookies.mgr,'POST',{revision:detail.data.revision,lines:netRows});assert.equal(netSaved.status,200);
  const netReopen=await f.call('/purchase-orders/a1',f.cookies.mgr);assert.equal(netReopen.data.purchasePriceBases['line-a1'],'purchase-net');
  for(const endpoint of ['prices','approve'])for(const priceBasis of [undefined,'purchase-net']){
   const bad=await f.call('/purchase-orders/a1/'+endpoint,f.cookies.mgr,'POST',{revision:netReopen.data.revision,lines:[{lineId:'line-a1',price:420000,purchaseDiscount:10,taxRate:8,priceBasis}]});
   assert.equal(bad.status,400,JSON.stringify(bad.data));
  }
  const unchanged=await f.call('/purchase-orders/a1',f.cookies.mgr);assert.equal(unchanged.data.revision,netReopen.data.revision);assert.equal(unchanged.data.lines[0].purchaseDiscount,0);
  const lines=[{lineId:'line-a1',price:900000,purchaseDiscount:10,taxRate:8,priceBasis:'manual'}];
  const saved=await f.call('/purchase-orders/a1/prices',f.cookies.mgr,'POST',{revision:netReopen.data.revision,lines});assert.equal(saved.status,200,JSON.stringify(saved.data));
  const reopened=await f.call('/purchase-orders/a1',f.cookies.mgr);assert.equal(reopened.data.lines[0].price,900000);assert.equal(reopened.data.lines[0].purchaseDiscount,10);assert.equal(reopened.data.purchasePriceBases['line-a1'],'manual');
  const approved=await f.call('/purchase-orders/a1/approve',f.cookies.mgr,'POST',{revision:reopened.data.revision,lines});assert.equal(approved.status,200,JSON.stringify(approved.data));
  assert.equal(approved.data.totals.total,874800);

});
