import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {eq} from 'drizzle-orm';
import {paymentSchedules,customerPayments,salesContracts} from '../../src/modules/sales/schema.ts';
import {setup} from '../helpers/pos-fixture.ts';
import {quoteRevisions} from '../../src/modules/quotes/schema.ts';
import {profit,totals} from '../../src/modules/quotes/domain/quote-math.ts';
import {orderLinesFromQuote,orderTotals} from '../../src/modules/sales/domain/sales.ts';

const tools=()=>import(new URL('../../trial-ui/quote-vat.js',import.meta.url).href);
test('VAT 8% đã tắt: nhắc dòng cũ, bản sao dùng 10%, không hạ dòng 10% cố định, làm tròn ở tổng',async()=>{
 const {setRowVat,followsVat,vatHint,newQuoteVat,displayTotals}=await tools();
 assert.match(vatHint([{taxRate:8},{},{taxRate:10}],8),/Còn 2 dòng VAT 8%/);
 assert.equal(vatHint([{taxRate:10},{}],10),'');
 const old={vat:8,vatChoice:8,rows:[{taxRate:8},{taxRate:0},{taxRate:5},{taxRate:10,vatFrom8:true},{}]};
 assert.deepEqual(newQuoteVat(old),{vat:10,rows:[{taxRate:10},{taxRate:0},{taxRate:5},{taxRate:10},{}]});
 assert.equal(old.rows[0]!.taxRate,8,'không sửa báo giá gốc');
 assert.equal(newQuoteVat({vat:0,rows:[]}).vat,0);
 const html=readFileSync(new URL('../../trial-ui/index.html',import.meta.url),'utf8');
 assert.deepEqual([...html.matchAll(/data-quote-vat="(\d+)"/g)].map(m=>m[1]),['10']);
 for(const vat of [0,5]) assert.equal(followsVat({},vat),false);
 const rows=[8,0,5,10,undefined].map(taxRate=>({name:'Ly',qty:1,price:100000,taxRate}));
 for(const r of rows)setRowVat(r,10);
 assert.deepEqual(rows.map(r=>r.taxRate),[10,0,5,10,undefined]);
 for(const r of rows)setRowVat(r,8);
 assert.deepEqual(rows.map(r=>r.taxRate),[8,0,5,10,undefined]);
 const doc={type:'B2B' as const,vat:10,rows:[{name:'Ly',qty:1,price:100004.4}]};
 const money=displayTotals({...doc,vatChoice:10},totals),order=orderTotals(orderLinesFromQuote(doc));
 assert.equal(money.tax,order.tax);assert.equal(Math.round(money.total),order.total);
 assert.notEqual(totals(doc).tax,money.tax);
 const grouped=(await tools()).vatGroups({...doc,vat:8,vatChoice:8,rows},totals);
 assert.deepEqual(grouped.map((p:any)=>[p.rate,p.tax]),[[8,16000],[10,10000],[5,5000],[0,0]]);
});

test('Manager lưu phiên bản 2 → 3, giữ lịch sử, chuyển đúng từng dòng sang đơn và HĐKT, khóa VAT sau liên kết',async()=>{
 const f=await setup();
 for(const route of ['orders','contracts']){
  const q=await f.call('/quotes',f.mgr,'POST',{quoteNo:'VAT-'+route,type:'B2B',vat:8,customer:'Khách thử',customerTaxCode:'0312345679',rows:[8,0,5,10].map((taxRate,i)=>({name:'Ly '+i,unit:'cái',price:100000,qty:1,taxRate}))});
  assert.equal(q.status,201,JSON.stringify(q.data.error));
  const path='/quotes/'+q.data.id;
  const second=await f.call(path,f.mgr,'PUT',{revision:1,data:q.data.data});
  assert.equal(second.data.approvalStatus,'approved');
  const input=structuredClone(second.data.data);
  input.vat=input.vatChoice=10;
  (await tools()).setRowVat(input.rows[0],10);
  const save=()=>f.call(path,f.mgr,'PUT',{revision:2,data:input});
  const saved=await save();
  assert.equal(saved.data.revision,3,JSON.stringify(saved.data.error));
  assert.equal((await save()).status,409);
  const history=await f.db.select().from(quoteRevisions).where(eq(quoteRevisions.quoteId,q.data.id));
  assert.equal(JSON.parse(history.find(v=>v.revision===2)!.data).rows[0].taxRate,8);
  const doc=(await f.call(path,f.mgr)).data.data;
  assert.equal(doc.rows[0].vatFrom8,true);
  assert.deepEqual(doc.rows.map((r:any)=>r.taxRate),[10,0,5,10]);
  const created=await f.call('/'+route,f.mgr,'POST',{quoteId:q.data.id,warehouseId:'pos-wh',legalEntity:'BN',depositRate:30,paymentDays:15,pushSapo:false});
  assert.equal(created.status,201,JSON.stringify(created.data));
  const read=async()=>(await f.call('/orders/'+(created.data.orderId||created.data.id),f.mgr)).data;
  const order=await read();
  assert.deepEqual(order.lines.map((r:any)=>r.taxRate),[10,0,5,10]);
  assert.equal(order.order.total,425000);
  const lineOnly=structuredClone(doc);
  lineOnly.rows[0].taxRate=8;
  lineOnly.rows.reverse();
  assert.equal((await f.call(path,f.mgr,'PUT',{revision:3,data:lineOnly})).data.code,'QUOTE_VAT_LINKED');
  const conflict=await f.call(path,f.mgr,'PUT',{revision:3,data:second.data.data});
  assert.equal(conflict.data.code,'QUOTE_VAT_LINKED');
  assert.equal((await read()).order.total,425000);
 }
});

