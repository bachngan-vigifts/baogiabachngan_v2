import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setupSepay} from '../helpers/sepay-fixture.ts';
import {customerPayments as payments} from '../../src/modules/sales/schema.ts';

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
