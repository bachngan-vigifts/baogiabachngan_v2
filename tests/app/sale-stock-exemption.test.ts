import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {customerPayments,salesOrders,salesOrderLines,packingSlipLines} from '../../src/modules/sales/schema.ts';
import {quotations} from '../../src/modules/quotes/schema.ts';
import {products} from '../../src/modules/catalog/schema.ts';
import {postMoves} from '../../src/modules/inventory/api/ledger.ts';
import {stockMoves,stockBalances} from '../../src/modules/inventory/schema.ts';
import {crmStockFulfilment,assertCrmOrderCompletion} from '../../src/modules/sales/api/crm-stock-lifecycle.ts';
import {eligibleSaleStockSkus,protectedSaleBrand,stockExemptionProofs} from '../../src/modules/sales/api/sale-stock-exemption.ts';
const photo='data:image/jpeg;base64,'+'A'.repeat(200);
import {setupSaleStock} from '../helpers/sale-stock-exemption-fixture.ts';
test('Sale VIGIFTS confirms without stock, keeps proof for dispatch, replay/cancel cannot create inventory',async()=>{
 const f=await setupSaleStock();
 assert.equal((await f.call('/orders/liq-order/packing',f.mgr)).data.stockAvailability.find((l:any)=>l.sku==='GIFT').stockExempt,true);
 assert.equal((await f.call('/packing/sale-slip/confirm',f.emp,'POST',{warehouseId:'vig',photos:[photo]})).status,403);
 const race=await Promise.all([f.confirm(),f.confirm()]);assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
 assert.equal((await f.confirm()).status,409);
 assert.equal((await f.db.select().from(stockMoves).where(eq(stockMoves.sku,'GIFT'))).length,0);
 assert.equal((await f.db.select().from(stockBalances).where(eq(stockBalances.sku,'GIFT'))).length,0);
 assert.equal((await stockExemptionProofs(f.db,['sale-slip'])).size,1);
 assert.equal((await f.call('/packing/sale-slip',f.mgr)).data.lines[0].stockExempt,true);
 await assertCrmOrderCompletion(f.db,'liq-order');
 assert.equal((await crmStockFulfilment(f.db,['liq-order'],{inventoryOnly:true})).get('liq-order')?.lines[0]?.issued,0);
 // Subsequent catalogue edits cannot rewrite proof or turn an untracked issue into real stock.
 await f.db.update(products).set({brand:'Minh Long'}).where(eq(products.sku,'GIFT'));
 await assertCrmOrderCompletion(f.db,'liq-order');
 const adjusted=await f.call('/packing/sale-slip/adjust-quantities',f.mgr,'POST',{revision:2,clientKey:crypto.randomUUID(),reason:'Sửa số lượng thử',lines:[{id:'gift-line',qty:26}]});
 assert.equal(adjusted.status,409);
 await f.db.delete(customerPayments).where(eq(customerPayments.orderId,'liq-order'));
 const cancel=await f.call('/orders/liq-order/status',f.mgr,'PUT',{status:'cancelled',reason:'Hủy thử nghiệm'});
 assert.equal(cancel.status,200,JSON.stringify(cancel.data));
 assert.equal((await f.db.select().from(stockMoves).where(eq(stockMoves.sku,'GIFT'))).length,0);
});
test('protected brands, non-Sale/VIGIFTS/other warehouse/POS/missing product remain managed',async()=>{
 for(const brand of ['Minh Long',"Ly’s",'LYS','Healthy Cook','LOCK&LOCK','LocknLock'])assert.ok(protectedSaleBrand(brand));
 const f=await setupSaleStock();const [o]=await f.db.select().from(salesOrders).where(eq(salesOrders.id,'liq-order'));
 assert.deepEqual([...await eligibleSaleStockSkus(f.db,o!,'vig',['GIFT','LOCK','UNKNOWN'])],['GIFT']);
 assert.equal((await eligibleSaleStockSkus(f.db,{...o!,channel:'pos'},'vig',['GIFT'])).size,0);
 assert.equal((await eligibleSaleStockSkus(f.db,{...o!,warehouseId:'other'},'other',['GIFT'])).size,0);
 for(const data of [{type:'VIGIFTS'},{type:'B2B'},{type:'VIGIFTS',template:'sale'}]){
  await f.db.update(quotations).set({data:JSON.stringify(data)}).where(eq(quotations.id,'sale-quote'));
  const availability=(await f.call('/orders/liq-order/packing',f.mgr)).data.stockAvailability;
  assert.deepEqual(availability,[{sku:'GIFT',warehouseId:'vig',onHand:0,reservedOther:0,available:0}]);
  assert.equal(Object.hasOwn((await f.call('/packing/sale-slip',f.mgr)).data.lines[0],'stockExempt'),false);
  const r=await f.confirm();assert.equal(r.status,409,JSON.stringify(r.data));assert.equal(r.data.code,'STOCK_SHORT');
 }
 assert.equal((await stockExemptionProofs(f.db,['sale-slip'])).size,0);
 await f.db.update(quotations).set({data:JSON.stringify({type:'B2B',template:'sale'})}).where(eq(quotations.id,'sale-quote'));
 for(const brand of ['Minh Long',"Ly’s",'Healthy Cook','Lock&Lock']){
  await f.db.update(products).set({brand}).where(eq(products.sku,'GIFT'));
  const response=await f.call('/orders/liq-order/packing',f.mgr);
  assert.deepEqual(response.data.stockAvailability,[{sku:'GIFT',warehouseId:'vig',onHand:0,reservedOther:0,available:0}]);
  assert.equal((await f.confirm()).data.code,'STOCK_SHORT');
 }
});
test('mixed slip issues only managed SKU; insufficient managed stock rolls back exemption and confirmation',async()=>{
 const f=await setupSaleStock();
 await f.db.insert(salesOrderLines).values({id:'lock-order-line',orderId:'liq-order',lineNo:2,sku:'LOCK',name:'Bình',qty:11,unitPrice:100,amount:1100});
 await f.db.insert(packingSlipLines).values({id:'lock-slip-line',slipId:'sale-slip',orderLineId:'lock-order-line',sku:'LOCK',name:'Bình',qty:11});
 const mixed=(await f.call('/orders/liq-order/packing',f.mgr)).data.stockAvailability;
 assert.deepEqual(mixed.find((l:any)=>l.sku==='LOCK'),{sku:'LOCK',warehouseId:'vig',onHand:10,reservedOther:0,available:10});
 assert.deepEqual(mixed.find((l:any)=>l.sku==='GIFT'),{sku:'GIFT',stockExempt:true,warehouseId:'vig',onHand:0,reservedOther:0,available:0});
 assert.equal((await f.confirm()).data.code,'STOCK_SHORT');assert.equal((await stockExemptionProofs(f.db,['sale-slip'])).size,0);
 await f.db.update(packingSlipLines).set({qty:10}).where(eq(packingSlipLines.id,'lock-slip-line'));
 assert.equal((await f.confirm()).status,200);
 assert.equal((await f.db.select().from(stockMoves).where(eq(stockMoves.sku,'GIFT'))).length,0);
 assert.equal((await f.db.select().from(stockBalances).where(eq(stockBalances.sku,'LOCK')))[0]?.qty,0);
});
test('exempt returns cannot manufacture restock through the normal return approval path',async()=>{
 const f=await setupSaleStock();assert.equal((await f.confirm()).status,200);
 await f.db.update(salesOrders).set({status:'delivered'}).where(eq(salesOrders.id,'liq-order'));
 await f.db.update(salesOrderLines).set({deliveredQty:27}).where(eq(salesOrderLines.id,'liq-service'));
 const created=await f.call('/orders/liq-order/returns',f.mgr,'POST',{purpose:'credit',key:crypto.randomUUID(),warehouseId:'vig',reason:'Hàng trả thử nghiệm',lines:[{orderLineId:'liq-service',qty:1,disposition:'restock'}]});
 // Approval/create may reject before saving, but neither can turn exemption proof into stock.
 if(created.status===201){const r=await f.call(`/orders/liq-order/returns/${created.data.id}/approve`,f.mgr,'POST',{});assert.equal(r.data.code,'RETURN_STOCK_EXEMPT',JSON.stringify(r.data));}
 else assert.equal(created.data.code,'RETURN_STOCK_EXEMPT',JSON.stringify(created.data));
 assert.equal((await f.db.select().from(stockMoves).where(eq(stockMoves.sku,'GIFT'))).length,0);
});

