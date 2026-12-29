// AUDIT REPRO E: PO 8.000 đã dành 1.300 cho PXH (NCC xác nhận). Kho nhận toàn bộ PO bằng phiếu nhập thường.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {and,eq} from 'drizzle-orm';
import {setupEarly} from '../helpers/purchase-early-fixture.ts';
import {products,warehouses} from '../../src/modules/catalog/schema.ts';
import {warehouseSellers,stockBalances} from '../../src/modules/inventory/schema.ts';
import {postMoves} from '../../src/modules/inventory/api/ledger.ts';
import {incomingShipments} from '../../src/modules/suppliers/schema.ts';
test('E: PXH 1.300 accepted + nhập thường 8.000',async()=>{
 const f=await setupEarly(),c=f.cookies,sku='031106000';
 await f.db.insert(products).values({sku,name:'Ly',unit:'Cái',updatedAt:'2026-10-01T00:00:00Z'});
 await f.db.insert(warehouses).values({id:'receive',name:'KHO NHẬN',kind:'stock'});
 await f.db.insert(warehouseSellers).values({warehouseId:'receive',positionId:'warehouse'});await f.db.update(incomingShipments).set({warehouse:'KHO NHẬN'});
 await postMoves(f.db,'mgr',[{sku,warehouseId:'receive',qty:0.001,kind:'opening',refType:'opening',refId:'opening'}]).catch(()=>{});
 const r=await f.call('/purchase-early-requests',c.mgr,'POST',{clientKey:crypto.randomUUID(),pickupDate:'2026-10-24',scope:{supplierId:'a'},submit:true,lines:[{sku,quantity:1300,sourceOrders:[{orderNo:'PO-a1',supplierOrderNo:'',quantity:1300}]}]});
 const line=r.data.request.lines[0];
 const acc=await f.call('/purchase-early-request-lines/'+line.id+'/manager-confirm',c.mgr,'POST',{supplierId:'a'});
 const normal=await f.call('/purchase-orders/a1/receipts',c.kho,'POST',{clientKey:crypto.randomUUID(),receivedDate:'2026-10-24',warehouse:'KHO NHẬN',lines:[{lineId:'line-a1',goodQty:8000,damagedQty:0}]});
 assert.equal(normal.status,409);assert.equal(normal.data.code,'EARLY_RECEIPT_RESERVED');
 const early=await f.call('/purchase-orders/a1/receipts',c.kho,'POST',{clientKey:crypto.randomUUID(),earlyRequestId:r.data.id,receivedDate:'2026-10-24',warehouse:'KHO NHẬN',lines:[{lineId:'line-a1',goodQty:1300,damagedQty:0}]});
 const bal=(await f.db.select().from(stockBalances).where(and(eq(stockBalances.sku,sku),eq(stockBalances.warehouseId,'receive'))))[0]?.qty;
 const listed=(await f.call('/purchase-early-requests?id='+r.data.id,c.mgr)).data.requests[0].lines[0].allocations[0];
 assert.equal(early.status,201,JSON.stringify(early.data));
 assert.equal(listed.receivedQty,1300);
 assert.equal(listed.receivedElsewhere,0);
 assert.equal(bal,1300.001);
});
