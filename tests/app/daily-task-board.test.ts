import test from 'node:test';
import assert from 'node:assert/strict';
import {eq,sql} from 'drizzle-orm';
import {setupSepay} from '../helpers/sepay-fixture.ts';
import {RULES} from '../../src/modules/tasks/api/auto-tasks.ts';
import {salesOrders,paymentSchedules,customerPayments,deliveries} from '../../src/modules/sales/schema.ts';
import {liquidationTasks} from '../../src/modules/tasks/api/liquidation-tasks.ts';
import {dailyTaskKind} from '../../src/modules/tasks/domain/daily-board.ts';
const path='../../trial-ui/tasks.js';
const {groupDailyTasks}=await import(path);
test('daily board has five groups, keeps responsibilities and excludes closed/other work',()=>{
 const groups=groupDailyTasks([{id:'due',dailyKind:'debt',status:'todo',dueDate:'2026-12-01'},{dailyKind:'debt',status:'done'},{source:'manual',status:'todo'}]);
 assert.equal(groups.length,5);assert.equal(groups.flatMap((g:any)=>g[2]).length,1);
 assert.equal(dailyTaskKind('order-due:1'),'prepare');assert.equal(dailyTaskKind('delivery-confirm:1'),'delivery');assert.equal(dailyTaskKind('invoice-web:1'),'invoice');
 assert.equal(dailyTaskKind('quote-approve:1'),null);
});
test('delivery preparation starts three days before and disappears after delivery',async()=>{
 const f=await setupSepay(),near=await f.order('DAILY_NEAR'),far=await f.order('DAILY_FAR');
 await f.db.execute(sql`drop table if exists order_liquidation_requests cascade`); // start from the pre-rollout database (no liquidation table)
 await f.db.update(salesOrders).set({expectedDeliveryDate:'2026-12-04'}).where(eq(salesOrders.id,near.id));
 await f.db.update(salesOrders).set({expectedDeliveryDate:'2026-12-05'}).where(eq(salesOrders.id,far.id));
 const rows=await RULES.orderDue!(f.db,'2026-12-01');assert.ok(rows.some(r=>r.sourceId===near.id));assert.ok(!rows.some(r=>r.sourceId===far.id));
 await f.db.update(salesOrders).set({status:'delivered'}).where(eq(salesOrders.id,near.id));
 assert.ok(!(await RULES.orderDue!(f.db,'2026-12-01')).some(r=>r.sourceId===near.id));
 assert.ok(!(await liquidationTasks(f.db)).some(r=>r.sourceId===near.id));
 await f.db.execute(sql`create table order_liquidation_requests(order_id text, status text)`);
 assert.ok((await liquidationTasks(f.db)).some(r=>r.sourceId===near.id));
 await f.db.execute(sql`insert into order_liquidation_requests values (${near.id},'approved')`);
 assert.ok(!(await liquidationTasks(f.db)).some(r=>r.sourceId===near.id));

});
test('debt due today is assigned to owner and accounting, full receipt removes both',async()=>{
 const f=await setupSepay(),o=await f.order('DAILY_DEBT');
 await f.db.update(paymentSchedules).set({dueDate:'2026-12-01'}).where(eq(paymentSchedules.orderId,o.id));
 const rows=(await RULES.overdueDebt!(f.db,'2026-12-01')).filter(r=>r.sourceId===o.id);
 assert.equal(rows.length,2);assert.ok(rows.some(r=>r.assigneePosition==='accounting'));
 await f.db.insert(customerPayments).values({id:'daily-paid',orderId:o.id,amount:100000,method:'transfer',paidAt:'2026-12-01',createdBy:'mgr',createdAt:f.stamp});
 assert.equal((await RULES.overdueDebt!(f.db,'2026-12-01')).filter(r=>r.sourceId===o.id).length,0);

});

test('unconfirmed delivery includes completed delivery without proof and disappears after explicit confirmation',async()=>{
 const f=await setupSepay(),o=await f.order('DAILY_CONFIRM');
 await f.db.insert(deliveries).values({id:'daily-unconfirmed',orderId:o.id,deliveryNo:'GIAO-DAILY',plannedDate:'2026-12-01',status:'delivered',createdBy:'mgr',createdAt:f.stamp,updatedAt:f.stamp});
 assert.ok((await RULES.deliveryConfirmation!(f.db,'2026-12-01')).some(r=>r.autoKey==='delivery-confirm:daily-unconfirmed'));
 const board=await f.call('/tasks?view=all&board=daily&refresh=1',f.mgr);
 assert.equal(board.status,200,JSON.stringify(board.data));assert.ok(board.data.tasks.every((t:any)=>t.dailyKind));
 const task=board.data.tasks.find((t:any)=>t.dailyKind==='delivery');assert.ok(task);assert.equal(task.completionFromSource,true);
 await f.db.update(deliveries).set({confirmedAt:f.stamp,confirmedBy:'mgr',confirmedStatus:'delivered'}).where(eq(deliveries.id,'daily-unconfirmed'));
 assert.equal((await RULES.deliveryConfirmation!(f.db,'2026-12-01')).length,0);
});