async function deliveredMixedSale(){
 const f=await setupSaleStock();
 await f.db.update(salesOrderLines).set({amount:2700}).where(eq(salesOrderLines.id,'liq-service'));
 await f.db.insert(salesOrderLines).values({id:'mixed-managed',orderId:'liq-order',lineNo:2,sku:'LOCK',name:'Bình quản tồn',qty:10,unitPrice:100,amount:1000});
 await f.db.insert(packingSlipLines).values({id:'mixed-managed-packed',slipId:'sale-slip',orderLineId:'mixed-managed',sku:'LOCK',name:'Bình quản tồn',qty:10});
 await f.db.update(salesOrders).set({subtotal:3700,tax:0,total:3700}).where(eq(salesOrders.id,'liq-order'));
 assert.equal((await f.confirm()).status,200);
 await assertCrmOrderCompletion(f.db,'liq-order');
 await f.db.update(salesOrders).set({status:'delivered'}).where(eq(salesOrders.id,'liq-order'));
 await f.db.update(salesOrderLines).set({deliveredQty:27}).where(eq(salesOrderLines.id,'liq-service'));
 await f.db.update(salesOrderLines).set({deliveredQty:10}).where(eq(salesOrderLines.id,'mixed-managed'));
 const create=async(lines:{orderLineId:string;qty:number;disposition:string}[])=>{
  const r=await f.call('/orders/liq-order/returns',f.mgr,'POST',{purpose:'credit',key:crypto.randomUUID(),warehouseId:'vig',reason:'Đối soát trả hàng đơn trộn',lines});
  assert.equal(r.status,201,JSON.stringify(r.data));return '/orders/liq-order/returns/'+r.data.id;
 };
 return {...f,create};
}

