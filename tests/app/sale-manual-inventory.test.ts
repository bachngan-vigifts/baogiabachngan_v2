import {confirmCartons} from '../helpers/confirm-cartons.ts';
import {eq,and} from 'drizzle-orm';
import {auditLogs} from '../../src/core/db/schema.ts';
import {orderStockHolds} from '../../src/modules/sales/schema.ts';
import {stockBalances} from '../../src/modules/inventory/schema.ts';
import {salesLineCosts} from '../../src/modules/sales/line-cost-schema.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {products,warehouses} from '../../src/modules/catalog/schema.ts';
import {setupEarly} from '../helpers/purchase-early-fixture.ts';
import {approveFixtureOrder} from '../helpers/approval-cost-fixture.ts';
import {photo} from '../helpers/warehouse-lifecycle-fixture.ts';
import {postMoves} from '../../src/modules/inventory/api/ledger.ts';

test('Sale nhập tay: Manager xác nhận từng dòng hoặc gắn mã thật, giữ chi phí, xuất và trả đúng phần',async()=>{
 const f=await setupEarly(),{mgr,emp}=f.cookies;
 const ok=(r:any)=>{assert.ok(r.status<300,JSON.stringify(r.data));return r.data;};
 await f.db.insert(warehouses).values({id:'wlab',name:'Kho thử',kind:'stock'});
 for(const [sku,unit,active] of [['LAB','Cái',true],['BAD','Kg',true],['OFF','Cái',false]] as const)
   await f.db.insert(products).values({sku,name:'Thiệp thử',unit,active,brand:'Lock',updatedAt:'2026-12-24'});
 const row={name:'Thiệp thử',sku:'',manualLine:true,manualDescription:'Thiệp',unit:'Cái',qty:1,price:10000,discount:0,designImage:true,image:'https://example.test/design.png',costMode:'manual',costPrice:1000,supplierInfo:'NCC kiểm thử'};
 for(const kind of ['orders','contracts']){
   const q=ok(await f.call('/quotes',mgr,'POST',{type:'B2B',template:'sale',quoteNo:'LAB-'+crypto.randomUUID(),customerCode:'X1',customerTaxCode:'0312345679',date:'2026-12-24',address:'Kho thử',customer:'Khách mẫu',vat:8,rows:kind==='contracts'?[row]:[row,{...row,name:'Thiệp B',qty:2}]}));
   ok(await f.call('/quotes/'+q.id+'/approve',mgr,'POST',{revision:1}));
   const r=ok(await f.call('/'+kind,mgr,'POST',{quoteId:q.id,warehouseId:'wlab',...(kind==='contracts'?{legalEntity:'BN',depositRate:0,paymentDays:15}:{})}));
   const id=r.orderId||r.id,path='/orders/'+id,read=async()=>ok(await f.call(path,mgr));
   const {order,lines}=await read();
   const approve=()=>approveFixtureOrder(f,path+'/status',mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true,deliveryDate:'2026-12-29'});
   assert.equal((await approve()).data.code,'LINE_REVIEW');
   const decide=(i:number,revision:number,sku?:string,cookie=mgr,consent=true)=>f.call(path+(sku===undefined?'/exempt-line-stock':'/enable-line-stock'),cookie,'POST',{lineId:lines[i].id,revision,reason:'Hãng ABC mẫu kiểm thử',...(sku===undefined?{confirmOutsideBrands:true,confirmManual:consent}:{catalogSku:sku,confirmLink:consent})});
   const rev=order.revision;
   for(const sku of [undefined,'LAB']){
     assert.equal((await decide(0,rev,sku,emp)).status,403);
     assert.equal((await decide(0,rev,sku,mgr,false)).status,409);
   }
   for(const sku of ['','UNKNOWN','OFF','BAD'])assert.equal((await decide(0,rev,sku)).status,409);
   assert.deepEqual((await Promise.all([decide(0,rev),decide(0,rev)])).map(r=>r.status).sort(),[200,409]);
   assert.equal((await decide(0,rev,'LAB')).status,409);
   assert.equal((await read()).lines[0].inventoryPolicy,'untracked');
   if(kind==='orders'){
     ok(await decide(1,rev+1));
     ok(await decide(1,rev+2,'LAB'));
     assert.deepEqual((await read()).lines.map((l:any)=>l.sku),['','LAB']);
     await postMoves(f.db,'mgr',[{sku:'LAB',warehouseId:'wlab',qty:3,kind:'opening',refType:'opening',refId:'open'}]);
   }
   ok(await approve());
   const after=await read();
   assert.equal(after.order.total,order.total);
   assert.equal(order.total,kind==='orders'?32400:10800);
   assert.equal((await decide(0,after.order.revision,'LAB')).status,409);
   const costs=await f.db.select().from(salesLineCosts).where(eq(salesLineCosts.orderId,id));
   assert.equal(costs.length,lines.length);
   assert.ok(costs.every(c=>c.unitCost===1000&&c.sku===after.lines.find((l:any)=>l.id===c.orderLineId)?.sku));
   const holds=await f.db.select().from(orderStockHolds).where(and(eq(orderStockHolds.orderId,id),eq(orderStockHolds.status,'active')));
   assert.deepEqual(holds.map(h=>h.orderLineId),kind==='orders'?[lines[1].id]:[]);
   const audits=await f.db.select().from(auditLogs).where(and(eq(auditLogs.entityId,id),eq(auditLogs.action,'line-stock-exempt')));
   assert.equal(audits.length,lines.length);
   assert.ok(audits.every(a=>a.actorId==='mgr'&&JSON.parse(a.data).manual===true));
   if(kind==='contracts')continue;
   const items=lines.map((l:any)=>({orderLineId:l.id,qty:l.qty}));
   const trip=ok(await f.call('/deliveries',mgr,'POST',{orderId:id,plannedDate:'2026-12-29',lines:items}));
   const slips=ok(await f.call(path+'/packing',mgr,'POST',{allocations:[{...items[0],source:'other',sourceNote:'Sale · Không trừ kho'},{...items[1],source:'warehouse'}]})).slips;
   assert.equal(slips.length,2);
   for(const slip of slips){
     ok(await f.call('/packing/'+slip.id+'/send',mgr,'POST',{}));
     ok(await confirmCartons(f.call,'/packing/'+slip.id+'/confirm',mgr,'POST',{photos:[photo],warehouseId:'wlab'}));
   }
   const qty=async()=>(await f.db.select().from(stockBalances).where(and(eq(stockBalances.sku,'LAB'),eq(stockBalances.warehouseId,'wlab'))))[0]!.qty;
   assert.equal(await qty(),1);
   ok(await f.call('/deliveries/'+trip.id+'/status',mgr,'PUT',{status:'in_transit'}));
   ok(await f.call('/deliveries/'+trip.id+'/status',mgr,'PUT',{status:'delivered',carrier:'Xe công ty',shippingFee:50000}));
   const base=path+'/returns',ret=ok(await f.call(base,mgr,'POST',{key:crypto.randomUUID(),warehouseId:'wlab',reason:'Trả hàng thử nghiệm',purpose:'credit',lines:items.map((i:any)=>({...i,disposition:'restock'}))}));
   ok(await f.call(base+'/'+ret.id+'/approve',mgr,'POST',{}));
   ok(await f.call(base+'/'+ret.id+'/receive',mgr,'POST',{confirmed:true}));
   assert.equal(await qty(),3);
   assert.equal((await read()).returnAdjustment.credit,32400);
   assert.equal((await read()).receivable.balance,0);
 }
});
