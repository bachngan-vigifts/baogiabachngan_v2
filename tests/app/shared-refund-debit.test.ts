import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setupCrmReturns} from '../helpers/crm-return-fixture.ts';
import {sepayTransactions as bank} from '../../src/modules/integrations/schema.ts';
import {posRegisters,webStoreOrders} from '../../src/modules/sales/pos-schema.ts';
import {posRefunds} from '../../src/modules/sales/return-schema.ts';

test('web and CRM compete for one debit, void releases only its owner, failed correction rolls back',async()=>{
  const f=await setupCrmReturns(), amount=585241, at='2026-11-08T03:00:00Z', account='579268';
  f.env.nowSec=()=>Date.parse(at)/1000;
  await f.client.exec('UPDATE refund_evidence_rollout SET active=true WHERE version=1');
  await f.db.update(posRegisters).set({bankAccount:account,bankAccountName:'Bách Ngân'}).where(eq(posRegisters.id,f.registerId));
  await f.seed('claim');
  const {data:r}=await f.create('claim',[{orderLineId:'claim-b',qty:2,disposition:'restock'}]);
  await f.receive('claim',r.id);
  await f.open(f.mgr);
  await f.db.insert(webStoreOrders).values({id:'web',source:'minhlong',externalId:'web',orderNo:'DH-claim',registerId:f.registerId,
    status:'cancelled',total:amount,currency:'VND',orderedAt:at,updatedAt:at});
  const base={amount,accountNumber:account,transactionAt:at,receivedAt:at,payload:JSON.stringify({gateway:'VCB',accountNumber:account}),content:'Hoàn cho khách DH-claim'};
  await f.db.insert(bank).values([{...base,id:'in',providerId:'in',transferType:'in',status:'matched',webOrderId:'web'},
    {...base,id:'out',providerId:'provider-out',transferType:'out',status:'review'}]);
  const path='/sepay/transactions/in/web-refunds';
  const webBody={linkId:crypto.randomUUID(),webOrderId:'web',confirmed:true,reason:'Đối chiếu chứng từ mẫu',providerId:'provider-out',amount};
  const crmBody={key:crypto.randomUUID(),drawerId:'store',confirmed:true,method:'transfer',amount,reference:'Nội dung nhập tay',
    evidenceKind:'sepay',sepayDebitId:'out'};
  const web=()=>f.call(path,f.mgr,'POST',webBody);
  const crm=(extra={})=>f.call('/orders/claim/returns/'+r.id+'/refund',f.mgr,'POST',{...crmBody,...extra});
  assert.equal((await crm({evidenceKind:null})).status,409);
  const [w,p]=await Promise.all([web(),crm()]);
  assert.ok(w.status===200 && p.status===409 || w.status===409 && p.status===201,JSON.stringify([w,p]));
  if (p.status===201) {
    f.ok(await f.call('/refunds/'+p.data.id+'/correct',f.mgr,'POST',{key:crypto.randomUUID(),action:'void',reason:'Gỡ để đối soát lại chứng từ thử'}),201);
    f.ok(await web());
    crmBody.key=crypto.randomUUID();
  }
  assert.equal((await crm()).status,409);
  const external=f.ok(await crm({key:crypto.randomUUID(),method:'cash',evidenceKind:null,sepayDebitId:null,overrideReason:'Thử hoàn bằng tiền mặt',overrideEvidence:'Xác nhận chứng từ mẫu'}),201);
  const choices='/refunds/'+external.id+'/correct/refund-evidence';
  assert.equal((await f.call(choices,f.emp)).status,403);
  assert.deepEqual(f.ok(await f.call(choices,f.mgr)).candidates,[]);
  const correction={key:crypto.randomUUID(),action:'change_method',method:'transfer',evidenceKind:'sepay',sepayDebitId:'out',
    reference:'Chứng từ mẫu',reason:'Đính chính phương thức trả khách',evidence:'Sao kê mẫu'};
  const correct=()=>f.call('/refunds/'+external.id+'/correct',f.mgr,'POST',correction);
  assert.equal((await correct()).status,409);
  assert.equal((await f.db.select().from(posRefunds).where(eq(posRefunds.id,external.id)))[0]?.voidedAt,null);
  f.ok(await f.call(path+'/'+webBody.linkId+'/void',f.mgr,'POST',{reason:'Gỡ liên kết mẫu'}));
  f.ok(await correct(),201);
  assert.equal((await f.call(path,f.mgr,'POST',{...webBody,linkId:crypto.randomUUID()})).status,409);
});