test('mixed Sale return: managed SKU restocks once and receive replay never credits gift stock',async()=>{
 const f=await deliveredMixedSale();
 const path=await f.create([{orderLineId:'mixed-managed',qty:1,disposition:'restock'}]);
 const approved=await f.call(path+'/approve',f.mgr,'POST',{});assert.equal(approved.status,200,JSON.stringify(approved.data));
 const received=await f.call(path+'/receive',f.mgr,'POST',{confirmed:true});assert.equal(received.status,200,JSON.stringify(received.data));
 const replay=await f.call(path+'/receive',f.mgr,'POST',{confirmed:true});assert.equal(replay.status,200);assert.equal(replay.data.replayed,true);
 const balances=await f.db.select().from(stockBalances);
 assert.equal(balances.find(l=>l.sku==='LOCK'&&l.warehouseId==='vig')?.qty,1);
 assert.equal(balances.some(l=>l.sku==='GIFT'),false);
 const moves=await f.db.select().from(stockMoves);
 assert.deepEqual(moves.filter(m=>m.kind==='customer_return').map(m=>({sku:m.sku,qty:m.qty})),[{sku:'LOCK',qty:1}]);
 assert.equal(moves.some(m=>m.sku==='GIFT'),false);
 const view=await f.call('/orders/liq-order/returns',f.mgr);
 const ret=view.data.returns.find((r:any)=>path.endsWith('/'+r.id));
 assert.equal(ret.lines.length,1);assert.equal(ret.lines[0].restockQty,1);assert.equal(ret.lines[0].receivedQty,1);
});

