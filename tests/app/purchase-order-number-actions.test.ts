import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq,sql} from 'drizzle-orm';
import {setupEarly} from '../helpers/purchase-early-fixture.ts';
import {incomingShipments as orders,incomingShipmentLines} from '../../src/modules/suppliers/schema.ts';

async function fixture(){
  const f=await setupEarly();
  await f.db.update(incomingShipmentLines).set({price:100});
  await f.db.update(orders).set({supplierEmail:'orders@example.test',supplierSignatureDownloadedAt:new Date().toISOString(),supplierInternalOrderNumber:'AB 01'});
  return f;
}
test('portal duplicate warning conceals other orders, checks ownership and accepts explicit confirmation once',async()=>{
  const {call,cookies,db}=await fixture();
  await db.update(orders).set({supplierInternalOrderNumber:''}).where(eq(orders.id,'a1'));
  const url='/supplier-portal/workspace/orders/a1/confirm', body={internalNo:'aB\u00a001',revision:1};
  assert.equal((await call(url,cookies.ncc2,'POST',body)).status,404);
  const w=await call(url,cookies.ncc,'POST',body);
  assert.equal(w.status,409,JSON.stringify(w.data));
  assert.equal(w.data.code,'DUPLICATE_SUPPLIER_NUMBER');
  assert.doesNotMatch(JSON.stringify(w.data),/a2|PO-|purchases/);
  const [row]=await db.select().from(orders).where(eq(orders.id,'a1'));
  assert.equal(row!.supplierInternalOrderNumber,'');
  for(let i=0;i<2;i++)assert.equal((await call(url,cookies.ncc,'POST',{...body,duplicateAcknowledgement:w.data.error})).status,200);
});
test('order email and compose warn before dispatch, double-click and retry send once',async()=>{
  const {call,cookies,env}=await fixture();
  let sent=0;
  env.mailer={apiKey:'re_test_key_123456',from:'CRM <crm@example.test>',fetch:async()=>{sent++;return Response.json({id:'fake'})}};
  const send=(extra={})=>call('/purchase-orders/a1/send-email',cookies.mgr,'POST',{pdf:Buffer.from('%PDF-1.4 test').toString('base64'),revision:1,clientKey:'mail-123456',...extra});
  const w=await send();
  assert.equal(w.status,409,JSON.stringify(w.data));
  assert.equal(w.data.code,'DUPLICATE_SUPPLIER_NUMBER');
  assert.equal((await call('/purchase-orders/a1/mail',cookies.mgr,'POST',{kind:'order'})).status,409);
  assert.equal(sent,0);
  const ack={duplicateAcknowledgement:w.data.error};
  const results=await Promise.all([send(ack),send(ack)]);
  assert.ok(results.some(x=>x.status===200),JSON.stringify(results));
  assert.equal((await send(ack)).status,200);
  assert.equal(sent,1);
});
test('cancelled duplicate and different supplier ignored, stale revision blocked and uncertain delivery never resent',async()=>{
  const {db,call,cookies,env}=await fixture();
  await db.update(orders).set({cancelledAt:new Date().toISOString()}).where(eq(orders.id,'a2'));
  let sent=0;
  env.mailer={apiKey:'re_test_key_123456',from:'CRM <crm@example.test>',fetch:async()=>{
    if(++sent===1)return Response.json({},{status:401});
    throw Error('lost response');
  }};
  const send=(revision=1,clientKey='mail-retry')=>call('/purchase-orders/a1/send-email',cookies.mgr,'POST',{pdf:Buffer.from('%PDF-1.4 test').toString('base64'),revision,clientKey});
  assert.equal((await send(2)).status,409);
  assert.equal(sent,0);
  assert.equal((await send()).status,502);
  assert.equal((await send()).data.code,'MAIL_OUTCOME_UNKNOWN');
  assert.equal((await send()).status,409);
  assert.equal((await send(1,'other-key')).status,409);
  assert.equal(sent,2);
});

