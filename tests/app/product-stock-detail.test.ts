import {confirmCartons} from '../helpers/confirm-cartons.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {fixture,ok,sku} from '../helpers/warehouse-lifecycle-fixture.ts';
import {postMoves} from '../../src/modules/inventory/api/ledger.ts';
import {incomingShipments} from '../../src/modules/suppliers/schema.ts';

/** Trang Sản phẩm › Tồn theo kho: tồn, đang giao dịch (khớp lượng mọi chỗ bán trừ), đang về, có thể bán, kèm chứng từ. */
test('tồn chi tiết theo kho: đang giao dịch có chứng từ giữ, đang về có đơn mua, có thể bán = tồn − giao dịch; người không mua hàng không thấy chi tiết đơn mua',async()=>{
 const f=await fixture(),c=f.cookies;
 await postMoves(f.db,'mgr',[{sku,warehouseId:'vig',qty:8,kind:'adjust',refType:'adjustment',refId:'stock-8'}]);
 ok(await f.call(`/orders/${f.order.id}/holds`,c.emp,'POST',{clientKey:crypto.randomUUID()}),201);
 await f.db.update(incomingShipments).set({approvalStatus:'approved',receivingWarehouseId:'vig'}).where(eq(incomingShipments.id,'a1'));
 const d=ok(await f.call(`/products/${sku}/stock-detail`,c.mgr));
 const vig=d.warehouses.find((w:any)=>w.id==='vig');
 assert.deepEqual([vig.onHand,vig.held,vig.sellable],[8,5,3],JSON.stringify(vig));
 assert.deepEqual(vig.heldDocs.map((x:any)=>[x.kind,x.qty,x.href.startsWith('#/orders/')]),[['order',5,true]]);
 assert.ok(vig.incoming>=5,'đơn mua a1 đang về kho VIGIFTS');
 assert.ok(vig.incomingDocs.some((x:any)=>x.kind==='purchase'&&x.href==='#/purchases/a1'));
 const other=d.warehouses.find((w:any)=>w.id==='other');assert.deepEqual([other.onHand,other.held,other.sellable],[10,0,10]);
 assert.equal(d.totals.onHand,18);assert.equal(d.totals.sellable,13);
 // Nhân viên kinh doanh: thấy số lượng đang về, không thấy chi tiết đơn mua.
 const emp=ok(await f.call(`/products/${sku}/stock-detail`,c.emp));
 assert.equal(emp.canSeeIncomingDocs,false);assert.deepEqual(emp.warehouses.find((w:any)=>w.id==='vig').incomingDocs,[]);
 assert.equal(emp.warehouses.find((w:any)=>w.id==='vig').incoming,vig.incoming);
 assert.equal((await f.call('/products/khong-co/stock-detail',c.mgr)).status,404);
 assert.equal((await f.call(`/products/${sku}/stock-detail`,'')).status,401);
});

async function quoteHold(f:Awaited<ReturnType<typeof fixture>>,qty:number){
 const q=ok(await f.call('/quotes',f.cookies.emp,'POST',{type:'HRC',quoteNo:'STOCK-Q-'+crypto.randomUUID(),customer:'Khách kiểm thử giữ',vat:8,rows:[{sku,name:'Bộ trà',unit:'Bộ',qty,price:2000}]}),201);
 ok(await f.call('/quotes/'+q.id+'/approve',f.cookies.mgr,'POST',{revision:1}));
 const hold=ok(await f.call('/quotes/'+q.id+'/hold',f.cookies.mgr,'POST',{}),201);
 return {q,qty:hold.held[0]?.qty??0};
}
for(const [a,b,reserved] of [[10,10,6],[30,8,20],[4755,81,840],[3,10,20],[10,10,0],[0,10,6]] as const)test(`tổng khả dụng không cộng độc lập các kho: ${a}+${b}, giữ chung ${reserved}`,async()=>{
 const f=await fixture(),c=f.cookies;
 if(a)await postMoves(f.db,'mgr',[{sku,warehouseId:'vig',qty:a,kind:'adjust',refType:'adjustment',refId:'stock-a'}]);
 if(b!==10)await postMoves(f.db,'mgr',[{sku,warehouseId:'other',qty:b-10,kind:'adjust',refType:'adjustment',refId:'stock-b'}]);
 const held=reserved?(await quoteHold(f,reserved)).qty:0;
 assert.equal(held,Math.min(a+b,reserved));
 const d=ok(await f.call(`/products/${sku}/stock-detail`,c.mgr));
 assert.deepEqual(d.warehouses.map((w:any)=>[w.id,w.sellable]).sort(),[['other',Math.max(0,b-Math.max(0,held-a))],['vig',Math.max(0,a-Math.max(0,held-b))]]);
 assert.equal(d.totals.onHand,a+b);
 assert.equal(d.totals.held,held);
 assert.equal(d.totals.sellable,Math.max(0,a+b-held));
 if(d.totals.sellable>0){
  const probe=await quoteHold(f,Math.max(1000,a+b+1));
  assert.equal(probe.qty,d.totals.sellable,'cùng giới hạn thực với API giữ hàng báo giá');
 }
});

