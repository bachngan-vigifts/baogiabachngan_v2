import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setupSepay} from '../helpers/sepay-fixture.ts';
import {customerPayments,salesContracts} from '../../src/modules/sales/schema.ts';
import {sepayTransactions as bank} from '../../src/modules/integrations/schema.ts';
import {posRegisters,webStoreOrders} from '../../src/modules/sales/pos-schema.ts';

for(const unlink of [false,true]){
 test('No cross-company allocation '+(unlink?'after unlink':'for pending funds'),async()=>{
  const f=await setupSepay();
  const a=await f.order('MATCH101',{id:'a-compatible'}),b=await f.order('OTHER102',{id:'b-foreign'});
  const c=await f.order('OTHER103',{quoteType:'VIGIFTS'});
  await f.db.insert(salesContracts).values({id:'wrong',orderId:b.id,contractNo:'11/06112026/HĐKT/VG-OTHER',legalEntity:'VG',status:'draft',createdBy:'mgr',createdAt:f.stamp,updatedAt:f.stamp});
  const e=await f.incoming(unlink?a.orderNo:'Chuyen khoan chua gan');
  const path='/sepay/transactions/'+e.id;
  if(unlink){
   const body={paymentId:e.paymentId,orderId:a.id,amount:e.amount,providerId:e.providerId,reason:'Nhầm đơn hàng',confirmed:true};
   assert.equal((await f.call('/payments/'+e.paymentId+'/void',f.mgr,'POST',{reason:body.reason})).status,200);
   assert.equal((await f.call(path+'/unlink-voided',f.mgr,'POST',body)).status,200);
  }
  const before=await f.db.select().from(customerPayments);
  const pick=await f.call(path+'/allocation-candidates',f.mgr);
  const submit=(targetId:string)=>f.call(path+'/allocations',f.mgr,'POST',{expectedRevision:unlink?1:0,clientKey:crypto.randomUUID(),
   lines:[{targetId:a.id,amount:40000},{targetId,amount:60000}]});
  const result=await submit('contract:wrong');
  assert.deepEqual([pick.data.candidates.map((x:any)=>x.targetId),result.status],[[a.id],409]);
  assert.equal((await submit(c.id)).status,409);
  assert.deepEqual(await f.db.select().from(customerPayments),before);
  const d=await f.order('MATCH104');
  assert.equal((await submit(d.id)).status,200);
  const receipts=await f.db.select().from(customerPayments);
  assert.deepEqual(receipts.filter(x=>!!x.voidedAt),before);
  assert.equal(receipts.filter(x=>!x.voidedAt).reduce((sum,x)=>sum+x.amount,0),e.amount);
 });
}

test('Bank and account together distinguish registers; changed ownership cannot redirect released funds',async()=>{
 const f=await setupSepay(),o=await f.order('ORDER110');
 const [r]=await f.db.select().from(posRegisters).where(eq(posRegisters.id,f.registerId));
 await f.db.insert(posRegisters).values({...r!,id:'other',name:'Other shop',bankCode:'ACB',bankAccount:'123 456',bankAccountName:'VIGIFTS'});
 const e=await f.incoming(o.orderNo,100000,{gateway:'Vietcombank'}),path='/sepay/transactions/'+e.id;
 const body={paymentId:e.paymentId,orderId:o.id,amount:e.amount,providerId:e.providerId,reason:'Nhầm đơn hàng',confirmed:true};
 assert.equal((await f.call('/payments/'+e.paymentId+'/void',f.mgr,'POST',{reason:body.reason})).status,200);
 assert.equal((await f.call(path,f.mgr)).data.capabilities.canUnlinkVoided,true);
 assert.equal((await f.call(path+'/unlink-voided',f.mgr,'POST',body)).status,200);
 const pick=async()=> (await f.call(path+'/allocation-candidates',f.mgr)).data.candidates.map((x:any)=>x.targetId);
 const submit=(targetId:string)=>f.call(path+'/allocations',f.mgr,'POST',{expectedRevision:1,clientKey:crypto.randomUUID(),lines:[{targetId,amount:e.amount}]});
 const vg=await f.order('VG111',{quoteType:'VIGIFTS'});
 await f.db.insert(webStoreOrders).values({id:'wrong-web',source:'lock',externalId:'wrong-web',orderNo:'OTHER',registerId:'other',status:'on-hold',total:100000,orderedAt:f.stamp,updatedAt:f.stamp});
 assert.deepEqual(await pick(),[o.id]);
 assert.equal((await submit('web:wrong-web')).status,409);
 await f.db.update(posRegisters).set({active:false}).where(eq(posRegisters.id,f.registerId));
 assert.deepEqual(await pick(),[]);
 assert.equal((await submit(o.id)).status,409);
 await f.db.update(posRegisters).set({active:true,bankAccountName:'VIGIFTS'}).where(eq(posRegisters.id,f.registerId));
 assert.deepEqual(await pick(),[]);
 assert.equal((await submit(vg.id)).status,409);
 await f.db.update(posRegisters).set({bankAccountName:'BACH NGAN'}).where(eq(posRegisters.id,f.registerId));
 assert.equal((await submit(o.id)).status,200);
});

