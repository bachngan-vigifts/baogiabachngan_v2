import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from '../helpers/pos-fixture.ts';
import {approveFixtureOrder} from '../helpers/approval-cost-fixture.ts';
import {eq} from 'drizzle-orm';
import {deliveryLines,salesContracts,salesOrders,salesOrderLines,customerPayments,paymentSchedules,orderStockHolds} from '../../src/modules/sales/schema.ts';
import {stockBalances,stockMoves} from '../../src/modules/inventory/schema.ts';
for (const route of ['orders','contracts']) test(route + ' sửa hàng sau chọn VAT, không tự đổi khách hoặc thuế', async () => {
  const f = await setup();

  const q = await f.call('/quotes',f.mgr,'POST',{
    type:'HRC', quoteNo:'HRC_LINKED_'+route, customer:'Khách thử', customerTaxCode:'0312345679', vat:8, vatChoice:8,
    rows:[{sku:'A',name:'Tô',unit:'Cái',price:56950,qty:80,taxRate:8},
      {sku:'B',name:'Hũ',unit:'Cái',price:82000,qty:10,taxRate:8}]
  });
  assert.equal(q.status,201);
  const made = await f.call('/'+route,f.mgr,'POST',{quoteId:q.data.id,warehouseId:'pos-wh',legalEntity:'BN',depositRate:50,paymentDays:5,pushSapo:false});
  assert.equal(made.status,201,JSON.stringify(made.data.error));
  const path = '/quotes/'+q.data.id;
  const read = async () => (await f.call(path,f.mgr)).data;
  const order = async () => (await f.call('/orders/'+(made.data.orderId||made.data.id),f.mgr)).data;
  const save = (doc:any) => f.call(path,f.mgr,'PUT',{revision:doc.revision,data:doc.data,rememberCustomer:true,
    deliveryConfirmation:{buyerId:'',address:'',fromQuotePrompt:true}});
  const first = await read();
  first.data.rows[0].qty = 82;
  Object.assign(first.data.rows[1],{price:81000,discountType:'amount',discount:12000});
  const result = await save(first);
  assert.equal(result.status,200,JSON.stringify(result.data.error));
  const d = await order(), updated = await read();
  assert.equal(d.order.customerId,null);
  assert.ok(!updated.data.customerId);
  assert.equal(d.order.total,Math.round(82*56950*1.08+690000*1.08));
  assert.equal(d.schedules.reduce((sum:number,s:any)=>sum+s.amount,0),d.order.total);
  if (route==='contracts') assert.equal(d.contract.value,d.order.total);
  assert.equal((await save(first)).status,409);
  const wrong = structuredClone(updated);
  wrong.data.rows[0].taxRate = 10;
  assert.equal((await save(wrong)).data.code,'QUOTE_VAT_LINKED');
  assert.equal((await read()).revision,updated.revision);
  assert.equal((await order()).order.total,d.order.total);
  for(const add of [true,false]){
    const changed=structuredClone(updated);
    if(add)changed.data.rows.push({...changed.data.rows[0],sku:'C',name:'Ly',id:crypto.randomUUID()});
    else changed.data.rows.pop();
    assert.equal((await save(changed)).data.code,'QUOTE_VAT_LINKED');
  }
  await f.db.update(salesOrders).set({invoiceStatus:'requested'}).where(eq(salesOrders.id,d.order.id));
  updated.data.rows[0].qty=84;
  assert.equal((await save(updated)).data.code,'QUOTE_VAT_LINKED');
  assert.equal((await order()).order.total,d.order.total);
});