test('portal rejects old acknowledgement after a cancellation and replacement, including concurrent retry',async()=>{
  const {call,cookies,db}=await fixture();
  await db.update(orders).set({supplierInternalOrderNumber:''}).where(eq(orders.id,'a1'));
  const confirm=(duplicateAcknowledgement?:string)=>call('/supplier-portal/workspace/orders/a1/confirm',cookies.ncc,'POST',
    {internalNo:'ab01',revision:1,duplicateAcknowledgement});
  const first=await confirm();
  assert.equal(first.status,409);
  const cancel=await call('/purchase-orders/a2/cancel',cookies.mgr,'POST',{revision:1,reason:'Replacement test'});
  assert.equal(cancel.status,200,JSON.stringify(cancel.data.error));
  const create=await call('/purchase-orders',cookies.mgr,'POST',{orders:[{supplierId:'a',internalNo:'AB 01',warehouse:'Kho',lines:[{sku:'031106000',name:'Test',quantity:1}]}]});
  assert.equal(create.status,201,JSON.stringify(create.data.error));
  const changed=await confirm(first.data.error);
  assert.equal(changed.status,409);
  assert.notEqual(changed.data.error,first.data.error);
  assert.ok(!changed.data.error.includes(create.data.ids[0]));
  assert.doesNotMatch(changed.data.error,/DMH_|PO-/);
  assert.deepEqual((await Promise.all([confirm(changed.data.error),confirm(changed.data.error)])).map(x=>x.status),[200,200]);
});

for(const outcome of ['delivered','failed'])test('Resend evidence '+outcome+' resolves one attempt once, even with concurrent reviewers',async()=>{
  const {db,call,cookies,env}=await fixture();
  await db.update(orders).set({supplierInternalOrderNumber:'unique'}).where(eq(orders.id,'a1'));
  const providerId='b3d87c80-5910-4eb9-b77c-bcee113d94f1';
  let sent=0,reads=0,message:any,status='queued',wrong=false;
  env.mailer={apiKey:'re_test_key_123456',from:'CRM <crm@example.test>',fetch:async(url,options)=>{
    if(options?.method==='GET'){
      reads++;
      assert.equal(String(url),'https://api.resend.com/emails/'+providerId);
      return Response.json({id:providerId,last_event:status,subject:message.subject,to:message.to,cc:message.cc,tags:wrong?[]:message.tags});
    }
    sent++;message=JSON.parse(String(options?.body));
    if(sent===1)throw Error('lost response');
    return Response.json({id:'fake-second'});
  }};
  const send=(key='mail-test')=>call('/purchase-orders/a1/send-email',cookies.mgr,'POST',{revision:1,clientKey:key,pdf:Buffer.from('%PDF-1.4 test').toString('base64')});
  assert.equal((await send()).status,502);
  const attempt=(await call('/purchase-orders/a1',cookies.mgr)).data.mailAttempt;
  assert.ok(attempt && attempt===message.tags[0].value);
  const check=(cookie=cookies.mgr)=>call('/purchase-orders/a1/reconcile-email',cookie,'POST',{attempt,providerId,sent:false});
  assert.equal((await check(cookies.kt)).status,403);
  assert.equal(reads,0);
  assert.equal((await check()).status,409);
  status=outcome;wrong=true;
  assert.equal((await check()).status,409);
  assert.equal((await send('other-key')).status,409);
  wrong=false;
  const results=await Promise.all([check(),check()]);
  assert.deepEqual(results.map(x=>x.status).sort(),[200,409]);
  assert.equal(sent,1);
  const {supplierOrderEvents}=await import('../../src/modules/suppliers/schema.ts');
  const audit=await db.select().from(supplierOrderEvents).where(eq(supplierOrderEvents.action,'mail_review'));
  assert.equal(audit.length,1);assert.equal(audit[0]!.actorId,'mgr');assert.ok(audit[0]!.at);
  assert.equal(JSON.parse(audit[0]!.data).providerId,providerId);
  assert.equal((await check()).status,409);
  assert.equal((await send()).status,200);
  if(outcome==='delivered')assert.equal((await send('other-key')).status,409);
  assert.equal(sent,outcome==='failed'?2:1);
});

