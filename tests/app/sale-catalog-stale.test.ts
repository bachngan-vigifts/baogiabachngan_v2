import {confirmCartons} from '../helpers/confirm-cartons.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {products,warehouses} from '../../src/modules/catalog/schema.ts';
import {setupEarly} from '../helpers/purchase-early-fixture.ts';
import {approveFixtureOrder} from '../helpers/approval-cost-fixture.ts';
import {eq} from 'drizzle-orm';
import {packingSlips,orderStockHolds} from '../../src/modules/sales/schema.ts';
import {stockBalances,stockMoves} from '../../src/modules/inventory/schema.ts';
import {postMoves} from '../../src/modules/inventory/api/ledger.ts';
import {photo} from '../helpers/warehouse-lifecycle-fixture.ts';

test('Sale nhập tay – kiểm lại đơn vị và mã gốc khi duyệt, lập phiếu, xuất Đơn/HĐKT',async()=>{
 const f=await setupEarly(),{mgr,emp}=f.cookies;
 const ok=(r:any)=>{assert.ok(r.status<300,JSON.stringify(r.data));return r.data;};
 const blocked=(r:any)=>{assert.equal(r.status,409,JSON.stringify(r.data));assert.equal(r.data.code,'LINE_REVIEW');};
 await f.db.insert(warehouses).values({id:'wlab',name:'Kho thử',kind:'stock'});
 for(const kind of ['orders','contracts'])for(const linked of [false,true]){
   const sku=(linked?'LINK':'LATE')+kind;
   const product={sku,unit:'Cái',name:'Thiệp thử',brand:'Lock',updatedAt:'2026-12-24'};
   const create=()=>f.db.insert(products).values(product);
   if(linked){
     await create();
     await postMoves(f.db,'mgr',[{sku,warehouseId:'wlab',qty:3,kind:'opening',refType:'opening',refId:sku}]);
   }
   const row={name:product.name,sku:linked?'':sku,manualLine:true,unit:'Cái',qty:2,price:10000,discount:0,designImage:true,image:'https://example.test/design.png',costMode:'manual',costPrice:1000,supplierInfo:'NCC kiểm thử'};
   const q=ok(await f.call('/quotes',mgr,'POST',{type:'B2B',template:'sale',quoteNo:'LAB-'+crypto.randomUUID(),customerCode:'X1',customerTaxCode:'0312345679',date:'2026-12-24',address:'Kho thử',customer:'Khách mẫu',vat:8,rows:[row]}));
   ok(await f.call('/quotes/'+q.id+'/approve',mgr,'POST',{revision:1}));
   const r=ok(await f.call('/'+kind,mgr,'POST',{quoteId:q.id,warehouseId:'wlab',...(kind==='contracts'?{legalEntity:'BN',depositRate:0,paymentDays:15}:{})}));
   const id=r.orderId||r.id,path='/orders/'+id,read=async()=>ok(await f.call(path,mgr));
   const {order,lines}=await read(),lineId=lines[0].id;
   const link=(revision:number,cookie=mgr)=>f.call(path+'/enable-line-stock',cookie,'POST',{lineId,revision,reason:'Đã kiểm tra mã hàng',catalogSku:sku,confirmLink:true});
   ok(await (linked?link(order.revision):f.call(path+'/exempt-line-stock',mgr,'POST',{lineId,revision:order.revision,reason:'Hãng ABC thử nghiệm',confirmManual:true,confirmOutsideBrands:true})));
   const approve=()=>approveFixtureOrder(f,path+'/status',mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true,deliveryDate:'2026-12-29'});
   const change=async(stale:boolean)=>{
     if(linked)await f.db.update(products).set({unit:stale?'Kg':'Cái'}).where(eq(products.sku,sku));
     else if(stale)await create();
     else await f.db.delete(products).where(eq(products.sku,sku));
   };
   const snapshot=async()=>({
     moves:await f.db.select().from(stockMoves).where(eq(stockMoves.sku,sku)),
     qty:await f.db.select().from(stockBalances).where(eq(stockBalances.sku,sku)),
     holds:await f.db.select().from(orderStockHolds).where(eq(orderStockHolds.orderId,id)),
     slips:await f.db.select().from(packingSlips).where(eq(packingSlips.orderId,id))
   });
   const initial=await snapshot();
   await change(true);
   blocked(await approve());
   assert.deepEqual(await snapshot(),initial);
   assert.equal((await read()).order.status,'draft');
   assert.equal((await link(order.revision+1,emp)).status,403);
   if(linked)blocked(await link(order.revision+1));
   await change(false);
   ok(await approve());
   ok(await f.call('/deliveries',mgr,'POST',{orderId:id,plannedDate:'2026-12-29',address:'Kho thử',lines:[{orderLineId:lineId,qty:2}]}));
   const planned=await snapshot();
   const pack=()=>f.call(path+'/packing',mgr,'POST',{allocations:[{orderLineId:lineId,qty:2,source:linked?'warehouse':'other',sourceNote:'Sale thử'}]});
   await change(true);
   blocked(await pack());
   assert.deepEqual(await snapshot(),planned);
   await change(false);
   const slip=ok(await pack()).slips[0];
   ok(await f.call('/packing/'+slip.id+'/send',mgr,'POST',{}));
   const before=await snapshot();
   const issue=()=>confirmCartons(f.call,'/packing/'+slip.id+'/confirm',mgr,'POST',{photos:[photo],...(linked?{warehouseId:'wlab'}:{})});
   if(process.env.TEST_PG_URL){
     // A separate writer has not committed its unit change or manual SKU insert.
     await f.db.transaction(async tx=>{
       if(linked)await tx.update(products).set({unit:'Kg'}).where(eq(products.sku,sku));
       else await tx.insert(products).values(product);
       blocked(await issue());
     });
   }else await change(true);
   blocked(await issue());blocked(await issue());
   assert.deepEqual(await snapshot(),before);
   const after=await read();
   assert.equal(after.lines[0].id,lineId);assert.equal(after.order.total,21600);
   assert.equal(after.lines[0].unit,'Cái');
   await change(false);
   ok(await issue());await issue();
   const final=await snapshot();
   assert.equal(final.moves.length,linked?2:0);
   if(linked)assert.equal(final.qty[0]!.qty,1);
 }
});
