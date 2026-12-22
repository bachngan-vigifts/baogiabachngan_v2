import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setupSepay} from '../helpers/sepay-fixture.ts';
import {customerPayments as payments,salesContracts} from '../../src/modules/sales/schema.ts';
import {sepayTransactions as bank} from '../../src/modules/integrations/schema.ts';
import {posRegisters as registers} from '../../src/modules/sales/pos-schema.ts';
import {sepayAllocationBatches as batches,sepayPaymentAllocations as allocations,sepayReconciliationStates as states} from '../../src/modules/sales/sepay-allocation-schema.ts';

test('Only a verified void allows one audited unlink, then manual reallocation despite webhook replay',async()=>{
 const f=await setupSepay(),a=await f.order('OLD102'),b=await f.order('NEW103');
 const e=await f.incoming('Chuyen tien theo thoa thuan');
 assert.equal((await f.confirm(e.id,f.choice(a.id))).status,200);
 const path='/sepay/transactions/'+e.id;
 const detail=async(cookie=f.mgr)=>(await f.call(path,cookie)).data;
 const before=await detail();
 const paymentId=before.transaction.paymentId;
 const body={paymentId,orderId:a.id,providerId:e.providerId,amount:e.amount,reason:'Chọn nhầm đơn',confirmed:true};
 const unlink=(extra={},cookie=f.mgr)=>f.call(path+'/unlink-voided',cookie,'POST',{...body,...extra});
 assert.equal(before.capabilities.canUnlinkVoided,false);
 assert.equal((await unlink()).status,409);
 const v=await f.call('/payments/'+paymentId+'/void',f.mgr,'POST',{reason:'Nhầm đơn hàng'});
 assert.equal(v.status,200,JSON.stringify(v.data));
 assert.equal((await detail(f.accountant)).capabilities.canUnlinkVoided,false);
 assert.equal((await unlink({},f.accountant)).status,403);
 assert.equal((await unlink({reason:' '})).status,400);
 assert.equal((await unlink({orderId:b.id})).status,409);
 const original=(await f.db.select().from(payments))[0]!;
 await f.db.update(payments).set({amount:1}).where(eq(payments.id,paymentId));
 assert.equal((await detail()).capabilities.canUnlinkVoided,false);
 assert.equal((await unlink()).status,409);
 await f.db.update(payments).set({amount:e.amount}).where(eq(payments.id,paymentId));
 assert.equal((await detail()).capabilities.canUnlinkVoided,true);
 const replies=await Promise.all([unlink(),unlink()]);
 assert.deepEqual(replies.map(r=>r.status).sort(),[200,409],JSON.stringify(replies.map(r=>r.data)));
 const replay=await f.incoming(e.content,e.amount,{id:e.providerId});
 assert.equal(replay.orderId,null);
 assert.equal(replay.paymentId,null);
 assert.equal(replay.payload,e.payload);
 assert.deepEqual(await f.db.select().from(payments),[original]);
 const after=await detail();
 assert.equal(after.transaction.status,'review');
 assert.equal(after.history.filter((h:any)=>h.action==='sepay.unlink-voided'&&h.reason===body.reason).length,1);
 assert.equal((await f.confirm(e.id,f.choice(a.id))).status,409);
 const get=await f.call(path+'/allocations',f.mgr);
 assert.equal(get.data.remaining,e.amount);
 const payload={expectedRevision:get.data.revision,clientKey:crypto.randomUUID(),lines:[{targetId:b.id,amount:e.amount}]};
 for(let i=0;i<2;i++){
  const r=await f.call(path+'/allocations',f.mgr,'POST',payload);
  assert.equal(r.status,200,JSON.stringify(r.data));
 }
 assert.equal((await unlink()).status,409);
 const rows=await f.db.select().from(payments);
 assert.equal(rows.length,2);
 assert.deepEqual(rows.find(p=>p.id===paymentId),original);
 assert.deepEqual(rows.filter(p=>!p.voidedAt).map(p=>[p.orderId,p.amount]),[[b.id,e.amount]]);
});

