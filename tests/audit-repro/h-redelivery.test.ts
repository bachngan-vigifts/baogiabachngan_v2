// AUDIT REPRO H: đã xuất, huỷ lịch giao, lập lịch lại — có xuất kho lần hai hoặc bị kẹt không?
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {and,eq} from 'drizzle-orm';
import {setupEarly} from '../helpers/purchase-early-fixture.ts';
import {approveFixtureOrder} from '../helpers/approval-cost-fixture.ts';
import {confirmCartons} from '../helpers/confirm-cartons.ts';
import {products,warehouses} from '../../src/modules/catalog/schema.ts';
import {postMoves} from '../../src/modules/inventory/api/ledger.ts';
import {stockBalances} from '../../src/modules/inventory/schema.ts';
import {memoryFileStore} from '../../src/core/storage/file-store.ts';
test('H',async()=>{
 const {db,call,cookies:c}=await setupEarly({files:memoryFileStore()});const sku='031106000';
 await db.insert(products).values({sku,name:'Cốc',unit:'cái',brand:'Minh Long',updatedAt:'2026-10-01'});
 await db.insert(warehouses).values({id:'receive',name:'Kho receive',kind:'stock'});
 await postMoves(db,'mgr',[{sku,warehouseId:'receive',qty:5000,kind:'opening',refType:'opening',refId:'o'}]);
 const q=await call('/quotes',c.emp,'POST',{type:'HRC',quoteNo:'HRC_H',customer:'K',vat:8,rows:[{name:'Cốc',sku,unit:'cái',qty:3800,price:10000}]});
 await call('/quotes/'+q.data.id+'/approve',c.mgr,'POST',{revision:1});
 const o=(await call('/orders',c.mgr,'POST',{quoteId:q.data.id,warehouseId:'receive'})).data.id;
 await approveFixtureOrder({db,call},'/orders/'+o+'/status',c.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});
 const lines=(await call('/orders/'+o+'/packing',c.mgr)).data.lines;
 const d1=await call('/deliveries',c.mgr,'POST',{orderId:o,plannedDate:'2030-01-15',lines:[{orderLineId:lines[0].id,qty:3800}]});
 const made=await call('/orders/'+o+'/packing',c.mgr,'POST',{allocations:[{orderLineId:lines[0].id,qty:3800,source:'warehouse'}]});
 for(const p of made.data.slips){await call('/packing/'+p.id+'/send',c.mgr,'POST',{});const r=await confirmCartons(call,'/packing/'+p.id+'/confirm',c.mgr,'POST',{warehouseId:'receive',photos:['data:image/jpeg;base64,'+'A'.repeat(200)]});assert.equal(r.status,200,JSON.stringify(r.data));}
 const bal=async()=>(await db.select().from(stockBalances).where(and(eq(stockBalances.sku,sku),eq(stockBalances.warehouseId,'receive'))))[0]!.qty;
 console.log('H after issue balance',await bal());
 const cancel=await call('/deliveries/'+d1.data.id+'/status',c.mgr,'PUT',{status:'cancelled',reason:'Khách dời lịch'});
 const d2=await call('/deliveries',c.mgr,'POST',{orderId:o,plannedDate:'2030-01-20',lines:[{orderLineId:lines[0].id,qty:3800}]});
 const view=(await call('/orders/'+o+'/packing',c.mgr)).data;
 const again=await call('/orders/'+o+'/packing',c.mgr,'POST',{allocations:[{orderLineId:lines[0].id,qty:3800,source:'warehouse'}]});
 const transit=await call('/deliveries/'+d2.data.id+'/status',c.mgr,'PUT',{status:'in_transit'});
 console.log('H cancel',cancel.status,'d2',d2.status,JSON.stringify(d2.data).slice(0,120),'left',JSON.stringify(view.lines.map((l:any)=>({left:l.left,packed:l.packed}))));
 console.log('H repack 3800 again ->',again.status,JSON.stringify(again.data).slice(0,140),'| d2 in_transit ->',transit.status,JSON.stringify(transit.data).slice(0,160),'| balance',await bal());
 assert.equal(await bal(),1200);
});
