import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { setup } from '../helpers/pos-fixture.ts';
import { approvalCosts, approvalDebt } from '../../src/modules/sales/api/approval-preflight.ts';
import { employees } from '../../src/modules/staff/schema.ts';
import { salesOrders, salesContracts, paymentSchedules, customerPayments } from '../../src/modules/sales/schema.ts';
import { quotations } from '../../src/modules/quotes/schema.ts';
const ok=(r:any,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.data));return r.data;};

test('Chi phí: phân biệt thiếu với số 0 đã nhập; đơn không in không bắt phí in',()=>{
  const doc={type:'B2B' as const,rows:[{name:'Ly',qty:2,printFee:1000}]};
  assert.deepEqual(approvalCosts(doc),{missingPurchase:true,missingPrinting:true,missingCommission:true,missingShipping:true,missingShippingPayer:true,missingShippingCost:false});
  assert.equal(approvalCosts({...doc,printing:{totalCost:0}}).missingPrinting,false);
  assert.equal(approvalCosts({...doc,rows:[{...doc.rows[0],printing:{unitPrice:0},commission:{value:0}}],shipping:{payer:'receiver'}}).missingCommission,false);
  assert.equal(approvalCosts({...doc,type:'HRC'}).missingPrinting,false);
  assert.equal(approvalCosts({...doc,rows:[{qty:1,printFee:1,printing:{unitPrice:0}},{qty:1,printFee:1}],printing:{totalCost:100}}).missingPrinting,true,'theo đúng chế độ chi phí từng dòng');
});

test('Kiểm tra duyệt có kiểm quyền, thiếu phí in bị chặn ở server; CK/ship cần xác nhận',async()=>{
  const f=await setup();
  const q=ok(await f.call('/quotes',f.mgr,'POST',{type:'B2B',quoteNo:'REVIEW_001',customer:'Khách kiểm tra',date:'2026-10-21',vat:8,rows:[{name:'Ly',sku:'00123',qty:1,price:100000,printFee:2000,costPrice:40000}]}),201);
  const order=ok(await f.call('/orders',f.mgr,'POST',{quoteId:q.id}),201);
  assert.equal((await f.call('/orders/'+order.id+'/approval-preflight',f.ncc)).status,403);
  assert.equal((await f.call('/orders/'+order.id+'/approval-preflight',f.emp)).status,403);
  const review=ok(await f.call('/orders/'+order.id+'/approval-preflight',f.mgr));assert.equal(review.costs.missingPrinting,true);
  await f.db.update(employees).set({canApprove:true}).where(eq(employees.id,'emp'));
  const delegated=ok(await f.call('/orders/'+order.id+'/approval-preflight',f.emp));
  assert.equal(delegated.costs.missingPrinting,true);
  assert.equal(delegated.costPrice,undefined);assert.equal(delegated.data,undefined);
  assert.equal((await f.call('/quotes/'+q.id+'/approval-preflight',f.emp)).status,404,'quyền duyệt không mở phạm vi báo giá đã duyệt của người khác');
  const quoteReview=ok(await f.call('/quotes/'+q.id+'/approval-preflight',f.mgr));
  assert.equal(quoteReview.purchaseCostsReady,true);assert.equal(quoteReview.rows,undefined);
  const status='/orders/'+order.id+'/status';
  assert.equal((await f.call(status,f.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true})).data.code,'PRINTING_COST_REQUIRED');
  const data=ok(await f.call('/quotes/'+q.id,f.mgr));data.data.rows[0].printing={unitPrice:0};data.data.shipping={payer:'receiver'};
  ok(await f.call('/quotes/'+q.id,f.mgr,'PUT',{revision:data.revision,data:data.data}));
  assert.equal((await f.call(status,f.mgr,'PUT',{status:'confirmed',verified:true})).data.code,'COST_REVIEW_REQUIRED');
  ok(await f.call(status,f.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true}));
});

