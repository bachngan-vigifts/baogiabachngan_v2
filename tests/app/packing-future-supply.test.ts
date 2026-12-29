// AUDIT REPRO: kế hoạch "Đặt hàng NCC" không có giữ hàng — phiếu nháp DG có chiếm tồn thật không?
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupEarly} from '../helpers/purchase-early-fixture.ts';
import {approveFixtureOrder} from '../helpers/approval-cost-fixture.ts';
import {products,warehouses} from '../../src/modules/catalog/schema.ts';
import {postMoves} from '../../src/modules/inventory/api/ledger.ts';
import {memoryFileStore} from '../../src/core/storage/file-store.ts';
import {reservedBySku} from '../../src/modules/sales/api/pos-store.ts';
for(const type of ['purchase','transfer'] as const)test(type+' draft does not consume physical CRM or POS stock',async()=>{
 const {db,call,cookies:c}=await setupEarly({files:memoryFileStore()});const sku='031106000';
 await db.insert(products).values({sku,name:'Cốc',unit:'cái',brand:'Minh Long',updatedAt:'2026-10-01'});
 await db.insert(warehouses).values({id:'receive',name:'Kho receive',kind:'stock'});
 await postMoves(db,'mgr',[{sku,warehouseId:'receive',qty:1,kind:'opening',refType:'opening',refId:'o'}]);
 async function order(n:number,plan?:unknown){
  const q=await call('/quotes',c.emp,'POST',{type:'HRC',quoteNo:'HRC_Z'+n,customer:'K'+n,vat:8,rows:[{name:'Cốc',sku,unit:'cái',qty:1000,price:10000}]});
  await call('/quotes/'+q.data.id+'/approve',c.mgr,'POST',{revision:1});
  const o=await call('/orders',c.mgr,'POST',{quoteId:q.data.id,warehouseId:'receive',...(plan?{stockPlan:plan}:{})});assert.equal(o.status,201,JSON.stringify(o.data));
  await approveFixtureOrder({db,call},'/orders/'+o.data.id+'/status',c.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});return o.data.id;
 }
 const x=await order(1,[{sku,qty:1000,type,note:'NCC A sẽ giao'}]);
 await call('/orders/'+x+'/holds/release',c.mgr,'POST',{reason:'Kiểm thử bỏ giữ sau duyệt'});
 await postMoves(db,'mgr',[{sku,warehouseId:'receive',qty:999,kind:'adjust',refType:'adjustment',refId:'adj1'}]); // hàng khác về kho, không phải từ NCC của X
 assert.equal((await reservedBySku(db,[sku],'receive')).get(sku)??0,0);
 const y=await order(2);
 const py=(await call('/orders/'+y+'/packing',c.mgr)).data, hy=(await call('/orders/'+y+'/holds',c.mgr)).data;
 assert.equal(py.stockAvailability[0].available,1000);
 assert.equal(hy.lines[0].held,1000);
 assert.equal((await reservedBySku(db,[sku],'receive')).get(sku),1000);
});
