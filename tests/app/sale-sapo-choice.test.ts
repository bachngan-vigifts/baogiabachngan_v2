import {postMoves} from '../../src/modules/inventory/api/ledger.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {createAppRouter} from '../../src/app/router.ts';
import {products,warehouses} from '../../src/modules/catalog/schema.ts';
import {salesOrders,orderStockHolds} from '../../src/modules/sales/schema.ts';
import {setupEarly} from '../helpers/purchase-early-fixture.ts';
import {approveFixtureOrder} from '../helpers/approval-cost-fixture.ts';

test('Sale order/contract · preference survives approval, guarded replay and stale callbacks',async()=>{
 const f=await setupEarly(),{mgr,kho}=f.cookies;
 const ok=(r:any)=>{assert.ok(r.status<300,JSON.stringify(r.data));return r.data};
 let calls=0;
 const token=crypto.randomUUID();
 Object.assign(f.env,{sapoOrderPush:'on',sapoOrderMode:'n8n',sapoSyncToken:token,
   sapoWebhookFetch:async()=>{calls++;throw Error('no network')}});
 const router=createAppRouter();
 await f.db.insert(warehouses).values(['A','B'].map(id=>({id,name:'Kho '+id,kind:'stock' as const})));
 await f.db.insert(products).values({sku:'LAB',name:'Ly',unit:'Cái',brand:'Lock',updatedAt:'2026-12-24'});
 const row={name:'Ly logo A',sku:'LAB',unit:'Cái',qty:6,price:10000,discount:0,designImage:true,image:'https://example.test/a.png',costMode:'manual',costPrice:1000,supplierInfo:'NCC thử'};
 await postMoves(f.db,'mgr',[{sku:'LAB',warehouseId:'B',kind:'opening',refType:'opening',refId:'initial',qty:30}]);
 for(const kind of ['orders','contracts']){
  if(kind==='contracts')await f.db.update(products).set({brand:'ABC'}).where(eq(products.sku,'LAB'));
  const q=ok(await f.call('/quotes',mgr,'POST',{type:'B2B',template:'sale',quoteNo:'LAB-'+crypto.randomUUID(),customerTaxCode:'0312345679',address:'Kho thử',customer:'Mẫu',vat:8,rows:[row,{...row,qty:4,name:'Ly logo B',image:'https://example.test/b.png'}]}));
  ok(await f.call('/quotes/'+q.id+'/approve',mgr,'POST',{revision:1}));
  const pushSapo=kind==='contracts';
  const body={quoteId:q.id,warehouseId:'A',pushSapo,saleChoiceOnly:true,...(pushSapo?{legalEntity:'BN',depositRate:0,paymentDays:15}:{})};
  assert.equal((await f.call('/'+kind,mgr,'POST',{...body,pushSapo:'yes'})).status,400);
  const r=ok(await f.call('/'+kind,mgr,'POST',body));
  const id=r.orderId||r.id,path='/orders/'+id,read=async()=>ok(await f.call(path,mgr));
  const first=await read(),rev=first.order.revision;
  assert.equal(first.order.saleSapoChoice,pushSapo);
  assert.equal(first.order.canCreateSapo,false);
  assert.deepEqual(first.lines.map((l:any)=>[l.sku,l.qty]),[['LAB',6],['LAB',4]]);
  const change=(revision:number,choice:boolean,cookie=mgr,orderId=id)=>f.call(path+'/sapo-choice',cookie,'POST',{revision,pushSapo:choice,orderId});
  assert.equal((await change(rev,!pushSapo,mgr,'wrong')).status,400);
  assert.ok([403,404].includes((await change(rev,!pushSapo,kho)).status));
  assert.deepEqual((await Promise.all([change(rev,!pushSapo),change(rev,!pushSapo)])).map(r=>r.status).sort(),[200,409]);
  const edited=await read();
  assert.equal(edited.order.saleSapoChoice,!pushSapo);
  assert.deepEqual(edited.lines,first.lines);
  assert.equal(edited.order.total,first.order.total);
  assert.equal(ok(await change(rev+1,pushSapo)).revision,rev+2);
  if(kind==='contracts'){
    const reason='Đối chiếu hai dòng khác logo';
    ok(await f.call(path+'/enable-line-stock',mgr,'POST',{lineId:first.lines[0].id,revision:rev+2,reason}));
    ok(await f.call(path+'/exempt-line-stock',mgr,'POST',{lineId:first.lines[1].id,revision:rev+3,reason,confirmOutsideBrands:true}));
    const mixed=await read();
    assert.deepEqual(mixed.lines.map((l:any)=>[l.id,l.qty,l.inventoryPolicy]),[[first.lines[0].id,6,'managed'],[first.lines[1].id,4,'untracked']]);
    assert.equal(mixed.order.total,108000);
    assert.equal(mixed.order.saleSapoChoice,true);
  }
  const notify=async()=>router.handle(new Request('https://trial.test/api/staff/integrations/sapo/order-status',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({quote_number:r.contractNo||r.orderNo,status:'created',sapo_order_id:1234})}),f.env);
  // Seed a newer draft at B. No outbound event is authorized, even with a valid callback token.
  await f.db.update(salesOrders).set({warehouseId:'B',revision:(await read()).order.revision+1}).where(eq(salesOrders.id,id));
  assert.equal((await notify()).status,409);
  assert.equal((await change(rev+2,!pushSapo)).status,409);
  assert.equal((await f.call(path+'/sapo',mgr,'POST',{})).status,409);
  ok(await approveFixtureOrder(f,path+'/status',mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true,deliveryDate:'2026-12-29'}));
  const after=await read();
  assert.equal(after.order.saleSapoChoice,pushSapo);
  assert.equal(after.order.canEditSapoChoice,false);
  assert.equal((await change(after.order.revision,!pushSapo)).status,409);
  const holds=()=>f.db.select().from(orderStockHolds).where(eq(orderStockHolds.orderId,id));
  const before=await holds();
  assert.ok(before.length>0);
  assert.ok(before.every(h=>h.warehouseId==='B'));
  assert.equal(before.filter(h=>h.status==='active').reduce((n,h)=>n+h.qty,0),kind==='contracts'?6:10);
  assert.equal((await notify()).status,409);
  assert.deepEqual(await holds(),before);
  assert.equal((await read()).order.sapoOrderId,null);
 }
 assert.equal(calls,0);
});