test('Nợ quá hạn cần xác nhận để tạo/duyệt; không mở quyền duyệt; trả đủ thì không cần xác nhận',async()=>{
  const f=await setup(),now=new Date().toISOString();
  const base={quoteType:'HRC' as const,customerName:'Khách cùng MST',taxCode:'0312345678',ownerId:'emp',createdBy:'emp',orderDate:'2026-01-01',createdAt:now,updatedAt:now};
  await f.db.insert(salesOrders).values([{...base,id:'old-debt',orderNo:'OLD',status:'confirmed',total:1000},{...base,id:'new-draft',orderNo:'NEW',status:'draft',submittedAt:now}]);
  await f.db.insert(paymentSchedules).values({id:'due',orderId:'old-debt',kind:'balance',amount:1000,dueDate:'2026-01-02',createdAt:now});
  await f.db.insert(customerPayments).values({id:'void-payment',orderId:'old-debt',amount:1000,method:'cash',paidAt:'2026-01-03',createdBy:'mgr',createdAt:now,voidedAt:now,voidedBy:'mgr',voidReason:'Nhập sai'});
  const review=ok(await f.call('/orders/new-draft/approval-preflight',f.mgr));
  assert.equal(review.debt.total,1000);assert.equal(review.debt.orders[0].no,'OLD');
  assert.equal((await f.call('/orders/new-draft/status',f.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true})).data.code,'CUSTOMER_DEBT_OVERDUE');
  const quote=ok(await f.call('/quotes',f.mgr,'POST',{type:'HRC',quoteNo:'DEBT_001',customer:'Khách cùng MST',customerTaxCode:base.taxCode,customerCode:'C001',date:'2026-10-21',vat:8,shipping:{payer:'receiver'},rows:[{name:'Ly',qty:1,price:1000,costPrice:500}]}),201);
  assert.equal((await f.call('/orders',f.mgr,'POST',{quoteId:quote.id})).data.code,'CUSTOMER_DEBT_OVERDUE');
  assert.equal((await f.call('/contracts',f.mgr,'POST',{quoteId:quote.id,legalEntity:'BN'})).data.code,'CUSTOMER_DEBT_OVERDUE');
  assert.equal(ok(await f.call('/quotes/'+quote.id+'/approval-preflight',f.mgr)).debt.total,1000);
  assert.equal((await f.call('/orders',f.mgr,'POST',{quoteId:quote.id,debtWarningAccepted:'true'})).data.code,'CUSTOMER_DEBT_OVERDUE','chỉ chấp nhận boolean true');
  const continued=ok(await f.call('/orders',f.mgr,'POST',{quoteId:quote.id,debtWarningAccepted:true}),201);
  assert.ok([403,404].includes((await f.call('/orders/'+continued.id+'/status',f.emp,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true,debtWarningAccepted:true})).status),'xác nhận cảnh báo không mở quyền duyệt');
  ok(await f.call('/orders/'+continued.id+'/status',f.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true,debtWarningAccepted:true}));
  const contractQuote=ok(await f.call('/quotes',f.mgr,'POST',{type:'HRC',quoteNo:'DEBT_002',customer:'Khách cùng MST',customerTaxCode:base.taxCode,customerCode:'C001',date:'2026-10-21',vat:8,shipping:{payer:'receiver'},rows:[{name:'Ly',qty:1,price:1000,costPrice:500}]}),201);
  const contract=ok(await f.call('/contracts',f.mgr,'POST',{quoteId:contractQuote.id,legalEntity:'BN',debtWarningAccepted:true}),201);
  ok(await f.call('/orders/'+contract.orderId+'/status',f.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true,debtWarningAccepted:true}));
  assert.equal((await f.call('/orders',f.ncc,'POST',{quoteId:contractQuote.id,debtWarningAccepted:true})).status,403);

  assert.equal((await approvalDebt(f.db,null,'')).total,0,'không gộp khách lẻ tên giống nhau');
  await f.db.update(customerPayments).set({voidedAt:null,voidedBy:null}).where(eq(customerPayments.id,'void-payment'));
  assert.equal(ok(await f.call('/orders/new-draft/approval-preflight',f.mgr)).debt.total,0);
  ok(await f.call('/orders/new-draft/status',f.mgr,'PUT',{status:'confirmed',verified:true}));
});