test('giữ riêng một kho + giữ chung: không trừ hai lần, khả dụng khớp API báo giá; hàng về tách biệt',async()=>{
 const f=await fixture(),c=f.cookies;
 await postMoves(f.db,'mgr',[{sku,warehouseId:'vig',qty:10,kind:'adjust',refType:'adjustment',refId:'stock-10'}]);
 await f.hold();
 assert.equal((await quoteHold(f,6)).qty,6);
 await f.db.update(incomingShipments).set({approvalStatus:'approved',receivingWarehouseId:'vig'}).where(eq(incomingShipments.id,'a1'));
 const d=ok(await f.call(`/products/${sku}/stock-detail`,c.mgr));
 assert.equal(d.totals.onHand,20);assert.equal(d.totals.held,11);assert.equal(d.totals.sellable,9);
 assert.ok(d.totals.incoming>=5);
 assert.equal((await quoteHold(f,1000)).qty,9);
});

test('kho riêng người xem không được thấy: tổng phạm vi đang xem không lộ số liệu kho riêng',async()=>{
 const f=await fixture(),c=f.cookies;
 await postMoves(f.db,'mgr',[{sku,warehouseId:'vig',qty:10,kind:'adjust',refType:'adjustment',refId:'stock-10'}]);
 assert.equal((await quoteHold(f,6)).qty,6);
 const {warehouses}=await import('../../src/modules/catalog/schema.ts');
 await f.db.update(warehouses).set({stockPrivate:true}).where(eq(warehouses.id,'other'));
 const emp=ok(await f.call(`/products/${sku}/stock-detail`,c.emp));
 assert.deepEqual(emp.warehouses.map((w:any)=>w.id),['vig']);
 assert.equal(emp.totals.onHand,10);assert.equal(emp.totals.sellable,emp.warehouses[0].sellable);
 assert.equal(emp.totals.held,emp.warehouses[0].held);
 assert.equal(JSON.stringify(emp).includes('"id":"other"'),false);
 const mgr=ok(await f.call(`/products/${sku}/stock-detail`,c.mgr));
 assert.equal(mgr.totals.sellable,14);
});