test('Automatic match: audit failure rolls back both markers and webhook cannot revive a released link',async()=>{
 const f=await setupSepay(),o=await f.order('AUTO108'),e=await f.incoming(o.orderNo);
 assert.ok(e.paymentId);
 const path='/sepay/transactions/'+e.id;
 const body={paymentId:e.paymentId,orderId:o.id,amount:e.amount,providerId:e.providerId,reason:'Gắn nhầm đơn',confirmed:true};
 assert.equal((await f.call('/payments/'+e.paymentId+'/void',f.mgr,'POST',{reason:body.reason})).status,200);
 await f.client.exec(`create function fail_unlink() returns trigger language plpgsql as $$
 begin if NEW.action='sepay.unlink-voided' then raise exception 'fixture failure'; end if; return NEW; end $$;
 create trigger fail_unlink before insert on audit_logs for each row execute function fail_unlink()`);
 const unlink=()=>f.call(path+'/unlink-voided',f.mgr,'POST',body);
 assert.equal((await unlink()).status,500);
 const old=(await f.call(path,f.mgr)).data.transaction;
 assert.equal(old.paymentId,e.paymentId);
 assert.equal(old.detailed,false);
 await f.client.exec('drop trigger fail_unlink on audit_logs');
 assert.equal((await unlink()).status,200);
 const replay=await f.incoming(o.orderNo,e.amount,{id:e.providerId});
 assert.equal(replay.paymentId,null);
 assert.equal(replay.orderId,null);
 assert.equal((await f.db.select().from(payments)).length,1);
});


for(const problem of ['revoked','ambiguous company','wrong bank','missing proof','other allocation','invalid void time']){
 test('Hide and reject unlink after stale preview: '+problem,async()=>{
  const f=await setupSepay(),o=await f.order('CHECK108'),e=await f.incoming(o.orderNo);
  const paymentId=e.paymentId!,path='/sepay/transactions/'+e.id;
  const body={paymentId,orderId:o.id,amount:e.amount,providerId:e.providerId,reason:'Nhầm đơn hàng',confirmed:true};
  assert.equal((await f.call('/payments/'+paymentId+'/void',f.mgr,'POST',{reason:body.reason})).status,200);
  const detail=async()=>(await f.call(path,f.mgr)).data;
  assert.equal((await detail()).capabilities.canUnlinkVoided,true);
  if(problem==='revoked'){
   f.env.sepayReceiptAccounts=[];
   await f.db.update(registers).set({active:false}).where(eq(registers.id,f.registerId));
  }else if(problem==='ambiguous company'){
   const [r]=await f.db.select().from(registers).where(eq(registers.id,f.registerId));
   await f.db.insert(registers).values({...r!,id:crypto.randomUUID(),name:'Another',bankAccount:'123 456',bankAccountName:'VIGIFTS'});
  }else if(problem==='other allocation'){
   const other=await f.incoming('Other pending transfer'),batchId=crypto.randomUUID();
   await f.db.insert(states).values({transactionId:other.id,revision:1});
   await f.db.insert(batches).values({id:batchId,transactionId:other.id,createdBy:'mgr',clientKey:crypto.randomUUID(),requestHash:'a'.repeat(64),expectedRevision:0,result:'{}',createdAt:f.stamp});
   await f.db.insert(allocations).values({id:crypto.randomUUID(),batchId,orderId:o.id,targetKey:'order:'+o.id,paymentId,amount:e.amount,targetTotal:o.total,createdAt:f.stamp});
  }else if(problem==='invalid void time'){
   await f.db.update(payments).set({voidedAt:'not-a-date'}).where(eq(payments.id,paymentId));
  }else{
   const payload=problem==='missing proof'?'{}':JSON.stringify({...JSON.parse(e.payload),gateway:'ACB'});
   await f.db.update(bank).set({payload}).where(eq(bank.id,e.id));
  }
  const before=await detail(),saved=await f.db.select().from(payments);
  const response=await f.call(path+'/unlink-voided',f.mgr,'POST',body);
  assert.deepEqual([before.capabilities.canUnlinkVoided,response.status],[false,409]);
  assert.deepEqual(await detail(),before);
  assert.deepEqual(await f.db.select().from(payments),saved);
 });
}

