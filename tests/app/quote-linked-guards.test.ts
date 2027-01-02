import {test} from 'node:test';
import assert from 'node:assert/strict';
import {approveFixtureOrder} from '../helpers/approval-cost-fixture.ts';
import {eq} from 'drizzle-orm';
import {setupWarehouseOps,makeCrm} from '../helpers/warehouse-approval-fixture.ts';
import {salesOrders,orderStockHolds,salesOrderLines} from '../../src/modules/sales/schema.ts';
import {cappedOrderHolds} from '../../src/modules/sales/api/order-hold-store.ts';

async function fixture(qty:number) {
  const f=await setupWarehouseOps(), d=await makeCrm(f,'hold-check',qty);
  const id=d.order.id, path='/quotes/'+d.order.quoteId;
  const read=async()=>(await f.call(path,f.mgr)).data;
  const save=async(edit:(data:any)=>void, manager=true, manualSapoReview=false)=>{
    const {revision,data}=await read();
    edit(data);
    return f.call(path,f.mgr,'PUT',{revision,data,manualSapoReview,...(manager?{linkedOrderId:id}:{})});
  };
  const holds=()=>f.db.select().from(orderStockHolds).where(eq(orderStockHolds.orderId,id));
  const effective=async()=>(await cappedOrderHolds(f.db,['00123'],'pos-wh')).reduce((sum,h)=>sum+h.qty,0);
  const blocked=async(edit:(data:any)=>void,code:string,manager=true)=>{
    const before=await read(), raw=await holds(), total=await effective();
    const lines=await f.db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId,id));
    const r=await save(edit,manager);
    assert.equal(r.status,409,JSON.stringify(r.data.error));
    assert.equal(r.data.code,code);
    assert.deepEqual(await read(),before);
    assert.deepEqual(await holds(),raw);
    assert.equal(await effective(),total);
    assert.deepEqual(await f.db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId,id)),lines);
  };
  return {f,id,save,holds,effective,blocked};
}
test('Manager and legacy saves cannot shrink a hold. Release permits resize but preserves history',async()=>{
  const {f,id,save,holds,effective,blocked}=await fixture(10);
  assert.equal(await effective(),10);
  for(const manager of [false,true])
    await blocked(data=>data.rows[0].qty=1,'ORDER_HOLD_CONFLICT',manager);
  assert.equal((await save(data=>data.rows[0].qty=12)).status,200);
  assert.equal(await effective(),10);
  assert.equal((await save(data=>data.rows[0].qty=10)).status,200);
  const release=await f.call('/orders/'+id+'/holds/release',f.mgr,'POST',{reason:'Khách dời đơn'});
  assert.equal(release.status,200,JSON.stringify(release.data.error));
  assert.equal((await holds())[0]!.status,'released');
  assert.equal((await save(data=>data.rows[0].qty=1)).status,200);
  for(const manager of [false,true])
    await blocked(data=>data.rows[0].sku='REPLACED','ORDER_LINE_IN_USE',manager);
  assert.equal((await save(data=>data.rows.push({sku:'B',name:'B',qty:1,price:10,unit:'Cái'}))).status,200);
  await blocked(data=>data.rows.shift(),'ORDER_LINE_IN_USE');
});
test('Historical raw 10 capped to 1 plus another order holding 9 cannot regrow to 19',async()=>{
  const {f,id,blocked,effective,holds}=await fixture(1);
  // Simulate the legacy mismatch in isolated PGlite only.
  await f.db.update(orderStockHolds).set({qty:10}).where(eq(orderStockHolds.orderId,id));
  assert.equal(await effective(),1);
  await makeCrm(f,'other',9);
  assert.equal(await effective(),10);
  assert.equal((await holds())[0]!.qty,10);
  for(const manager of [false,true])
    await blocked(data=>data.rows[0].qty=10,'ORDER_HOLD_CONFLICT',manager);
});
test('Linked Sapo order cannot drift on VAT, price, discount, products or quantities',async()=>{
  const {f,id,blocked}=await fixture(1);
  await f.db.update(salesOrders).set({sapoOrderId:'fixture',sapoOrderCode:'TEST',sapoPushedAt:new Date().toISOString()}).where(eq(salesOrders.id,id));
  const calls=f.hooks.length;
  await blocked(data=>data.vatChoice=data.vat=10,'QUOTE_SAPO_LINKED');
  await blocked(data=>data.rows[0].price=1500,'QUOTE_SAPO_LINKED',false);
  await blocked(data=>data.rows[0].discount=10,'QUOTE_SAPO_LINKED');
  await blocked(data=>data.rows[0].sku='B','QUOTE_SAPO_LINKED');
  await blocked(data=>data.rows[0].qty=2,'QUOTE_SAPO_LINKED');
  assert.equal(f.hooks.length,calls);
});

test('Approved Sale keeps its existing inventory lock even for a VAT-only edit',async()=>{
  const f=await setupWarehouseOps();
  const q=await f.call('/quotes',f.mgr,'POST',{type:'B2B',template:'sale',quoteNo:'SALE-LOCK',customer:'Khách thử',vat:8,
    rows:[{sku:'00123',name:'Ly',unit:'Cái',price:10000,qty:1,taxRate:8,designImage:true,image:'https://example.test/design.png',costMode:'manual',costPrice:1000,supplierInfo:'NCC kiểm thử'}]});
  assert.equal(q.status,201);
  const created=await f.call('/orders',f.mgr,'POST',{quoteId:q.data.id,warehouseId:'pos-wh',pushSapo:false});
  assert.equal(created.status,201);
  const id=created.data.id,path='/quotes/'+q.data.id;
  const approved=await approveFixtureOrder(f,'/orders/'+id+'/status',f.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true,deliveryDate:'2026-12-31'});
  assert.equal(approved.status,200,JSON.stringify(approved.data.error));
  const before=await f.db.select().from(orderStockHolds);
  const doc=(await f.call(path,f.mgr)).data;
  doc.data.vat=doc.data.vatChoice=10;
  Object.assign(doc.data.rows[0],{taxRate:10,vatFrom8:true});
  const result=await f.call(path,f.mgr,'PUT',{revision:doc.revision,data:doc.data,linkedOrderId:id});
  assert.equal(result.status,409);
  assert.equal(result.data.code,'SALE_LINE_AMEND');
  assert.equal((await f.call(path,f.mgr)).data.revision,doc.revision);
  assert.deepEqual(await f.db.select().from(orderStockHolds),before);
});

test('Manager confirms a CRM amendment without sending it to Sapo; invoices remain locked',async()=>{
  const {f,id,save}=await fixture(1);
  await f.db.update(salesOrders).set({sapoOrderId:'fixture',sapoOrderCode:'TEST'}).where(eq(salesOrders.id,id));
  const edit=(data:any)=>{data.rows[0].price=1500;data.rows[0].qty=2;};
  assert.equal((await save(edit,false,true)).status,409);
  const result=await save(edit,true,true);
  assert.equal(result.status,200,JSON.stringify(result.data.error));
  assert.equal(result.data.sapoQuantity.status,'review');
  const lines=()=>f.db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId,id));
  const before=await lines();
  assert.equal(before[0]!.qty,2);
  assert.equal(before[0]!.listUnitPrice,1500);
  await f.db.update(salesOrders).set({invoiceStatus:'issued',invoiceNo:'TEST'}).where(eq(salesOrders.id,id));
  assert.equal((await save(data=>data.rows[0].price=2000,true,true)).status,409);
  assert.deepEqual(await lines(),before);
});