for(const mode of ['cancel','issue'] as const)test('phiếu xin lấy trước: giữ đúng phần đã về, POS/xuất đơn khác bị chặn, '+mode,async()=>{
 const {setupEarly}=await import('../helpers/purchase-early-fixture.ts');
 const {approveFixtureOrder}=await import('../helpers/approval-cost-fixture.ts');
 const {products,warehouses,pricePolicies,productPrices}=await import('../../src/modules/catalog/schema.ts');
 const {db,call,cookies:c}=await setupEarly(),mgr=c.mgr!,emp=c.emp!;
 await db.insert(products).values({sku,name:'Cốc',unit:'cái',updatedAt:'2026-10-01'});
 await db.insert(warehouses).values({id:'receive',name:'Kho',kind:'stock'});
 await postMoves(db,'mgr',[{sku,warehouseId:'receive',qty:500,kind:'opening',refType:'opening',refId:'opening'}]);
 const q=ok(await call('/quotes',emp,'POST',{type:'HRC',quoteNo:'HRC-'+crypto.randomUUID(),customer:'Khách kiểm thử',vat:8,rows:[2810,100].map(qty=>({name:'Cốc',sku,unit:'cái',qty,price:10000}))}),201);
 ok(await call('/quotes/'+q.id+'/approve',mgr,'POST',{revision:1}));
 const order=ok(await call('/orders',mgr,'POST',{quoteId:q.id,warehouseId:'receive'}),201).id;
 ok(await approveFixtureOrder({db,call},'/orders/'+order+'/status',mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true}));
 const path='/orders/'+order+'/packing';
 const first=ok(await call(path+'?early=1',mgr)).lines[0];
 const draft=ok(await call('/purchase-early-requests',mgr,'POST',{clientKey:crypto.randomUUID(),pickupDate:'2026-10-24',lines:[{sku,quantity:1300}],packingLineId:first.id}),201);
 const sent=ok(await call('/purchase-early-requests/'+draft.id+'/submit',mgr,'POST',{revision:draft.request.revision}));
 ok(await call('/supplier-portal/early-requests/'+sent.request.lines[0].id+'/respond',c.ncc,'POST',{status:'accepted'}));
 const x=ok(await call(path+'?early=1',mgr)).lines[0].early[0];
 ok(await call(path,mgr,'POST',{allocations:[{orderLineId:first.id,source:'warehouse',sourceNote:'Chờ về · '+x.ticket+' · '+x.purchase,earlyId:x.id,earlyFingerprint:x.fingerprint,qty:1300}],schedule:{plannedDate:'2030-01-15'},sendToWarehouse:true}),201);
 const slip=ok(await call(path,mgr)).slips.find((s:any)=>s.planSource==='incoming');
 const detail=async()=>ok(await call(`/products/${sku}/stock-detail`,mgr));
 const before=await detail();
 assert.deepEqual([before.totals.onHand,before.totals.held,before.totals.sellable],[500,500,0]);
 const receive=(goodQty:number)=>call('/purchase-orders/a1/receipts',mgr,'POST',{clientKey:crypto.randomUUID(),earlyRequestId:draft.id,createSapo:false,receivedDate:'2026-10-24',warehouse:'Kho',lines:[{lineId:'line-a1',goodQty,damagedQty:0}]});
 ok(await receive(300),201);
 const partial=await detail();
 assert.deepEqual([partial.totals.onHand,partial.totals.held,partial.totals.sellable],[800,800,0]);
 assert.ok(partial.warehouses[0].heldDocs.some((d:any)=>d.kind==='packing'&&d.qty===300));
 ok(await receive(1000),201);
 const full=await detail();
 assert.deepEqual([full.totals.onHand,full.totals.held,full.totals.sellable],[1800,1800,0]);
 assert.ok(full.warehouses[0].heldDocs.some((d:any)=>d.kind==='packing'&&d.qty===1300));
 const {reservedBySku}=await import('../../src/modules/sales/api/pos-store.ts');
 const {assertFreeStock}=await import('../../src/modules/sales/api/stock-free.ts');
 // Both POS checkout (specific and all-SKU snapshots) and export must use this budget.
 const posReserved=(await reservedBySku(db,[sku],'receive')).get(sku)??0;
 assert.equal((await reservedBySku(db,undefined,'receive')).get(sku),1800);
 const exportGuard=await db.transaction(async tx=>{try{await assertFreeStock(tx,'receive',[{sku,qty:1}],{actor:{id:'emp',role:'employee'},context:{module:'test',entityType:'test',entityId:'test',refNo:'test'}});return 'allowed';}catch(e:any){return e.code;}});

 await db.update(products).set({brand:'LocknLock'}).where(eq(products.sku,sku));
 await db.insert(pricePolicies).values([{id:'retail-vat',name:'Giá + VAT'},{id:'retail',name:'Giá lẻ'}]);
 await db.insert(productPrices).values([{sku,policyId:'retail-vat',price:108000},{sku,policyId:'retail',price:100000}]);
 const register=ok(await call('/pos/registers',mgr,'POST',{name:'Quầy Lock',warehouseId:'receive',pricePolicyId:'retail-vat',secondPricePolicyId:'retail',taxRate:8}));
 ok(await call('/cash/config',mgr,'POST',{openingAmount:500000,reason:'Tiền đầu kỳ kiểm thử'}));
 const shift=ok(await call('/pos/shifts/open',mgr,'POST',{key:crypto.randomUUID(),registerId:register.id,openingCash:500000}),201);
 const customer=ok(await call('/pos/customers',mgr,'POST',{name:'Khách thử POS',phone:'0901234567'}),201);
 const snapshotStock=ok(await call('/pos/stock-snapshot?registerId='+register.id+'&pricePolicyId=retail-vat',mgr));
 const row=snapshotStock.rows.find((r:any[])=>r[0]===sku);
 assert.deepEqual([row[2],row[3]],[1800,1800],'snapshot all SKU also reserves received plan');
 const cart={key:crypto.randomUUID(),customerId:customer.id,registerId:register.id,shiftId:shift.id,pricePolicyId:'retail-vat',rows:[{sku,qty:1,discountType:'percent',discountValue:0}],method:'cash',tendered:108000};
 const {salesOrders,customerPayments}=await import('../../src/modules/sales/schema.ts');
 const {stockMoves}=await import('../../src/modules/inventory/schema.ts');
 const snapshot=async()=>[await db.select().from(salesOrders),await db.select().from(customerPayments),await db.select().from(stockMoves)];
 const beforeCheckout=await snapshot();
 const denied=await call('/pos/checkout',mgr,'POST',cart);

 assert.equal(denied.status,409,JSON.stringify(denied.data));assert.equal(denied.data.code,'POS_STOCK_SHORT');
 assert.deepEqual(await snapshot(),beforeCheckout);
 assert.equal(posReserved,1800);assert.equal(exportGuard,'HELD_FOR_OTHER_ORDER');
 if(mode==='cancel'){
  ok(await call('/packing/'+slip.id+'/cancel',mgr,'POST',{}));
  const released=await detail();
  assert.deepEqual([released.totals.onHand,released.totals.held,released.totals.sellable],[1800,500,1300]);
  ok(await call('/pos/checkout',mgr,'POST',{...cart,key:crypto.randomUUID()}),201);
  assert.equal((await detail()).totals.onHand,1799);
  // Separate route/transaction: after release the same last 1299 units are being
  // promised by a quote while POS attempts another one. PostgreSQL must serialize
  // these via stock_holds; the quote may be capped and never double-promise.
  const competing=ok(await call('/quotes',emp,'POST',{type:'HRC',quoteNo:'RACE-'+crypto.randomUUID(),customer:'Khách tranh tồn',vat:8,rows:[{name:'Cốc',sku,unit:'cái',qty:1299,price:10000}]}),201);
  ok(await call('/quotes/'+competing.id+'/approve',mgr,'POST',{revision:1}));
  const [sale,hold]=await Promise.all([call('/pos/checkout',mgr,'POST',{...cart,key:crypto.randomUUID()}),call('/quotes/'+competing.id+'/hold',mgr,'POST',{})]);
  const held=ok(hold,201).held[0].qty;
  assert.ok(sale.status===201||sale.status===409,JSON.stringify(sale.data));
  if(sale.status===409)assert.equal(sale.data.code,'POS_STOCK_SHORT');
  assert.equal(held+(sale.status===201?1:0),1299);
  assert.equal((await detail()).totals.sellable,0);
 }else{
  if(slip.status==='draft')ok(await call('/packing/'+slip.id+'/send',mgr,'POST',{}));
  const photo='data:image/jpeg;base64,'+Buffer.from([255,216,255,224,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16]).toString('base64');
  const confirm=()=>confirmCartons(call,'/packing/'+slip.id+'/confirm',c.kho,'POST',{warehouseId:'receive',photos:[photo],pickedCounts:{[slip.lines[0].id]:1300}});
  ok(await confirm());
  const issued=await detail();
  assert.deepEqual([issued.totals.onHand,issued.totals.held,issued.totals.sellable],[500,500,0]);
  assert.equal((await db.select().from(stockMoves)).filter(m=>m.refId===slip.id).reduce((n,m)=>n+m.qty,0),-1300);
  const after=await snapshot();ok(await confirm(),409);assert.deepEqual(await snapshot(),after);
 }
});

