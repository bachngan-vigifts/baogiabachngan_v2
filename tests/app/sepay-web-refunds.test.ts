import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { setupSepay } from '../helpers/sepay-fixture.ts';
import { sepayTransactions as bank } from '../../src/modules/integrations/schema.ts';
import { posRegisters, webStoreOrders } from '../../src/modules/sales/pos-schema.ts';
import { customerPayments } from '../../src/modules/sales/schema.ts';
import { auditLogs } from '../../src/core/db/schema.ts';

test('manual web refunds reconcile immutable bank legs once, including after web cancellation', async () => {
  const f = await setupSepay();
  await f.client.exec('UPDATE refund_evidence_rollout SET active=true WHERE version=1');
  const account = '579268', webOrderId = 'fixture-web', path = '/sepay/transactions/receipt/web-refunds';
  await f.db.update(posRegisters).set({bankAccount:account,bankAccountName:'Bách Ngân'}).where(eq(posRegisters.id,f.registerId));
  await f.db.insert(webStoreOrders).values({id:webOrderId,source:'minhlong',externalId:'fixture',orderNo:'FIXTURE',registerId:f.registerId,
    status:'cancelled',total:100000,orderedAt:f.stamp,updatedAt:f.stamp});
  const row = (id:string, amount:number) => ({id,providerId:id,transferType:'out',amount,accountNumber:account,
    transactionAt:f.stamp,receivedAt:f.stamp,status:'review' as const,content:'Hoàn tiền đơn FIXTURE',payload:JSON.stringify({gateway:'VCB',accountNumber:account})});
  await f.db.insert(bank).values([{...row('receipt',100000),status:'matched',transferType:'in',webOrderId},
    {...row('supplier',40000),content:'Thanh toán nhà cung cấp FIXTURE'},
    {...row('wrong-code',40000),content:'Hoàn tiền đơn FIXTURE-2'},row('partial',40000),row('balance',60000),row('excess',60001),{...row('salary',10),content:'Trả lương'},
    {...row('wrong-bank',10),payload:JSON.stringify({gateway:'ACB',accountNumber:account})},
    {...row('missing-bank',10),payload:'{}'},
    {...row('blank',10),content:' '},{...row('other',10),accountNumber:'159063909'}]);
  const bankBefore = await f.db.select().from(bank);
  const webBefore = await f.db.select().from(webStoreOrders);
  const receiptsBefore = await f.db.select().from(customerPayments);
  const partialKey = crypto.randomUUID();
  const post = (providerId:string,amount:number,overrides={}) => f.call(path,f.mgr,'POST',{
    linkId:providerId === 'partial' ? partialKey : crypto.randomUUID(),webOrderId,providerId,amount,confirmed:true,reason:'Đã kiểm tra chứng từ giả',...overrides});
  assert.equal((await f.call(path,f.emp)).status,403);
  for (const id of ['salary','blank','other','receipt','wrong-bank','missing-bank']) {
    assert.equal((await f.call(path+'?provider='+id,f.mgr)).status,409);
    assert.equal((await post(id,10)).status,409);
  }
  // An old availability decision settles reuse only, never the purpose of the debit.
  await f.client.exec("insert into refund_debit_reviews(debit_id,decision,evidence,reviewed_by) values ('supplier','available','Biên bản mẫu','mgr')");
  for (const id of ['supplier','wrong-code']) {
    assert.equal((await f.call(path+'?provider='+id,f.mgr)).status,409);
    assert.equal((await post(id,40000)).status,409);
  }
  assert.equal((await post('partial',40000,{confirmed:false})).status,400);
  assert.equal((await post('partial',40000,{reason:' '})).status,400);
  assert.equal((await post('partial',40000,{webOrderId:'wrong'})).status,409);
  assert.equal((await f.call(path+'?provider=partial',f.mgr)).data.amount,40000);
  const attempts = await Promise.all([post('partial',40000),post('partial',40000)]);
  assert.deepEqual(attempts.map(r=>r.status),[200,200]);
  assert.deepEqual(attempts.map(r=>r.data.replayed).sort(),[false,true]);
  assert.equal((await f.call(path,f.mgr)).data.remaining,60000);
  assert.equal((await post('excess',60001)).status,409);
  assert.equal((await post('balance',60000)).status,200);
  const summary = (await f.call(path,f.mgr)).data;
  assert.equal(summary.remaining,0);
  assert.equal(summary.links.length,2);
  assert.equal((await f.db.select().from(auditLogs).where(eq(auditLogs.action,'sepay.link-web-refund'))).length,2);
  const unlink = path+'/'+partialKey+'/void';
  const why = {reason:'Đã đối chiếu nhầm chứng từ'};
  assert.equal((await f.call(unlink,f.emp,'POST',why)).status,403);
  assert.equal((await f.call(unlink,f.mgr,'POST',{reason:' '})).status,400);
  assert.equal((await f.call(unlink,f.mgr,'POST',why)).data.replayed,false);
  assert.equal((await f.call(unlink,f.mgr,'POST',why)).data.replayed,true);
  assert.equal((await post('partial',40000)).data.replayed,true);
  assert.equal((await f.call(path,f.mgr)).data.remaining,40000);
  assert.equal((await post('partial',40000,{linkId:crypto.randomUUID()})).status,200);
  assert.equal((await f.call(unlink,f.mgr,'POST',why)).data.replayed,true);
  assert.equal((await f.call(path,f.mgr)).data.remaining,0);
  assert.equal((await f.db.select().from(auditLogs).where(eq(auditLogs.action,'sepay.unlink-web-refund'))).length,1);
  assert.deepEqual(await f.db.select().from(bank),bankBefore);
  assert.deepEqual(await f.db.select().from(webStoreOrders),webBefore);
  assert.deepEqual(await f.db.select().from(customerPayments),receiptsBefore);
  await f.client.exec('DROP TABLE sepay_web_refunds CASCADE');
  assert.equal((await f.call(path,f.mgr)).status,503);
  assert.equal((await post('partial',40000)).status,503);
  const detail = await f.call('/sepay/transactions/receipt',f.mgr);
  assert.equal(detail.status,200);
  assert.equal(detail.data.capabilities.webRefundSchemaReady,false);
});