test('nhân viên sửa VAT sau khi được cấp quyền phải gửi duyệt lại',async()=>{
 const f=await setup();
 const made=await f.call('/quotes',f.emp,'POST',{type:'HRC',quoteNo:'VAT-EMP',customer:'Khách thử',vat:8,rows:[{name:'Ly',qty:1,price:100000,taxRate:8}]});
 assert.equal(made.status,201);
 const path='/quotes/'+made.data.id;
 assert.equal((await f.call(path+'/approve',f.mgr,'POST',{revision:1})).status,200);
 const input=(await f.call(path,f.emp)).data.data;
 input.vat=input.vatChoice=10;
 (await tools()).setRowVat(input.rows[0],10);
 const save=()=>f.call(path,f.emp,'PUT',{revision:1,data:input});
 assert.equal((await save()).data.code,'QUOTE_APPROVED');
 const request=await f.call(path+'/edit-request',f.emp,'POST',{revision:1,reason:'Xác minh VAT dự kiến'});
 assert.equal(request.status,200);
 assert.equal((await f.call(path+'/edit-request/'+request.data.id+'/decision',f.mgr,'POST',{revision:1,decision:'approved'})).status,200);
 const result=await save();
 assert.equal(result.data.approvalStatus,'draft');
 assert.equal(result.data.data.rows[0].taxRate,10);
 assert.equal((await f.call('/orders',f.emp,'POST',{quoteId:made.data.id,pushSapo:false})).status>=400,true);
});

test('30 bộ B2B, CK 10%, in 85.000 mỗi bộ, cọc dự kiến 50% không phát sinh phiếu thu',async()=>{
 const f=await setup(), {setRowVat}=await tools();
 const row={name:'Bộ mẫu',unit:'bộ',qty:30,price:900000,discount:10,printFee:85000,taxRate:8};
 const original={type:'B2B' as const,vat:8,rows:[row]};
 assert.deepEqual(totals(original),{subtotal:26850000,tax:2148000,total:28998000,label:'Thuế VAT 8%'});
 assert.equal(totals(original).total/2,14499000);
 setRowVat(row,10);
 for(const route of ['orders','contracts']){
  const made=await f.call('/quotes',f.mgr,'POST',{...original,vat:10,vatChoice:10,quoteNo:'VAT-30-'+route,customer:'Khách thử',customerTaxCode:'0312345679',
   paymentTerms:{depositRate:50,balanceTerm:'5'},paymentNotesManual:true,notes:'- Thời gian giao hàng: Trước 20/01/2027.\n- Thanh toán: 50% là 14.499.000 đồng.'});
  assert.equal(made.status,201,JSON.stringify(made.data.error));
  const doc=(await f.call('/quotes/'+made.data.id,f.mgr)).data.data;
  assert.match(doc.notes,/14\.499\.000/);
  assert.equal(totals(doc).tax,2685000);
  assert.equal(profit(doc).revenue,26850000);
  const path='/quotes/'+made.data.id;
  const review=()=>f.call(path+'/approval-preflight',f.mgr);
  assert.deepEqual((await review()).data.vatPaymentReview,{total:29535000,deposit:14767500});
  const {withPaymentNotes}=await import(new URL('../../trial-ui/quote-payment.js',import.meta.url).href);
  doc.notes=withPaymentNotes(doc.notes,doc.paymentTerms,totals(doc).total,()=> 'test');
  doc.paymentNotesManual=false;
  const updated=await f.call(path,f.mgr,'PUT',{revision:1,data:doc});
  assert.equal(updated.status,200);
  assert.match(updated.data.data.notes,/14\.767\.500/);
  assert.doesNotMatch(updated.data.data.notes,/14\.499\.000/);
  assert.match(updated.data.data.notes,/20\/01\/2027/);
  assert.equal((await review()).data.vatPaymentReview,undefined);
  const created=await f.call('/'+route,f.mgr,'POST',{quoteId:made.data.id,legalEntity:'BN',warehouseId:'pos-wh',depositRate:50,paymentDays:5,pushSapo:false});
  assert.equal(created.status,201,JSON.stringify(created.data.error));
  const id=created.data.orderId||created.data.id;
  const view=(await f.call('/orders/'+id,f.mgr)).data;
  assert.equal(view.lines[0].unitPrice,895000);
  assert.equal(view.order.subtotal,26850000);
  assert.equal(view.order.tax,2685000);
  assert.equal(view.order.total,29535000);
  const plans=await f.db.select().from(paymentSchedules).where(eq(paymentSchedules.orderId,id));
  assert.deepEqual(plans.map(p=>p.amount),[14767500,14767500]);
  if(route==='contracts')assert.equal((await f.db.select().from(salesContracts).where(eq(salesContracts.orderId,id)))[0]?.depositAmount,14767500);
  assert.deepEqual(await f.db.select().from(customerPayments).where(eq(customerPayments.orderId,id)),[]);
 }
});