test('phiếu đóng kho đã được order hold che: không cộng trùng, xuất một phần giảm đúng tồn và giữ',async()=>{
 const f=await fixture(),c=f.cookies;
 await postMoves(f.db,'mgr',[{sku,warehouseId:'vig',qty:10,kind:'adjust',refType:'adjustment',refId:'stock-10'}]);
 await f.hold();
 const first=await f.pack(0);
 const before=ok(await f.call(`/products/${sku}/stock-detail`,c.mgr));
 assert.deepEqual([before.totals.onHand,before.totals.held,before.totals.sellable],[20,5,15]);
 assert.equal(before.warehouses.find((w:any)=>w.id==='vig').heldDocs.filter((d:any)=>d.kind==='packing').length,0);
 const {photo}=await import('../helpers/warehouse-lifecycle-fixture.ts');
 ok(await confirmCartons(f.call,'/packing/'+first.id+'/confirm',c.kho,'POST',{warehouseId:'vig',photos:[photo]}));
 const after=ok(await f.call(`/products/${sku}/stock-detail`,c.mgr));
 assert.deepEqual([after.totals.onHand,after.totals.held,after.totals.sellable],[18,3,15]);
});

test('đơn legacy giữ chung chưa gắn kho, báo giá hết hạn/nhả giữ, không giữ lại hai lần',async()=>{
 const f=await fixture(),c=f.cookies;
 await postMoves(f.db,'mgr',[{sku,warehouseId:'vig',qty:10,kind:'adjust',refType:'adjustment',refId:'stock-10'}]);
 const {salesOrders,stockHolds}=await import('../../src/modules/sales/schema.ts');
 await f.db.update(salesOrders).set({warehouseId:null,holdMode:'legacy',holdsStock:true}).where(eq(salesOrders.id,f.order.id));
 const {q}=await quoteHold(f,3);
 const detail=async()=>ok(await f.call(`/products/${sku}/stock-detail`,c.mgr));
 const before=await detail();
 assert.deepEqual([before.totals.onHand,before.totals.held,before.totals.sellable],[20,8,12]);
 assert.equal(before.unassigned.heldDocs.reduce((n:number,d:any)=>n+d.qty,0),8);
 ok(await f.call('/quotes/'+q.id+'/hold/release',c.mgr,'POST',{}));
 assert.equal((await detail()).totals.sellable,15);
 const expired=await quoteHold(f,3);
 await f.db.update(stockHolds).set({expiresAt:'2000-01-01T00:00:00.000Z'}).where(eq(stockHolds.quoteId,expired.q.id));
 assert.equal((await detail()).totals.sellable,15);
});

