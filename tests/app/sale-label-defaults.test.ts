import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {products,warehouses} from '../../src/modules/catalog/schema.ts';
import {classifySaleBrand} from '../../src/modules/sales/api/sale-inventory.ts';
import {setupEarly} from '../helpers/purchase-early-fixture.ts';
import {approveFixtureOrder} from '../helpers/approval-cost-fixture.ts';

const names=['La fresh','NPFOOD','Dalat Beco','Macafood','Biscafun','Chivas','Johnnie Walker','SAKOS','Elmich','JENNIFEROOM','Richy','Sunhouse'];

test('Sale: chỉ khớp nhãn chính xác, không bỏ dấu hay ký tự phân cách để miễn tồn',()=>{
  assert.equal(classifySaleBrand('Gốm Sứ Minh Long Cần Thơ'),'managed');
  for(const name of names){
    assert.equal(classifySaleBrand(' '+name.toUpperCase()+' '),'untracked');
    for(const other of [name+' OEM',name+'s',name.slice(0,-1),name+'-',name+' Lock'])
      assert.equal(classifySaleBrand(other),'review',other);
  }
  for(const other of ['La  fresh','Lá fresh','La-fresh','JohnnieWalker','NP FOOD','ＳＡＫＯＳ','Dalat_Beco','Bao bì','Khác','OEM',''])
    assert.equal(classifySaleBrand(other),'review',other);
});

test('48 mã giả, trùng SKU, bật từng dòng theo quyền, thay nhãn và đơn ngoài Sale',async()=>{
  const f=await setupEarly(),{mgr,emp}=f.cookies;
  assert.ok(mgr&&emp);
  const ok=(r:any)=>{assert.ok(r.status<300,JSON.stringify(r.data));return r.data;};
  const rows=Array.from({length:48},(_,i)=>({sku:'DEMO'+i,name:'Quà thử '+i,unit:'Cái',qty:1,price:10000,discount:0}));
  await f.db.insert(warehouses).values({id:'wlab',name:'Kho thử',kind:'stock'});
  await f.db.insert(products).values(rows.map(({sku,name,unit},i)=>({sku,name,unit,brand:names[i%12]!,updatedAt:'2026-12-24'})));
  async function create(items:typeof rows,sale=true){
    const q=ok(await f.call('/quotes',mgr,'POST',{type:'B2B',quoteNo:'LAB-'+crypto.randomUUID(),customer:'Khách mẫu',vat:8,
      ...(sale?{template:'sale'}:{}),rows:items.map(r=>({...r,designImage:true,image:'https://example.test/design.png',costMode:'manual',costPrice:1000,supplierInfo:'NCC kiểm thử'}))}));
    ok(await f.call('/quotes/'+q.id+'/approve',mgr,'POST',{revision:1}));
    const {id}=ok(await f.call('/orders',mgr,'POST',{quoteId:q.id,warehouseId:'wlab'}));
    return '/orders/'+id;
  }
  const read=async(path:string)=>ok(await f.call(path,mgr));
  const approve=(path:string)=>approveFixtureOrder(f,path+'/status',mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true,deliveryDate:'2026-12-29'});
  const all=await create(rows),a=await read(all);
  assert.equal(a.lines.length,48);
  assert.ok(a.lines.every((l:any)=>l.inventoryPolicy==='untracked'));
  assert.equal(a.order.stockMode,'untracked');assert.equal(a.order.holdsStock,false);
  ok(await approve(all));
  const path=await create([rows[0]!,{...rows[0]!,qty:2}]);
  const {order,lines}=await read(path);
  assert.equal(lines.length,2);
  const enable=(cookie:string)=>f.call(path+'/enable-line-stock',cookie,'POST',{lineId:lines[1].id,revision:order.revision,reason:'Quản lý riêng dòng thứ hai'});
  assert.equal((await enable(emp)).status,403);
  ok(await enable(mgr));assert.equal((await enable(mgr)).status,409);
  const updated=await read(path);
  assert.equal(updated.order.stockMode,'managed');assert.equal(updated.order.holdsStock,true);
  assert.equal(updated.order.total,order.total);
  assert.deepEqual(updated.lines.map((l:any)=>[l.id,l.inventoryPolicy]),[[lines[0].id,'untracked'],[lines[1].id,'managed']]);
  const other=await read(await create([rows[0]!],false));
  assert.equal(other.order.lineInventory,false);
  assert.equal(other.lines[0].inventoryPolicy,null);
  await f.db.update(products).set({brand:'Elmich'}).where(eq(products.sku,rows[0]!.sku));
  assert.equal((await approve(path)).data.code,'LINE_REVIEW');
  assert.equal((await read(path)).order.status,'draft');
});