test('VG contract-only approval is evaluated per target before pagination and rechecked on save',async()=>{
 const f=await setupSepay();
 f.env.sepayReceiptAccounts=[];
 for(let n=0;n<51;n++)await f.order('FOREIGN'+n,{id:'aaa-'+n});
 const o=await f.order('VG_CONTRACT',{id:'zzz-valid'});
 await f.db.insert(salesContracts).values({id:'vg-contract',orderId:o.id,contractNo:'11/06112026/HĐKT/VG-TEST',legalEntity:'VG',status:'draft',createdBy:'mgr',createdAt:f.stamp,updatedAt:f.stamp});
 const e=await f.incoming('Test payment',100000,{accountNumber:'159063909',gateway:'ACB'}),path='/sepay/transactions/'+e.id;
 const pick=async()=> (await f.call(path+'/allocation-candidates',f.mgr)).data.candidates.map((x:any)=>x.targetId);
 const submit=()=>f.call(path+'/allocations',f.mgr,'POST',{expectedRevision:0,clientKey:crypto.randomUUID(),lines:[{targetId:o.id,amount:e.amount}]});
 assert.deepEqual(await pick(),[o.id]);
 await f.db.update(salesContracts).set({legalEntity:'BN'}).where(eq(salesContracts.id,'vg-contract'));
 assert.deepEqual(await pick(),[]);
 assert.equal((await submit()).status,409);
 assert.equal((await f.db.select().from(customerPayments)).length,0);
 await f.db.update(salesContracts).set({legalEntity:'VG'}).where(eq(salesContracts.id,'vg-contract'));
 assert.equal((await submit()).status,200);
});

for(const channel of ['pos','web'] as const){
 test('Allocation picker and commit agree for '+channel+' with a VCB account also registered at ACB',async()=>{
  const f=await setupSepay(),shift=await f.open();
  const [reg]=await f.db.select().from(posRegisters).where(eq(posRegisters.id,f.registerId));
  const accountNumber='579268';
  await f.db.update(posRegisters).set({bankAccount:'579 268',bankCode:'970436',bankAccountName:'VIGIFTS'}).where(eq(posRegisters.id,f.registerId));
  const other={...reg!,id:'other-bank',name:'Other shop',bankCode:'ACB',bankAccount:accountNumber,bankAccountName:'BACH NGAN'};
  await f.db.insert(posRegisters).values(other);
  const e=await f.incoming('Bank evidence test',100000,{accountNumber,gateway:'Vietcombank'});
  const path='/sepay/transactions/'+e.id, targetId=channel==='pos'?'order-test':'web:test';
  if(channel==='pos'){
   const o=await f.order('ORDER_TEST',{id:targetId,channel:'pos',shiftId:shift.id});
   await f.db.insert(customerPayments).values({id:'paid',orderId:o.id,customerId:f.customerId,amount:e.amount,
    method:'transfer',paymentSource:'pos_transfer',paidAt:'2026-11-08',createdBy:'emp',createdAt:f.stamp});
  }else{
   await f.db.insert(webStoreOrders).values({id:'test',source:'lock',externalId:'test',orderNo:'WEB_TEST',
    registerId:f.registerId,status:'on-hold',currency:'VND',total:e.amount,orderedAt:f.stamp,updatedAt:f.stamp});
  }
  const before=await f.db.select().from(customerPayments);
  const pick=async()=>{
   const result=await f.call(path+'/allocation-candidates?source='+channel,f.mgr);
   assert.equal(result.status,200);
   return result.data.candidates.map((c:any)=>c.targetId);
  };
  const body={clientKey:crypto.randomUUID(),expectedRevision:0,lines:[{targetId,amount:e.amount,paymentReviewed:true,
   ...(channel==='pos'?{existingPaymentId:'paid'}:{})}]};
  const submit=()=>f.call(path+'/allocations',f.mgr,'POST',body);
  assert.deepEqual(await pick(),[targetId]);
  // Simulate a pending record whose original bank evidence is missing or
  // disagrees with another field. Neither picker nor write can trust it.
  for(const evidence of [{gateway:''},{gateway:'Unknown'},{bank_code:'ACB'},{bankCode:''},{account_number:'000000'}]){
   const payload=JSON.stringify({...JSON.parse(e.payload),...evidence});
   await f.db.update(bank).set({payload}).where(eq(bank.id,e.id));
   assert.deepEqual(await pick(),[]);
   assert.equal((await submit()).status,409);
  }
  await f.db.update(bank).set({payload:e.payload}).where(eq(bank.id,e.id));
  for(const patch of [{bankCode:'VCB'},{bankCode:''},{bankCode:'unknown'}]){
   await f.db.update(posRegisters).set(patch).where(eq(posRegisters.id,other.id));
   assert.deepEqual(await pick(),[]);
   assert.equal((await submit()).status,409);
  }
  await f.db.update(posRegisters).set({bankCode:'ACB'}).where(eq(posRegisters.id,other.id));
  for(const patch of [{active:false},{bankCode:'ACB'},{bankAccountName:'Unknown'}]){
   await f.db.update(posRegisters).set(patch).where(eq(posRegisters.id,f.registerId));
   assert.deepEqual(await pick(),[]);
   assert.equal((await submit()).status,409);
   await f.db.update(posRegisters).set({active:true,bankCode:'VCB',bankAccountName:'VIGIFTS'}).where(eq(posRegisters.id,f.registerId));
  }
  assert.deepEqual(await pick(),[targetId]);
  const ok=await submit();
  assert.equal(ok.status,200,JSON.stringify(ok.data));
  assert.equal((await submit()).data.replayed,true);
  assert.deepEqual(await f.db.select().from(customerPayments),before);
  const summary=(await f.call(path+'/allocations',f.mgr)).data;
  assert.equal(summary.remaining,0);
  assert.equal(summary.allocations.length,1);
 });
}
