import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { setup } from '../helpers/pos-fixture.ts';
import { orderSchedules, addDays, DEPOSIT_GRACE_DAYS, vietnamDate } from '../../src/modules/sales/domain/sales.ts';
import { paymentSchedules, salesOrders } from '../../src/modules/sales/schema.ts';
const ok=(r:any,status=200)=>{assert.equal(r.status,status,JSON.stringify(r.data));return r.data;};
const plan=async(f:any,orderId:string)=>(await f.db.select().from(paymentSchedules).where(eq(paymentSchedules.orderId,orderId))).map((s:any)=>[s.kind,s.amount,s.dueDate]).sort();

test('orderSchedules: cọc theo % báo giá, hạn từ ngày duyệt; không cọc thì thu toàn bộ khi giao',()=>{
  assert.deepEqual(orderSchedules(1000,30,null).map(s=>[s.kind,s.amount,s.dueDate]),[['deposit',300,null],['balance',700,null]]);
  assert.deepEqual(orderSchedules(1000,30,'2026-12-24').map(s=>s.dueDate),[addDays('2026-12-24',DEPOSIT_GRACE_DAYS),null]);
  for(const rate of [0,null,undefined,NaN,-5,101])assert.deepEqual(orderSchedules(1000,rate as any,null).map(s=>[s.kind,s.amount]),[['balance',1000]]);
  assert.deepEqual(orderSchedules(1000,100,null).map(s=>[s.kind,s.amount]),[['deposit',1000]],'cọc 100% không tạo kỳ 0 đ');
});

test('Đơn hàng từ báo giá có cọc: lập đơn tạo kỳ cọc chưa có hạn; duyệt mới tính hạn; sửa báo giá tính lại cọc',async()=>{
  const f=await setup();
  const q=ok(await f.call('/quotes',f.mgr,'POST',{type:'B2B',quoteNo:'DEP_001',customer:'Khách cọc',date:'2026-10-21',vat:0,shipping:{payer:'receiver'},paymentTerms:{depositRate:30,balanceTerm:'5'},
    rows:[{name:'Ly',sku:'LY1',qty:10,price:100000,costPrice:50000,printing:{unitPrice:0}}]}),201);
  const order=ok(await f.call('/orders',f.mgr,'POST',{quoteId:q.id}),201);
  assert.deepEqual(await plan(f,order.id),[['balance',700000,null],['deposit',300000,null]],'đơn nháp: cọc chưa có hạn → không quá hạn');
  const review=ok(await f.call('/orders/'+order.id+'/approval-preflight',f.mgr));
  assert.equal(review.terms.depositRate,30);assert.equal(review.terms.depositAmount,300000);assert.equal(review.terms.depositScheduled,true);
  // Manager sửa số lượng trên báo giá khi đơn còn nháp → cọc tính lại theo tổng mới, vẫn chưa có hạn.
  const data=ok(await f.call('/quotes/'+q.id,f.mgr));data.data.rows[0].qty=20;
  ok(await f.call('/quotes/'+q.id,f.mgr,'PUT',{revision:data.revision,data:data.data}));
  assert.deepEqual(await plan(f,order.id),[['balance',1400000,null],['deposit',600000,null]]);
  ok(await f.call('/orders/'+order.id+'/status',f.mgr,'PUT',{status:'confirmed',verified:true,costWarningsReviewed:true}));
  const due=addDays(vietnamDate().iso,DEPOSIT_GRACE_DAYS);
  assert.deepEqual(await plan(f,order.id),[['balance',1400000,null],['deposit',600000,due]],'duyệt xong: hạn cọc = ngày duyệt + 3');
  const detail=ok(await f.call('/orders/'+order.id,f.mgr));
  assert.ok(JSON.stringify(detail).includes('600000'),'chi tiết đơn có kỳ cọc');
});

test('Báo giá không ghi cọc, cọc trong ghi chú, đơn cũ một kỳ và HĐKT giữ đúng cách tính',async()=>{
  const f=await setup();
  const base={type:'B2B',customer:'Khách',date:'2026-10-21',vat:0,shipping:{payer:'receiver'},rows:[{name:'Ly',sku:'LY1',qty:1,price:1000,costPrice:500,printing:{unitPrice:0}}]};
  const none=ok(await f.call('/quotes',f.mgr,'POST',{...base,quoteNo:'DEP_NONE'}),201);
  const o1=ok(await f.call('/orders',f.mgr,'POST',{quoteId:none.id}),201);
  assert.deepEqual(await plan(f,o1.id),[['balance',1000,null]],'không cọc → thu toàn bộ khi giao');
  const noted=ok(await f.call('/quotes',f.mgr,'POST',{...base,quoteNo:'DEP_NOTE',notes:'- Thanh toán: Đặt cọc 50% khi xác nhận đơn, phần còn lại khi giao.'}),201);
  const o2=ok(await f.call('/orders',f.mgr,'POST',{quoteId:noted.id}),201);
  assert.deepEqual(await plan(f,o2.id),[['balance',500,null],['deposit',500,null]],'đọc % cọc trong ghi chú báo giá');
  // Đơn lập trước khi áp dụng (một kỳ thu khi giao): sửa báo giá không tự chèn thêm kỳ cọc.
  const legacyQuote=ok(await f.call('/quotes',f.mgr,'POST',{...base,quoteNo:'DEP_LEGACY',paymentTerms:{depositRate:40,balanceTerm:'5'}}),201);
  const o3=ok(await f.call('/orders',f.mgr,'POST',{quoteId:legacyQuote.id}),201);
  await f.db.delete(paymentSchedules).where(eq(paymentSchedules.orderId,o3.id));
  await f.db.insert(paymentSchedules).values({id:crypto.randomUUID(),orderId:o3.id,kind:'balance',amount:1000,dueDate:null,note:'Thanh toán khi giao hàng',createdAt:new Date().toISOString()});
  const lq=ok(await f.call('/quotes/'+legacyQuote.id,f.mgr));lq.data.rows[0].qty=2;
  ok(await f.call('/quotes/'+legacyQuote.id,f.mgr,'PUT',{revision:lq.revision,data:lq.data}));
  assert.deepEqual(await plan(f,o3.id),[['balance',2000,null]],'đơn cũ giữ một kỳ');
  const legacyReview=ok(await f.call('/orders/'+o3.id+'/approval-preflight',f.mgr));assert.equal(legacyReview.terms.depositScheduled,false);
  // HĐKT: lịch thu theo HĐKT thay cho lịch của đơn (cọc theo % HĐKT, hạn theo ngày ký).
  const cq=ok(await f.call('/quotes',f.mgr,'POST',{...base,quoteNo:'DEP_CONTRACT',customerTaxCode:'0312345688',customerCode:'C-DEP',paymentTerms:{depositRate:30,balanceTerm:'5'}}),201);
  const k=ok(await f.call('/contracts',f.mgr,'POST',{quoteId:cq.id,legalEntity:'BN',depositRate:20,paymentDays:5}),201);
  const kp=(await f.db.select().from(paymentSchedules).where(eq(paymentSchedules.orderId,k.orderId)));
  assert.deepEqual(kp.map((s:any)=>[s.kind,s.amount,!!s.contractId]).sort(),[['balance',800,true],['deposit',200,true]]);
  const [row]=await f.db.select().from(salesOrders).where(eq(salesOrders.id,k.orderId));assert.ok(row);
});