test('legacy text remains untouched; a Manager reviews the original evidence for one debit only',async()=>{
  const f=await setupCrmReturns();
  await f.seed('legacy');
  const {data:r}=await f.create('legacy',[{orderLineId:'legacy-b',qty:2,disposition:'restock'}]);
  const at='2026-11-08T03:00:00Z', amount=585241;
  // A legacy application recorded this transfer before the evidence rollout.
  await f.db.insert(posRefunds).values({id:'old',refundNo:'OLD',returnId:r.id,drawerId:'store',method:'transfer',
    amount,reference:'fixture text',confirmedBy:'mgr',confirmedAt:at,requestKey:'old-key',createdAt:at});
  await f.client.exec('UPDATE refund_evidence_rollout SET active=true WHERE version=1');
  const before=await f.db.select().from(posRefunds);
  await f.db.insert(webStoreOrders).values({id:'legacy-web',source:'minhlong',externalId:'w',orderNo:'W',registerId:f.registerId,status:'cancelled',total:amount,orderedAt:at,updatedAt:at});
  const base={amount,accountNumber:'123456',transactionAt:at,receivedAt:at,payload:JSON.stringify({gateway:'VCB',accountNumber:'123456'}),content:'Hoàn khách đơn W'};
  await f.db.insert(bank).values([{...base,id:'ri',providerId:'ri',transferType:'in',status:'matched',webOrderId:'legacy-web'},
    ...['d1','d2'].map(id=>({...base,id,providerId:id,transferType:'out',status:'review' as const}))]);
  const debitFixture={...base,transferType:'out',status:'review' as const};
  await f.db.insert(bank).values([
    {...debitFixture,id:'other-bank',providerId:'other-bank',accountNumber:'579268'},
    {...debitFixture,id:'supplier',providerId:'supplier',content:'Thanh toán NCC W'},
    {...debitFixture,id:'conflict',providerId:'conflict',content:'Hoàn khách đơn W chi NCC'},
    {...debitFixture,id:'generic',providerId:'generic',content:'Hoàn tiền'},
    {...debitFixture,id:'wrong-order',providerId:'wrong-order',content:'Hoàn tiền đơn W-2'},
    {...debitFixture,id:'private',providerId:'private',content:'Chi lương mẫu'},
    {...debitFixture,id:'bad-date',providerId:'bad-date',transactionAt:'?'},
  ]);
  const preview=(id:string)=>f.call('/sepay/transactions/ri/web-refunds?provider='+id,f.mgr);
  const review=(id:string,token:string,decision:string)=>f.call('/sepay/transactions/'+id+'/refund-evidence-review',token,'POST',
    {receiptId:'ri',providerId:id,confirmed:true,decision,evidence:'Biên bản fixture: đã kiểm tra chứng từ gốc'});
  for(const id of ['other-bank','private','bad-date','supplier','conflict','generic','wrong-order']) {
    const response=await f.call('/sepay/transactions/ri/web-refunds?review=1&provider='+id,f.mgr);
    assert.equal(response.status,409);
    assert.equal(response.data.debitId,undefined);
    assert.equal((await review(id,f.mgr,'available')).status,409);
  }
  const eligibility=await f.call('/sepay/transactions/ri/web-refunds?review=1&provider=d1',f.mgr);
  assert.equal(eligibility.status,200);
  assert.deepEqual(Object.keys(eligibility.data).sort(),['debitId','reason','reviewRequired']);
  assert.equal(eligibility.data.reviewRequired,true);
  const mismatched=await f.call('/sepay/transactions/d1/refund-evidence-review',f.mgr,'POST',{
    receiptId:'ri',providerId:'d2',confirmed:true,decision:'available',evidence:'Chứng từ khác'});
  assert.equal(mismatched.status,409);
  assert.equal((await preview('d1')).status,409);
  assert.equal((await review('d1',f.emp,'available')).status,403);
  assert.equal((await review('d1',f.mgr,'available')).status,200);
  assert.equal((await preview('d1')).status,200);
  assert.equal((await preview('d2')).status,409);
  assert.equal((await review('d2',f.mgr,'already_used')).status,200);
  assert.equal((await review('d2',f.mgr,'available')).status,409);
  assert.equal((await preview('d2')).status,409);
  assert.deepEqual(await f.db.select().from(posRefunds),before);
});