for(const referenced of [true,false]) test('Duplicate logo rows retain original IDs, referenced='+referenced,async()=>{
 const f=await setup();
 const q=await f.call('/quotes',f.mgr,'POST',{type:'B2B',quoteNo:'B2B-DUP-REVIEW',customer:'Fixture Buyer',customerTaxCode:'0312345679',customerAddress:'Kho fixture',vat:8,vatChoice:8,rows:[{sku:'00123',name:'Ly sứ',unit:'cái',qty:2,price:100000,taxRate:8,printDescription:'Logo A',deliveryDate:'2026-12-31'},{sku:'00123',name:'Ly sứ',unit:'cái',qty:3,price:200000,taxRate:8,printDescription:'Logo B',deliveryDate:'2027-01-02'}]});
 assert.equal(q.status,201,JSON.stringify(q.data));
 const made=await f.call('/orders',f.mgr,'POST',{quoteId:q.data.id,warehouseId:'pos-wh',pushSapo:false});assert.equal(made.status,201,JSON.stringify(made.data));
 const id=made.data.id;
 if(referenced){
 const approved=await approveFixtureOrder(f,`/orders/${id}/status`,f.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true});assert.equal(approved.status,200,JSON.stringify(approved.data));
 const before=(await f.call('/orders/'+id,f.mgr)).data;
 const picked=await f.call('/deliveries',f.mgr,'POST',{orderId:id,plannedDate:'2026-12-31',address:'Kho fixture',lines:[{orderLineId:before.lines[0].id,qty:1}]});assert.equal(picked.status,201,JSON.stringify(picked.data));
   const receipt=await f.call('/payments',f.mgr,'POST',{orderId:id,key:crypto.randomUUID(),amount:10000,method:'other',note:'Bù trừ kiểm thử'});
   assert.equal(receipt.status,201,JSON.stringify(receipt.data));
 }
 const read=async()=>(await f.call('/quotes/'+q.data.id,f.mgr)).data;


 const snapshot=async()=>({
   quote:await read(), order:await f.db.select().from(salesOrders),
   lines:await f.db.select().from(salesOrderLines).orderBy(salesOrderLines.id),
   trips:await f.db.select().from(deliveryLines), holds:await f.db.select().from(orderStockHolds),
   plans:await f.db.select().from(paymentSchedules), receipts:await f.db.select().from(customerPayments),
   balance:await f.db.select().from(stockBalances), moves:await f.db.select().from(stockMoves)
 });
 const save=async(edit:(rows:any[])=>void)=>{
   const doc=await read();
   edit(doc.data.rows);
   return f.call('/quotes/'+q.data.id,f.mgr,'PUT',{revision:doc.revision,data:doc.data,rememberCustomer:true});
 };
 const block=async(edit:(rows:any[])=>void)=>{
   const before=await snapshot();
   const result=await save(edit);
   assert.equal(result.status,409,JSON.stringify(result.data));
   assert.equal(result.data.code,'QUOTE_VAT_LINKED');
   assert.deepEqual(await snapshot(),before);
 };
 const swap=([a,b]:any[])=>{[a.qty,b.qty]=[b.qty,a.qty];[a.price,b.price]=[b.price,a.price];};
 await block(rows=>rows.push({...rows[0],id:crypto.randomUUID()}));
 await block(rows=>rows.pop());
 await block(swap);
});

test('Hai mã hiển thị cùng quy về dòng thủ công, không mở sửa số lượng', async()=>{
  const f=await setup();
  const rows=['SHOW-A','SHOW-B'].map((sku,i)=>({sku,manualLine:true,name:'In',unit:'Bộ',qty:i+2,
    price:100000,taxRate:8,printDescription:'Logo '+sku}));
  const q=await f.call('/quotes',f.mgr,'POST',{type:'B2B',quoteNo:'MANUAL',customer:'Khách thử',vat:8,vatChoice:8,rows});
  const made=await f.call('/orders',f.mgr,'POST',{quoteId:q.data.id,warehouseId:'pos-wh',pushSapo:false});
  assert.equal(made.status,201);
  const path='/quotes/'+q.data.id;
  const doc=(await f.call(path,f.mgr)).data;
  doc.data.rows[0].qty=4;
  const result=await f.call(path,f.mgr,'PUT',{revision:doc.revision,data:doc.data});
  assert.equal(result.status,409);
  assert.equal(result.data.code,'QUOTE_VAT_LINKED');
});