test('Màn duyệt một bước: kiểm tra duyệt trả điều khoản thanh toán và thông tin giao hàng lấy từ báo giá / đơn, không lộ giá vốn cho người được chỉ định',async()=>{
  const f=await setup();
  const q=ok(await f.call('/quotes',f.mgr,'POST',{type:'B2B',quoteNo:'TERMS_001',customer:'Khách điều khoản',date:'2026-10-21',vat:8,paymentTerms:{depositRate:30,balanceTerm:'7'},
    rows:[{name:'Ly',sku:'00123',qty:1,price:100000,costPrice:40000}]}),201);
  const order=ok(await f.call('/orders',f.mgr,'POST',{quoteId:q.id,deliveryDate:'2026-11-05',deliveryAddress:'12 Lê Lợi, Q1',receiverName:'Chị Lan',receiverPhone:'0900000000'}),201);
  const review=ok(await f.call('/orders/'+order.id+'/approval-preflight',f.mgr));
  assert.equal(review.terms.kind,'order');assert.equal(review.terms.depositRate,30);assert.equal(review.terms.balanceDays,7);
  assert.equal(review.terms.deliveryDate,'2026-11-05');assert.equal(review.terms.deliveryAddress,'12 Lê Lợi, Q1');assert.equal(review.terms.receiver,'Chị Lan · 0900000000');
  await f.db.update(employees).set({canApprove:true}).where(eq(employees.id,'emp'));
  const delegated=ok(await f.call('/orders/'+order.id+'/approval-preflight',f.emp));
  assert.equal(delegated.terms.depositRate,30);assert.equal(delegated.purchaseCosts,undefined,'không lộ giá vốn');
});

test('Lưu chi phí lúc duyệt HĐKT: không kéo % cọc báo giá đè lên HĐKT, HĐKT chưa có ngày ký vẫn lưu được',async()=>{
  const f=await setup();
  const q=ok(await f.call('/quotes',f.mgr,'POST',{type:'B2B',quoteNo:'COST_ONLY_001',customer:'Khách HĐKT',customerTaxCode:'0312345679',customerCode:'C009',date:'2026-10-21',vat:8,notes:'- Thanh toán: Bên A thanh toán cho Bên B 30% giá trị của hợp đồng ngay sau khi ký hợp đồng. Thanh toán 70% còn lại trong vòng 5 ngày kể từ ngày giao hàng.',
    rows:[{name:'Nón',sku:'NON',qty:10,price:100000,printFee:2000,costPrice:55000}]}),201);
  const contract=ok(await f.call('/contracts',f.mgr,'POST',{quoteId:q.id,legalEntity:'BN',depositRate:0}),201);
  // Như hồ sơ thật: báo giá ghi cọc 30%, HĐKT lập 0% và chưa có ngày ký / ngày dự kiến ký.
  const [k]=await f.db.select().from(salesContracts).where(eq(salesContracts.id,contract.id));
  const doc=JSON.parse(k!.data);delete doc.plannedSigningDate;delete doc.confirmedTermsVersion;if(doc.details)delete doc.details.signedDate;
  await f.db.update(salesContracts).set({data:JSON.stringify(doc),signedDate:null}).where(eq(salesContracts.id,contract.id));
  const [row]=await f.db.select().from(quotations).where(eq(quotations.id,q.id));
  const qdoc=JSON.parse(row!.data);delete qdoc.contractDocument;
  await f.db.update(quotations).set({data:JSON.stringify(qdoc)}).where(eq(quotations.id,q.id));
  const before=(await f.db.select().from(salesContracts).where(eq(salesContracts.id,contract.id)))[0]!;
  const quote=ok(await f.call('/quotes/'+q.id,f.mgr));
  quote.data.rows[0].printing={unitPrice:0};quote.data.rows[0].costPrice=56000;quote.data.shipping={...quote.data.shipping,payer:'sender',cost:120000};
  const saved=ok(await f.call('/quotes/'+q.id,f.mgr,'PUT',{revision:quote.revision,data:quote.data}));
  assert.equal(saved.revision,quote.revision+1);
  const after=(await f.db.select().from(salesContracts).where(eq(salesContracts.id,contract.id)))[0]!;
  assert.equal(after.depositRate,0,'giữ % cọc của HĐKT');assert.equal(after.revision,before.revision,'không đụng HĐKT');
  // Sửa nội dung khách thấy (số lượng) vẫn đồng bộ như cũ → HĐKT thiếu ngày thì báo đúng lý do.
  quote.data.rows[0].qty=12;
  const blocked=await f.call('/quotes/'+q.id,f.mgr,'PUT',{revision:saved.revision,data:quote.data});
  assert.equal(blocked.status,409);assert.equal(blocked.data.code,'CONTRACT_DATE_REQUIRED');
});
