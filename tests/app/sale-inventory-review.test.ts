import {confirmCartons} from '../helpers/confirm-cartons.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {products,warehouses} from '../../src/modules/catalog/schema.ts';
import {stockMoves} from '../../src/modules/inventory/schema.ts';
import {quotations} from '../../src/modules/quotes/schema.ts';
import {classifySaleBrand} from '../../src/modules/sales/api/sale-inventory.ts';
import {setupEarly} from '../helpers/purchase-early-fixture.ts';
import {approveFixtureOrder} from '../helpers/approval-cost-fixture.ts';
import {photo} from '../helpers/warehouse-lifecycle-fixture.ts';

test('Sale chỉ tự nhận đúng alias, ô hãng tự do không chứng minh miễn tồn',()=>{
  for(const brand of ['Minh Long I','MINH LONG 1','Lys','Minh Long - LYS','HealthyCook','Healthy Cook','Sứ dưỡng sinh','Lock','LocknLock','Lock & Lock'])
    assert.equal(classifySaleBrand(brand),'managed',brand);
  for(const brand of ['Chưa xác định','OEM/khác','Không xác định','Halthy Cook','N.A.','N/A','OEM','123','L.Y.S','Lock.n.Lock','Minh Long II','Khác','ABC','',null])
    assert.equal(classifySaleBrand(brand),'review',String(brand));
});

test('Sale tồn 0: kiểm tra quyết định theo dòng và đối chiếu danh mục trước duyệt, đóng gói và xuất',async()=>{
  const f=await setupEarly();
  const {mgr,emp}=f.cookies;
  const brands=['Chưa xác định','OEM/khác','Không xác định','Halthy Cook','ABC','ABC'];
  const rows=brands.map((_,i)=>({sku:'LAB'+Math.min(i,4),name:'Hàng thử '+i,unit:'Cái',qty:i+1,price:10000}));
  await f.db.insert(warehouses).values({id:'wlab',name:'Kho thử',kind:'stock'});
  for(const [i,row] of rows.slice(0,5).entries())
    await f.db.insert(products).values({sku:row.sku,name:row.name,unit:row.unit,brand:brands[i]!,updatedAt:'2026-12-24'});
  const q=await f.call('/quotes',emp,'POST',{type:'B2B',quoteNo:'LAB-'+crypto.randomUUID(),customer:'Khách mẫu',vat:8,rows});
  assert.equal(q.status,201);
  const approved=await f.call('/quotes/'+q.data.id+'/approve',mgr,'POST',{revision:1});
  assert.equal(approved.status,200);
  const [quote]=await f.db.select().from(quotations).where(eq(quotations.id,q.data.id));
  const data=JSON.parse(quote!.data);
  data.template='sale';
  data.rows=rows.map(r=>({...r,designImage:true,image:'https://example.test/design.png',costPrice:1000,supplierInfo:'NCC kiểm thử',discount:0}));
  await f.db.update(quotations).set({data:JSON.stringify(data)}).where(eq(quotations.id,q.data.id));
  const created=await f.call('/orders',mgr,'POST',{quoteId:q.data.id,warehouseId:'wlab'});
  assert.equal(created.status,201);
  const path='/orders/'+created.data.id;
  const read=async()=>(await f.call(path,mgr)).data;
  const {order,lines}=await read();
  assert.deepEqual(lines.map((l:any)=>l.inventoryPolicy),brands.map(()=>'review'));
  const approve=()=>approveFixtureOrder(f,path+'/status',mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true,deliveryDate:'2026-12-29'});
  assert.equal((await approve()).data.code,'LINE_REVIEW');
  const decide=(i:number,revision:number,cookie=mgr,confirmOutsideBrands=true)=>f.call(path+'/exempt-line-stock',cookie,'POST',{
    lineId:lines[i].id,revision,reason:'Đã kiểm chứng hãng ngoài nhóm trên chứng từ mẫu',confirmOutsideBrands});
  assert.equal((await decide(4,order.revision,emp)).status,403);
  assert.equal((await decide(4,order.revision,mgr,false)).status,409);
  // A catalog row with no unit or a different unit cannot be exempted by mistake.
  for(const unit of ['', 'Thùng']){
    await f.db.update(products).set({unit}).where(eq(products.sku,'LAB4'));
    const rejected=await decide(4,order.revision);
    assert.equal(rejected.status,409,JSON.stringify(rejected.data));
    assert.equal(rejected.data.code,'LINE_REVIEW');
    const unchanged=await read();
    assert.equal(unchanged.order.revision,order.revision);
    assert.equal(unchanged.lines[4].inventoryPolicy,'review');
  }
  await f.db.update(products).set({unit:'Cái'}).where(eq(products.sku,'LAB4'));
  const exempted=await decide(4,order.revision);
  assert.equal(exempted.status,200,JSON.stringify(exempted.data));
  assert.equal((await decide(5,order.revision)).status,409);
  assert.equal((await read()).lines[5].inventoryPolicy,'review');
  const change=(brand:string)=>f.db.update(products).set({brand}).where(eq(products.sku,'LAB4'));
  await change('Lock');
  assert.equal((await decide(5,order.revision+1)).status,409);
  await change('ABC');
  for(const i of [0,1,2,3,5])assert.equal((await decide(i,(await read()).order.revision)).status,200);
  assert.equal((await read()).order.total,order.total);
  await change('XYZ');
  assert.equal((await approve()).data.code,'LINE_REVIEW');
  await change('ABC');
  assert.equal((await approve()).status,200);
  const items=lines.map((l:any)=>({orderLineId:l.id,qty:l.qty}));
  const trip=await f.call('/deliveries',mgr,'POST',{orderId:order.id,plannedDate:'2026-12-29',lines:items});
  assert.equal(trip.status,201);
  // Even a stale client using warehouse for exempt lines cannot cause a stock issue.
  const pack=()=>f.call(path+'/packing',mgr,'POST',{allocations:items.map((i:any)=>({...i,source:'warehouse'}))});
  await change('Lock');
  assert.equal((await pack()).data.code,'LINE_REVIEW');
  await change('ABC');
  await f.db.update(products).set({unit:'Thùng'}).where(eq(products.sku,'LAB4'));
  assert.equal((await pack()).data.code,'LINE_REVIEW');
  await f.db.update(products).set({unit:'Cái'}).where(eq(products.sku,'LAB4'));
  const createdPack=await pack();
  assert.equal(createdPack.status,201,JSON.stringify(createdPack.data));
  const slip=createdPack.data.slips[0];
  assert.equal((await f.call('/packing/'+slip.id,mgr)).data.requiresWarehouseIssue,false);
  await f.call('/packing/'+slip.id+'/send',mgr,'POST',{});
  await change('Lock');
  const confirm=()=>confirmCartons(f.call,'/packing/'+slip.id+'/confirm',mgr,'POST',{photos:[photo]});
  assert.equal((await confirm()).data.code,'LINE_REVIEW');
  await change('ABC');
  const movesBefore=await f.db.select().from(stockMoves);
  const confirmed=await confirm();
  assert.equal(confirmed.status,200,JSON.stringify(confirmed.data));
  assert.deepEqual(await f.db.select().from(stockMoves),movesBefore);
});
