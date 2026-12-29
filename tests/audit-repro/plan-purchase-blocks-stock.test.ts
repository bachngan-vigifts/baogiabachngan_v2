// AUDIT REPRO: kế hoạch nguồn "Đặt hàng NCC" (hàng CHƯA về) có chiếm tồn vật lý tại kho bán không?
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupEarly} from '../helpers/purchase-early-fixture.ts';
import {approveFixtureOrder} from '../helpers/approval-cost-fixture.ts';
import {products,warehouses} from '../../src/modules/catalog/schema.ts';
import {postMoves} from '../../src/modules/inventory/api/ledger.ts';
import {memoryFileStore} from '../../src/core/storage/file-store.ts';
test('plan purchase 1.000 (hàng chưa về) vs đơn khác cần 1.000 tồn thật',async()=>{
 const {db,call,cookies:c}=await setupEarly({files:memoryFileStore()});const sku='031106000';
 await db.insert(products).values({sku,name:'Cốc',unit:'cái',brand:'Minh Long',updatedAt:'2026-10-01'});
 await db.insert(warehouses).values({id:'receive',name:'Kho receive',kind:'stock'});
 await postMoves(db,'mgr',[{sku,warehouseId:'receive',qty:1000,kind:'opening',refType:'opening',refId:'o'}]);
 async function order(n:number,plan?:unknown){
  const q=await call('/quotes',c.emp,'POST',{type:'HRC',quoteNo:'HRC_X'+n,customer:'K'+n,vat:8,rows:[{name:'Cốc',sku,unit:'cái',qty:1000,price:10000}]});
  await call('/quotes/'+q.data.id+'/approve',c.mgr,'POST',{revision:1});
  const o=await call('/orders',c.mgr,'POST',{quoteId:q.data.id,warehouseId:'receive',...(plan?{stockPlan:plan}:{})});
  assert.equal(o.status,201,JSON.stringify(o.data));return o.data.id;
 }
 const x=await order(1,[{sku,qty:1000,type:'purchase',note:'NCC A sẽ giao'}]);
 const ax=await approveFixtureOrder({db,call},'/orders/'+x+'/status',c.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});
 const y=await order(2);
 const ay=await approveFixtureOrder({db,call},'/orders/'+y+'/status',c.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});
 const hx=(await call('/orders/'+x+'/holds',c.mgr)).data, hy=(await call('/orders/'+y+'/holds',c.mgr)).data;
 const py=(await call('/orders/'+y+'/packing',c.mgr)).data;
 console.log('PLAN approve',ax.status,ay.status,'holdX',JSON.stringify(hx).slice(0,300));
 console.log('PLAN holdY',JSON.stringify(hy).slice(0,300));
 console.log('PLAN Y stockAvailability',JSON.stringify(py.stockAvailability));
 const save=await call('/orders/'+y+'/packing',c.mgr,'POST',{allocations:[{orderLineId:py.lines[0].id,qty:1000,source:'warehouse'}]});
 console.log('PLAN Y pack 1000 from real stock ->',save.status,JSON.stringify(save.data).slice(0,250));
});