test('Manager linked edit validates link, mixed VAT, product changes and invoice lock',async()=>{
  const f=await setup();
  const q=await f.call('/quotes',f.mgr,'POST',{type:'HRC',quoteNo:'VAT-EDIT',customer:'Khách thử',vat:8,vatChoice:8,
    rows:[{sku:'A',name:'Đĩa',unit:'Cái',qty:20,price:46000,taxRate:8},
          {sku:'B',name:'Ly',unit:'Cái',qty:1,price:5000,taxRate:10}]});
  assert.equal(q.status,201);
  const created=await f.call('/orders',f.mgr,'POST',{quoteId:q.data.id,warehouseId:'pos-wh',pushSapo:false});
  assert.equal(created.status,201);
  const id=created.data.id,path='/quotes/'+q.data.id;
  const read=async()=>(await f.call(path,f.mgr)).data;
  const order=async()=>(await f.call('/orders/'+id,f.mgr)).data;
  const save=(doc:any,linkedOrderId=id,who=f.mgr)=>f.call(path,who,'PUT',{revision:doc.revision,data:doc.data,linkedOrderId});
  const doc=await read(), initial=await order();
  Object.assign(doc.data,{vat:10,vatChoice:10});
  Object.assign(doc.data.rows[0],{taxRate:10,vatFrom8:true});
  assert.equal((await save(doc,crypto.randomUUID())).status,409);
  assert.ok([403,404,409].includes((await save(doc,id,f.emp)).status));
  const bad=structuredClone(doc);
  bad.data.rows[1].vatFrom8=true;
  assert.equal((await save(bad)).status,409);
  assert.equal((await read()).revision,doc.revision);
  const result=await save(doc);
  assert.equal(result.status,200,JSON.stringify(result.data.error));
  const back=await read();
  Object.assign(back.data,{vat:8,vatChoice:8});
  back.data.rows[0].taxRate=8;
  delete back.data.rows[0].vatFrom8;
  back.data.rows.push({sku:'C',name:'Tô',unit:'Cái',qty:3,price:10000,taxRate:8});
  assert.equal((await save(back)).status,200);
  const edited=await order();
  assert.deepEqual(edited.lines.map((l:any)=>l.taxRate),[8,10,8]);
  assert.equal(edited.lines[1].id,initial.lines[1].id);
  const remove=await read();
  remove.data.rows.splice(1,1);
  assert.equal((await save(remove)).status,200);
  const replaced=await read();
  Object.assign(replaced.data.rows[1],{sku:'D',name:'Hũ'});
  assert.equal((await save(replaced)).status,200);
  const fresh=await order();
  assert.deepEqual(fresh.lines.map((l:any)=>l.sku),['A','D']);
  assert.equal(fresh.lines[0].id,initial.lines[0].id);
  await f.db.update(salesOrders).set({invoiceStatus:'requested'}).where(eq(salesOrders.id,id));
  const locked=await read();
  Object.assign(locked.data,{vat:10,vatChoice:10});
  for(const row of locked.data.rows)Object.assign(row,{taxRate:10,vatFrom8:true});
  assert.equal((await save(locked)).status,409);
  assert.equal((await order()).order.total,fresh.order.total);
  assert.equal((await read()).revision,locked.revision);
});

test('A signed HĐKT cannot be rewritten by the Manager VAT switch',async()=>{
  const f=await setup();
  const q=await f.call('/quotes',f.mgr,'POST',{type:'HRC',quoteNo:'SIGNED-VAT',customer:'Khách thử',customerTaxCode:'0312345679',
    vat:8,rows:[{sku:'A',name:'Đĩa',unit:'Cái',qty:20,price:46000,taxRate:8}]});
  const created=await f.call('/contracts',f.mgr,'POST',{quoteId:q.data.id,warehouseId:'pos-wh',legalEntity:'BN',depositRate:50,paymentDays:5,pushSapo:false});
  assert.equal(created.status,201);
  const id=created.data.orderId,path='/quotes/'+q.data.id;
  await f.db.update(salesContracts).set({signedDate:'2026-12-30'}).where(eq(salesContracts.orderId,id));
  const doc=(await f.call(path,f.mgr)).data;
  Object.assign(doc.data,{vat:10,vatChoice:10});
  Object.assign(doc.data.rows[0],{taxRate:10,vatFrom8:true});
  const result=await f.call(path,f.mgr,'PUT',{revision:doc.revision,data:doc.data,linkedOrderId:id});
  assert.equal(result.status,409);
  assert.equal(result.data.code,'CONTRACT_DOCUMENT_LOCKED');
  assert.equal((await f.call(path,f.mgr)).data.revision,doc.revision);
});