test('Verified API copy can be released, contradictory pull evidence or impossible cancellation cannot',async()=>{
 const f=await setupSepay(),o=await f.order('PULL108'),e=await f.incoming(o.orderNo);
 const paymentId=e.paymentId!,path='/sepay/transactions/'+e.id;
 const body={paymentId,orderId:o.id,amount:e.amount,providerId:e.providerId,reason:'Nhầm đơn hàng',confirmed:true};
 assert.equal((await f.call('/payments/'+paymentId+'/void',f.mgr,'POST',{reason:body.reason})).status,200);
 const [receipt]=await f.db.select().from(payments).where(eq(payments.id,paymentId));
 const row={id:e.providerId,account_number:e.accountNumber,bank_brand_name:'Vietcombank',amount_in:e.amount+'.00',
   amount_out:'0.00',transaction_date:e.transactionAt,transaction_content:e.content};
 const update=async(extra={})=>{
   const payload=JSON.stringify({id:e.providerId,transferType:'in',transferAmount:e.amount,accountNumber:e.accountNumber,
     content:e.content,transactionDate:e.transactionAt,source:'sepay_api',sepayApi:{...row,...extra}});
   await f.db.update(bank).set({payload}).where(eq(bank.id,e.id));
 };
 const check=async(status:number)=>{
  assert.equal((await f.call(path,f.mgr)).data.capabilities.canUnlinkVoided,status===200);
  assert.equal((await f.call(path+'/unlink-voided',f.mgr,'POST',body)).status,status);
 };
 for(const extra of [{bank_brand_name:''},{amount_in:1},{id:'wrong'},{account_number:'000000'},{transaction_date:'invalid'}]){
  await update(extra);await check(409);
 }
 await update();
 for(const voidedAt of ['2001-01-01T00:00:00Z','2099-01-01T00:00:00Z','2026-02-31T00:00:00Z']){
  await f.db.update(payments).set({voidedAt}).where(eq(payments.id,paymentId));
  await check(409);
 }
 await f.db.update(payments).set({voidedAt:receipt!.voidedAt}).where(eq(payments.id,paymentId));
 await check(200);
});

test('Official CRM accounts without a register still require current approval and matching bank',async()=>{
 const f=await setupSepay();
 for(const entity of ['BN','VG'] as const){
  const o=await f.order('COMPANY'+entity,{status:'draft'});
  const accountNumber=entity==='VG'?'159063909':'579268';
  f.env.sepayReceiptAccounts=entity==='VG'?[]:[accountNumber];
  await f.db.insert(salesContracts).values({id:crypto.randomUUID(),orderId:o.id,contractNo:'11/06112026/HĐKT/'+entity+'-TEST',legalEntity:entity,status:'draft',createdBy:'mgr',createdAt:f.stamp,updatedAt:f.stamp});
  const e=await f.incoming('Test transfer '+entity,30000,{accountNumber,gateway:'ACB'});
  assert.equal((await f.confirm(e.id,f.choice(o.id))).status,200);
  const path='/sepay/transactions/'+e.id;
  const detail=async()=>(await f.call(path,f.mgr)).data;
  const paymentId=(await detail()).transaction.paymentId;
  const body={paymentId,orderId:o.id,amount:e.amount,providerId:e.providerId,reason:'Nhầm đơn hàng',confirmed:true};
  assert.equal((await f.call('/payments/'+paymentId+'/void',f.mgr,'POST',{reason:body.reason})).status,200);
  assert.equal((await detail()).capabilities.canUnlinkVoided,true);
  if(entity==='BN'){
   f.env.sepayReceiptAccounts=[];
   assert.equal((await detail()).capabilities.canUnlinkVoided,false);
   assert.equal((await f.call(path+'/unlink-voided',f.mgr,'POST',body)).status,409);
   f.env.sepayReceiptAccounts=[accountNumber];
  }
  assert.equal((await f.call(path+'/unlink-voided',f.mgr,'POST',body)).status,200);
 }
});
