import test from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setupEarly} from '../helpers/purchase-early-fixture.ts';
import {productMovements} from '../../src/modules/catalog/schema.ts';
import {incomingShipments,incomingShipmentLines} from '../../src/modules/suppliers/schema.ts';
test('manager receives latest purchase fallback; staff cannot see it; manual price survives save and approval',async()=>{
 const f=await setupEarly();

  await f.db.update(incomingShipments).set({approvalStatus:'pending',submittedAt:new Date().toISOString()}).where(eq(incomingShipments.id,'a1'));
  await f.db.update(incomingShipmentLines).set({price:null,quantity:1}).where(eq(incomingShipmentLines.id,'line-a1'));
  for(const [id,price,date] of [['old',300000,'2026-11-01'],['new',420000,'2026-12-01']] as const)
   await f.db.insert(productMovements).values({id,refKey:id,sku:'031106000',kind:'purchase',qty:1,unitPrice:price,occurredAt:date,recordedAt:date});
  const detail=await f.call('/purchase-orders/a1',f.cookies.mgr);assert.equal(detail.status,200);assert.equal(detail.data.purchaseCostFallbacks['031106000'],420000);
  for(const who of ['sa','kt','ncc']){const r=await f.call('/purchase-orders/a1',f.cookies[who]);assert.equal(r.data.purchaseCostFallbacks,undefined);}
  const lines=[{lineId:'line-a1',price:900000,purchaseDiscount:10,taxRate:8}];
  const saved=await f.call('/purchase-orders/a1/prices',f.cookies.mgr,'POST',{revision:detail.data.revision,lines});assert.equal(saved.status,200,JSON.stringify(saved.data));
  const reopened=await f.call('/purchase-orders/a1',f.cookies.mgr);assert.equal(reopened.data.lines[0].price,900000);assert.equal(reopened.data.lines[0].purchaseDiscount,10);
  const approved=await f.call('/purchase-orders/a1/approve',f.cookies.mgr,'POST',{revision:reopened.data.revision,lines});assert.equal(approved.status,200,JSON.stringify(approved.data));
  assert.equal(approved.data.totals.total,874800);

});