test('hai kho hiện, một kho riêng: tính khả dụng đồng thời theo phạm vi và không lộ kho riêng',async()=>{
 const f=await fixture(),c=f.cookies;
 const {warehouses}=await import('../../src/modules/catalog/schema.ts');
 await f.db.insert(warehouses).values({id:'third',name:'Kho hiện 3',kind:'stock'});
 await postMoves(f.db,'mgr',[{sku,warehouseId:'vig',qty:10,kind:'adjust',refType:'adjustment',refId:'stock-10'},{sku,warehouseId:'third',qty:10,kind:'opening',refType:'opening',refId:'third-opening'}]);
 await f.db.update(warehouses).set({stockPrivate:true}).where(eq(warehouses.id,'other'));
 assert.equal((await quoteHold(f,12)).qty,12);
 const emp=ok(await f.call(`/products/${sku}/stock-detail`,c.emp));
 assert.deepEqual(emp.warehouses.map((w:any)=>w.id).sort(),['third','vig']);
 assert.deepEqual([emp.totals.onHand,emp.totals.held,emp.totals.sellable],[20,2,18]);
 assert.equal(emp.warehouses.reduce((n:number,w:any)=>n+w.sellable,0),20);
 assert.equal(JSON.stringify(emp).includes('"id":"other"'),false);
 const mgr=ok(await f.call(`/products/${sku}/stock-detail`,c.mgr));
 assert.deepEqual([mgr.totals.onHand,mgr.totals.held,mgr.totals.sellable],[30,12,18]);
});
