import {eq} from 'drizzle-orm';
import {setupLiquidation} from './liquidation-fixture.ts';
import {salesOrders,salesOrderLines,packingSlips,packingSlipLines} from '../../src/modules/sales/schema.ts';
import {quotations} from '../../src/modules/quotes/schema.ts';
import {products,warehouses} from '../../src/modules/catalog/schema.ts';
import {postMoves} from '../../src/modules/inventory/api/ledger.ts';
const photo='data:image/jpeg;base64,'+'A'.repeat(200);
export async function setupSaleStock(){
 const f=await setupLiquidation();
 await f.db.insert(warehouses).values([{id:'vig',name:'KHO VIGIFTS',kind:'stock'},{id:'other',name:'Kho khác',kind:'stock'}]);
 await f.db.insert(products).values([{sku:'GIFT',name:'Quà tặng',brand:'Thiên Long',unit:'Cái',updatedAt:f.stamp},{sku:'LOCK',name:'Bình giữ nhiệt',brand:'Lock&Lock',unit:'Cái',updatedAt:f.stamp}]);
 await postMoves(f.db,'mgr',[{sku:'LOCK',warehouseId:'vig',qty:10,kind:'opening',refType:'opening',refId:'opening'}]);
 await f.db.insert(quotations).values({id:'sale-quote',creatorId:'emp',quoteNo:'SALE_TEST',quoteType:'B2B',customer:'Khách giả',approvalStatus:'approved',data:JSON.stringify({type:'B2B',template:'sale',rows:[]}),createdAt:f.stamp,updatedAt:f.stamp});
 await f.db.update(salesOrders).set({quoteId:'sale-quote',quoteType:'B2B',warehouseId:'vig'}).where(eq(salesOrders.id,'liq-order'));
 await f.db.update(salesOrderLines).set({sku:'GIFT',name:'Quà tặng',unit:'Cái',qty:27}).where(eq(salesOrderLines.id,'liq-service'));
 await f.db.insert(packingSlips).values({id:'sale-slip',orderId:'liq-order',slipNo:'DG_TEST',source:'other',status:'sent',createdBy:'emp',createdAt:f.stamp,updatedAt:f.stamp});
 await f.db.insert(packingSlipLines).values({id:'gift-line',slipId:'sale-slip',orderLineId:'liq-service',sku:'GIFT',name:'Quà tặng',qty:27});
 return {...f,confirm:()=>f.call('/packing/sale-slip/confirm',f.mgr,'POST',{warehouseId:'vig',photos:[photo]})};
}
