import {confirmCartons} from '../helpers/confirm-cartons.ts';
import {eq} from 'drizzle-orm';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupEarly} from '../helpers/purchase-early-fixture.ts';
import {products,warehouses} from '../../src/modules/catalog/schema.ts';
import {postMoves} from '../../src/modules/inventory/api/ledger.ts';
import {photo} from '../helpers/warehouse-lifecycle-fixture.ts';

test('Sale cũ • Manager phân loại trước khi lập lịch, chỉ xuất dòng Lock',async()=>{
 const f=await setupEarly(),{mgr,emp}=f.cookies;
 const s=async(parts:TemplateStringsArray,...args:unknown[])=>
   (await f.client.query(parts.reduce((q,part,i)=>q+(i?'$'+i:'')+part,''),args)).rows;
 const ok=(r:any)=>{assert.ok(r.status<300,JSON.stringify(r.data));return r.data};
 await f.db.insert(warehouses).values({id:'wlab',name:'Kho thử',kind:'stock'});
 const rows=['LHC3249WHT','MXJUICER','TP-D148','SET6'].map((sku,i)=>({sku,name:'Logo '+i,unit:'Cái',qty:i===3?20:100,price:10000,discount:0,designImage:true,image:'https://example.test/a.png',costMode:'manual',costPrice:1000,supplierInfo:'NCC thử'}));
 await f.db.insert(products).values(rows.map((r,i)=>({sku:r.sku,name:r.name,unit:r.unit,brand:['Lock','OEM','Pisenvietnam',''][i]!,updatedAt:'2026-12-24'})));
 const q=ok(await f.call('/quotes',mgr,'POST',{type:'B2B',template:'sale',quoteNo:'LAB-'+crypto.randomUUID(),date:'2026-12-24',customerTaxCode:'0312345679',address:'Kho thử',customer:'Khách mẫu',vat:8,rows}));
 ok(await f.call('/quotes/'+q.id+'/approve',mgr,'POST',{revision:1}));
 const r=ok(await f.call('/contracts',mgr,'POST',{quoteId:q.id,warehouseId:'wlab',legalEntity:'VG',depositRate:0,paymentDays:15}));
 const id=r.orderId,path='/orders/'+id;
 await s`update sales_orders set status='confirmed',stock_mode='untracked',holds_stock=false,warehouse_id=null,revision=3,line_inventory=false,sale_sapo_choice=null where id=${id}`;
 await s`update sales_order_lines set inventory_policy=null,inventory_brand=null where order_id=${id}`;
 const view=ok(await f.call(path,mgr)),preview=view.order.legacyStock;
 assert.equal(preview.blocked,false);
 assert.deepEqual(preview.rows.map((l:any)=>l.policy),['managed','review','review','review']);
 const choices=preview.rows.map((l:any,i:number)=>({...l,policy:i?'untracked':'managed'}));
 const body={choices,revision:3,confirm:true,warehouseId:'wlab',reason:'Kiểm tra từng dòng'};
 const convert=(b:any=body,c=mgr)=>f.call(path+'/legacy-line-stock',c,'POST',b);
 assert.equal((await convert(body,emp)).status,403);
 assert.equal((await convert({...body,choices:choices.map((l:any)=>({...l,policy:'untracked'}))})).status,409);
 assert.equal((await convert({...body,choices:[choices[1],...choices.slice(1)]})).status,409);
 assert.equal((await convert({...body,warehouseId:'missing'})).status,409);
 const schedule={plannedDate:'2026-12-29',address:'Kho thử',receiverName:'Mẫu',receiverPhone:'0908123456'};
 const allocations=choices.map((l:any,i:number)=>({orderLineId:l.id,qty:l.qty,source:i?'other':'warehouse',sourceNote:i?'Sale · Không trừ kho':''}));
 const pack=()=>f.call(path+'/packing',mgr,'POST',{schedule,allocations});
 const plan=()=>f.call('/deliveries',mgr,'POST',{orderId:id,expectedLineInventory:false,...schedule,lines:choices.map((l:any)=>({orderLineId:l.id,qty:l.qty}))});
 assert.equal((await plan()).data.code,'LEGACY_STOCK_REVIEW');
 assert.equal((await pack()).data.code,'LEGACY_STOCK_REVIEW');
 await s`update products set brand='Lock' where sku='MXJUICER'`;
 assert.equal((await convert()).status,409);
 await s`update products set brand='OEM' where sku='MXJUICER'`;
 await s`update sales_orders set sapo_order_id='linked' where id=${id}`;
 assert.equal((await convert()).status,409);
 assert.equal(ok(await f.call(path,mgr)).order.legacyStock.blocked,true);
 await s`update sales_orders set sapo_order_id=null where id=${id}`;
 await s`insert into deliveries(id,delivery_no,order_id,planned_date,status,created_by,created_at,updated_at)
 values ('legacy','GH-LAB',${id},'2026-12-29','cancelled','mgr','2026-12-25','2026-12-25')`;
 assert.equal((await convert()).status,409);
 await s`delete from deliveries where id='legacy'`;
 const results=await Promise.all([convert(),convert(),plan()]);
 assert.deepEqual(results.slice(0,2).map(x=>x.status).sort(),[200,409]);
 assert.equal(results[2]!.status,409);
 assert.equal((await plan()).status,409);
 assert.equal((await convert()).status,409);
 assert.equal((await s`select id from audit_logs where entity_id=${id} and action='legacy-line-stock'`).length,1);
 const after=ok(await f.call(path,mgr));
 assert.equal(after.order.revision,4);
 assert.deepEqual(after.lines.map((l:any)=>l.inventoryPolicy),choices.map((l:any)=>l.policy));
 assert.deepEqual(after.contract,view.contract);
 assert.deepEqual(after.effectiveSchedules,view.effectiveSchedules);
 assert.equal((await s`select id from order_stock_holds where order_id=${id}`).length,0);
 assert.equal((await pack()).data.code,'PACKING_STOCK_SHORT');
 await postMoves(f.db,'mgr',[{sku:'LHC3249WHT',warehouseId:'wlab',qty:173,kind:'opening',refType:'opening',refId:'lab'}]);
 const sku='LHC3249WHT';
 const edit=(unit:string,brand='Lock')=>f.db.update(products).set({unit,brand}).where(eq(products.sku,sku));
 const blocked=(r:any)=>{assert.equal(r.status,409,JSON.stringify(r.data));assert.equal(r.data.code,'LINE_REVIEW')};
 const snapshot=async()=>({
   holds:await s`select * from order_stock_holds where order_id=${id} order by id`,
   ledger:await s`select * from stock_moves order by id`,
   slips:await s`select * from packing_slips where order_id=${id} order by id`,
   deliveries:await s`select * from deliveries where order_id=${id} order by id`,
   lines:await s`select * from sales_order_lines where order_id=${id} order by id`
 });
 const prior=await snapshot();
 await edit('Thùng');
 blocked(await f.call(path+'/holds',mgr,'POST',{clientKey:crypto.randomUUID()}));
 blocked(await f.call(path+'/delivery-date',mgr,'PUT',{date:schedule.plannedDate}));
 blocked(await f.call('/deliveries',mgr,'POST',{orderId:id,...schedule,lines:choices.map((l:any)=>({orderLineId:l.id,qty:l.qty}))}));
 blocked(await pack());
 assert.deepEqual(await snapshot(),prior);
 await edit('Cái');
 const packed=ok(await pack()),slips=packed.slips;
 assert.equal(slips.length,2);
 const moves=()=>s`select sku,qty from stock_moves where ref_type <> 'opening'`;
 assert.equal((await moves()).length,0);
 for(const slip of slips){
  const p='/packing/'+slip.id;
  ok(await f.call(p+'/send',mgr,'POST',{}));
  const needs=ok(await f.call(p,mgr)).requiresWarehouseIssue;
  const confirm=()=>confirmCartons(f.call,p+'/confirm',mgr,'POST',{photos:[photo],...(needs?{warehouseId:'wlab'}:{})});
  if(needs){
   const before=await snapshot();
   if(process.env.TEST_PG_URL){
    await f.db.transaction(async tx=>{
     await tx.update(products).set({unit:'Thùng'}).where(eq(products.sku,sku));
     blocked(await confirm());
    });
   }else await edit('Thùng');
   blocked(await confirm());
   blocked(await f.call(path+'/progress',mgr,'POST',{stage:'all'}));
   blocked(await f.call('/contracts/'+after.contract.id,mgr,'PUT',{status:'completed',revision:after.contract.revision}));
   blocked(await f.call(path+'/holds/extend',mgr,'POST',{}));
   await edit('Cái','OEM');
   blocked(await confirm());
   blocked(await f.call(path+'/progress',mgr,'POST',{stage:'all'}));
   blocked(await f.call('/contracts/'+after.contract.id,mgr,'PUT',{status:'completed',revision:after.contract.revision}));
   await edit('Cái');
   await f.db.delete(products).where(eq(products.sku,'SET6'));
   blocked(await confirm());
   blocked(await f.call(path+'/progress',mgr,'POST',{stage:'all'}));
   blocked(await f.call('/contracts/'+after.contract.id,mgr,'PUT',{status:'completed',revision:after.contract.revision}));
   await f.db.insert(products).values({sku:'SET6',unit:'Cái',name:'Logo 3',brand:'',updatedAt:'2026-12-24'});
   assert.deepEqual(await snapshot(),before);
   if(process.env.TEST_PG_URL){
    await f.db.insert(products).values({sku:'UNRELATED',unit:'Cái',name:'Khác',brand:'Lock',updatedAt:'2026-12-24'});
    await f.db.transaction(async tx=>{
     await tx.update(products).set({unit:'Thùng'}).where(eq(products.sku,'UNRELATED'));
     ok(await confirm());
    });
   }else ok(await confirm());
  }else ok(await confirm());
  assert.equal((await confirm()).status,409);
 }
 const status=(status:string)=>f.call('/deliveries/'+packed.deliveryId+'/status',mgr,'PUT',{status,carrier:'Xe công ty',shippingFee:50000});
 for(const step of ['in_transit','delivered']){
  const before=await snapshot();
  await edit('Thùng');
  blocked(await status(step));
  assert.deepEqual(await snapshot(),before);
  await edit('cái');
  ok(await status(step));
 }
 assert.deepEqual([...await moves()],[{sku:'LHC3249WHT',qty:-100}]);
});