test('mixed Sale return: approve and finalize reject both restock lines atomically with RETURN_STOCK_EXEMPT',async()=>{
 const f=await deliveredMixedSale();
 const path=await f.create([{orderLineId:'mixed-managed',qty:1,disposition:'restock'},{orderLineId:'liq-service',qty:1,disposition:'restock'}]);
 const {posReturns,posReturnLines}=await import('../../src/modules/sales/return-schema.ts');
 const {auditLogs}=await import('../../src/core/db/schema.ts');
 const snapshot=async()=>Promise.all([
  f.db.select().from(stockBalances),f.db.select().from(stockMoves),f.db.select().from(posReturns),f.db.select().from(posReturnLines),
  f.db.select().from(customerPayments),f.db.select().from(salesOrders),f.db.select().from(salesOrderLines),f.db.select().from(auditLogs),
 ]);
 const before=await snapshot();
 // Pending request creation is allowed; approval/receipt must have zero partial effects.
 for(const [suffix,body]of [['/approve',{}],['/finalize',{confirmed:true}],['/finalize',{confirmed:true}]] as const){
  const r=await f.call(path+suffix,f.mgr,'POST',body);assert.equal(r.status,409);assert.equal(r.data.code,'RETURN_STOCK_EXEMPT',JSON.stringify(r.data));
  assert.deepEqual(await snapshot(),before,'no approval, receipt, credit, inventory or audit mutation on rejected action');
 }
 const [ret]=await f.db.select().from(posReturns);assert.equal(ret?.status,'pending');assert.equal(ret?.receivedAt,null);assert.equal(ret?.approvedAt,null);
 const received=await f.db.select().from(posReturnLines);assert.ok(received.every(l=>l.restockQty===0&&l.receivedQty===0));
 assert.equal((await f.db.select().from(stockBalances)).find(l=>l.sku==='LOCK')?.qty,0);
 assert.equal((await f.db.select().from(stockMoves)).filter(l=>l.kind==='customer_return').length,0);
});

test('unclassified catalogue product fails closed despite client brand; sufficient stock is debited once',async()=>{
 const f=await setupSaleStock();
 for(const brand of ['', '  ', 'Chưa phân loại', 'Không rõ', 'Unknown', 'Khác', 'N/A', 'OEM']){
  await f.db.update(products).set({brand,name:'Bình giữ nhiệt 500 ml'}).where(eq(products.sku,'GIFT'));
  assert.equal(Object.hasOwn((await f.call('/orders/liq-order/packing',f.mgr)).data.stockAvailability[0],'stockExempt'),false);
  const r=await f.call('/packing/sale-slip/confirm',f.mgr,'POST',{warehouseId:'vig',photos:[photo],brand:'Thiên Long',stockExempt:true});
  assert.equal(r.status,409);assert.equal(r.data.code,'STOCK_SHORT');
  assert.equal((await stockExemptionProofs(f.db,['sale-slip'])).size,0);
 }
 await f.db.update(products).set({brand:''}).where(eq(products.sku,'GIFT'));
 await postMoves(f.db,'mgr',[{sku:'GIFT',warehouseId:'vig',qty:30,kind:'opening',refType:'opening',refId:'gift-opening'}]);
 assert.equal((await f.confirm()).status,200);
 assert.equal((await f.confirm()).status,409);
 assert.equal((await f.db.select().from(stockBalances).where(eq(stockBalances.sku,'GIFT')))[0]?.qty,3);
 assert.equal((await stockExemptionProofs(f.db,['sale-slip'])).size,0);
});
test('only active approved catalogue brands qualify; protected aliases ignore accents and punctuation',async()=>{
 const f=await setupSaleStock();const [o]=await f.db.select().from(salesOrders).where(eq(salesOrders.id,'liq-order'));
 for(const brand of ['Minh Long I','Minh Long - LYS','Sứ dưỡng sinh','Minh Long Sứ dưỡng sinh','Lock & Lock','Lock n Lock','HÉALTHY COOK']){
  assert.ok(protectedSaleBrand(brand));
  await f.db.update(products).set({brand}).where(eq(products.sku,'GIFT'));
  assert.equal((await eligibleSaleStockSkus(f.db,o!,'vig',['GIFT'])).size,0);
 }
 await f.db.update(products).set({brand:'Thiên Long',active:false}).where(eq(products.sku,'GIFT'));
 assert.equal((await eligibleSaleStockSkus(f.db,o!,'vig',['GIFT'])).size,0);
 await f.db.update(products).set({active:true,approvalStatus:'pending'}).where(eq(products.sku,'GIFT'));
 assert.equal((await eligibleSaleStockSkus(f.db,o!,'vig',['GIFT'])).size,0);
 await f.db.update(products).set({approvalStatus:'approved'}).where(eq(products.sku,'GIFT'));
 assert.deepEqual([...await eligibleSaleStockSkus(f.db,o!,'vig',['GIFT'])],['GIFT']);
});