test('PostgreSQL portal waits for the supplier lock and sees the replacement committed during confirmation',
  {skip:!process.env.TEST_PG_URL},async()=>{
  const {db,cookies,call}=await fixture();
  await db.update(orders).set({supplierInternalOrderNumber:''}).where(eq(orders.id,'a1'));
  const confirm=(duplicateAcknowledgement?:string)=>call('/supplier-portal/workspace/orders/a1/confirm',cookies.ncc,'POST',
    {internalNo:'ab01',revision:1,duplicateAcknowledgement});
  const first=await confirm();
  assert.equal(first.status,409);
  let pending!:ReturnType<typeof confirm>;
  await db.transaction(async tx=>{
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('purchase-import:a'))`);
    pending=confirm(first.data.error);
    for(let i=0;;i++){
      const waiting=await tx.select({pid:sql<number>`pid`}).from(sql`pg_locks`)
        .where(sql`not granted and locktype='advisory' and pg_backend_pid() = any(pg_blocking_pids(pid))`);
      if(waiting.length)break;
      assert.ok(i<500,'portal did not wait for the supplier lock');
      await new Promise(resolve=>setTimeout(resolve,10));
    }
    const now=new Date().toISOString();
    await tx.update(orders).set({cancelledAt:now}).where(eq(orders.id,'a2'));
    await tx.insert(orders).values({id:'replacement',ticketNumber:'PO-new',source:'supplier-order',warehouse:'Kho',
      supplierId:'a',supplierInternalOrderNumber:'Ab01',approvalStatus:'approved',arrivalDate:'2026-12-01',
      createdBy:'mgr',createdAt:now,updatedAt:now});
  });
  const changed=await pending;
  assert.equal(changed.status,409);
  assert.notEqual(first.data.error,changed.data.error);
  assert.doesNotMatch(changed.data.error,/replacement|PO-new/);
  assert.equal((await confirm(changed.data.error)).status,200);
});
test('two sessions with different keys cannot dispatch the same revision twice',async()=>{
  const {db,env,call,cookies}=await fixture();
  await db.update(orders).set({supplierInternalOrderNumber:'only'}).where(eq(orders.id,'a1'));
  let sent=0;
  env.mailer={apiKey:'re_test_key_123456',from:'CRM <crm@example.test>',fetch:async()=>Response.json({id:'fake-'+(++sent)})};
  const send=(cookie:string,key:string,revision=1,content='test')=>call('/purchase-orders/a1/send-email',cookie,'POST',
    {revision,clientKey:key,pdf:Buffer.from('%PDF-1.4 '+content).toString('base64')});
  const first=await send(cookies.mgr!,'request-1');
  assert.equal(first.status,200);
  const second=await send(cookies.kt!,'request-2');
  assert.equal(sent,1,JSON.stringify([first.status,second.status,sent]));
  assert.equal(second.status,409);
  assert.equal((await send(cookies.mgr!,'request-1')).status,200);
  assert.equal((await send(cookies.mgr!,'request-1',1,'different')).status,409);
  assert.equal((await send(cookies.mgr!,'request-3',1,'different')).status,409);
  await db.update(orders).set({supplierEmail:'new@example.test'}).where(eq(orders.id,'a1'));
  assert.equal((await send(cookies.mgr!,'request-1')).status,409);
  assert.equal((await send(cookies.mgr!,'request-4')).status,409);
  await db.update(orders).set({revision:2}).where(eq(orders.id,'a1'));
  assert.equal((await send(cookies.mgr!,'request-4')).status,409);
  assert.equal(sent,1);
  const results=await Promise.all([send(cookies.mgr!,'request-5',2),send(cookies.kt!,'request-6',2)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.equal(sent,2);
});
