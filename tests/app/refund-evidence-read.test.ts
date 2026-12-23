import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setupCrmReturns} from '../helpers/crm-return-fixture.ts';
import {sepayTransactions as bank} from '../../src/modules/integrations/schema.ts';
import {posRefunds} from '../../src/modules/sales/return-schema.ts';

test('CRM options bind return, warehouse, drawer, amount and current permissions before revealing a debit',async()=>{
  const f=await setupCrmReturns(), amount=585241;
  await f.seed('picker');
  const {data:r}=await f.create('picker',[{orderLineId:'picker-b',qty:2,disposition:'restock'}]);
  await f.receive('picker',r.id);
  const path='/orders/picker/returns/'+r.id, query='/refund-evidence?drawerId=store&amount='+amount;
  const get=(suffix=query,token=f.mgr)=>f.call(path+suffix,token);
  const clock=Date.parse('2026-11-09T00:00:00+07:00');
  f.env.nowSec=()=>clock/1000;
  const at=new Date(clock).toISOString();
  const row=(id:string)=>({id,providerId:id,amount,transferType:'out',accountNumber:'123456',transactionAt:at,receivedAt:at,
    status:'review' as const,content:'Hoàn khách DH-picker',payload:JSON.stringify({gateway:'VCB',accountNumber:'123456'})});
  await f.db.insert(bank).values([row('good'),{...row('old'),transactionAt:'2001-01-01T00:00:00Z'},
    {...row('other-entity'),accountNumber:'579268'},{...row('wrong'),amount:amount+1},{...row('blank'),content:' \t'},
    {...row('prefix'),content:'Hoàn đơn DH-picker-1'},{...row('other-order'),content:'Hoàn đơn DH-other'},
    {...row('return-ref'),content:'Hoàn khách '+r.returnNo},{...row('supplier'),content:'Thanh toán NCC DH123'},{...row('payroll'),content:'Chi lương tháng 11'},{...row('in'),transferType:'in'},{...row('used'),status:'matched'}]);
  assert.equal((await f.call('/refund-evidence/readiness',f.mgr)).data.mode,'legacy');
  assert.deepEqual((await get()).data,{version:1,mode:'legacy',allowExternal:false,candidates:[]});
  const old={method:'transfer',key:crypto.randomUUID(),confirmed:true,amount,reference:'Chứng từ mẫu',drawerId:'store'};
  assert.equal((await f.call(path+'/refund',f.mgr,'POST',{...old,evidenceKind:'external'})).status,503);
  await f.client.exec('UPDATE refund_evidence_rollout SET active=true WHERE version=1');
  const stale=await f.call(path+'/refund',f.mgr,'POST',old);
  assert.equal(stale.status,409);assert.equal(stale.data.code,'REFUND_UI_REFRESH_REQUIRED');
  assert.equal((await get(query,f.emp)).status,403);
  assert.equal((await get('/refund-evidence?drawerId=wrong&amount='+amount)).status,404);
  assert.equal((await f.call('/orders/wrong/returns/'+r.id+query,f.mgr)).status,404);
  assert.equal((await get('/refund-evidence?drawerId=store&amount='+ (amount+1))).status,409);
  const options=await get(query+'&accountNumber=579268');
  assert.equal(options.status,200,JSON.stringify(options.data));assert.equal(options.data.allowExternal,true);
  assert.deepEqual(options.data.candidates.map((x:{id:string})=>x.id),['good']);
  assert.deepEqual(Object.keys(options.data.candidates[0]).sort(),['id','label']);
  const oldest='2026-10-26T00:00:00+07:00';
  await f.db.insert(bank).values([{...row('boundary'),transactionAt:oldest},
    {...row('expired'),transactionAt:'2026-10-25T23:59:59.999+07:00'},
    {...row('invalid'),transactionAt:'2026-11-99T08:00:00+07:00'},
    {...row('no-offset'),transactionAt:'2026-11-08T16:59:00'},
    {...row('future'),transactionAt:'2026-11-09T00:00:00.001+07:00'}]);
  assert.deepEqual((await get()).data.candidates.map((x:{id:string})=>x.id).sort(),['boundary','good']);
  for(const id of ['expired','future','invalid','no-offset','supplier','prefix','other-order','return-ref']){
    assert.equal((await f.call(path+'/refund',f.mgr,'POST',{...old,evidenceKind:'sepay',sepayDebitId:id,orderNo:'DH-other'})).status,409);
  }
  // "good" is newest in UTC, although the older +07:00 strings sort above it as text.
  const tied=Array.from({length:50},(_,i)=>({
    ...row('tie-'+String(i).padStart(2,'0')),
    transactionAt:i%2 ? '2026-11-08T23:59:00.000001+07:00' : '2026-11-08T16:59:00.000001Z',
  }));
  // The privacy filter discards these rows, forcing a second SQL page inside the tie.
  const hidden=Array.from({length:11},(_,i)=>({...row('zzz-private-'+i),content:'\uFEFF'}));
  await f.db.insert(bank).values([...hidden,...tied]);
  const ids=(await get()).data.candidates.map((x:{id:string})=>x.id);
  assert.deepEqual(ids,['good',...tied.slice(-19).reverse().map(x=>x.id)]);
  f.env.nowSec=()=>(clock+1000)/1000;
  const saveBoundary=()=>f.call(path+'/refund',f.mgr,'POST',{...old,evidenceKind:'sepay',sepayDebitId:'boundary'});
  assert.equal((await saveBoundary()).status,409);
  f.env.nowSec=()=>clock/1000;
  assert.equal((await saveBoundary()).status,201);
  await assert.rejects(f.client.exec('UPDATE refund_evidence_rollout SET active=false WHERE version=1'));
});

test('in legacy rollout mode an untyped transfer stays unclassified and web reconciliation is unavailable',async()=>{
  const f=await setupCrmReturns();await f.seed('old-ui');
  const {data:r}=await f.create('old-ui',[{orderLineId:'old-ui-b',qty:2,disposition:'restock'}]);
  await f.receive('old-ui',r.id);
  const res=await f.call('/orders/old-ui/returns/'+r.id+'/refund',f.mgr,'POST',{key:crypto.randomUUID(),confirmed:true,
    method:'transfer',amount:585241,reference:'Legacy fixture',drawerId:'store'});
  assert.equal(res.status,201,JSON.stringify(res.data));
  const [stored]=await f.db.select().from(posRefunds).where(eq(posRefunds.id,res.data.id));
  assert.equal(stored?.evidenceKind,null);assert.equal(stored?.sepayDebitId,null);
  assert.equal((await f.call('/sepay/transactions/test/web-refunds',f.mgr)).status,503);
  await f.client.exec('UPDATE refund_evidence_rollout SET active=true WHERE version=1');
  // An older API binary omits the evidence fields entirely. The DB fence still applies.
  await assert.rejects(f.db.insert(posRefunds).values({...stored!,id:'another-old-write',refundNo:'another-old-write',requestKey:'another-old-write'}));
  assert.equal((await f.db.select().from(posRefunds)).length,1);
  await f.client.exec('DROP TABLE refund_evidence_rollout');
  assert.equal((await f.call('/refund-evidence/readiness',f.mgr)).data.mode,'unavailable');
});
