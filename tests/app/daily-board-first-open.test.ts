import test from 'node:test';
import assert from 'node:assert/strict';
import {eq,sql} from 'drizzle-orm';
import {setupSepay} from '../helpers/sepay-fixture.ts';
import {tasks} from '../../src/modules/tasks/schema.ts';
import {deliveries} from '../../src/modules/sales/schema.ts';
import {webNotifications} from '../../src/modules/notifications/schema.ts';
import {liquidationTasks} from '../../src/modules/tasks/api/liquidation-tasks.ts';
test('ordinary liquidation requires its deployed table; existing old documents are not actionable before rollout',async()=>{
 const f=await setupSepay(),o=await f.order('OLD-LIQ',{status:'delivered',createdAt:'2020-01-01T00:00:00Z'});
 // Migration 20261201090000 now creates the table in every test DB: simulate the pre-rollout database first.
 await f.db.execute(sql`drop table if exists order_liquidation_requests cascade`);
 assert.ok(!(await liquidationTasks(f.db)).some(t=>t.sourceId===o.id));
 await f.db.execute(sql`create table order_liquidation_requests(order_id text,status text)`);
 assert.ok((await liquidationTasks(f.db)).some(t=>t.sourceId===o.id));
});
test('old urgent daily work is included before the 500-row limit and remaining work is paged',async()=>{
 const f=await setupSepay();await f.call('/tasks?refresh=1',f.mgr);
 await f.db.insert(tasks).values(Array.from({length:501},(_,i)=>({id:'daily-'+i,autoKey:'invoice:fixture-'+i,source:'invoice' as const,title:'Fixture '+i,assigneeId:'emp',priority:i===0?'urgent' as const:'normal' as const,dueDate:i===0?'2020-01-01':'2030-01-01',createdAt:i===0?'2020-01-01T00:00:00Z':f.stamp,updatedAt:f.stamp})));
 const r=await f.call('/tasks?board=daily&view=all',f.mgr);assert.equal(r.status,200);assert.equal(r.data.tasks.length,500);assert.ok(r.data.tasks.some((t:any)=>t.id==='daily-0'));assert.equal(r.data.hasMore,true);
 const next=await f.call('/tasks?board=daily&view=all&offset=500',f.mgr);assert.equal(next.data.tasks.length,1);assert.equal(next.data.hasMore,false);
 assert.equal(new Set([...r.data.tasks,...next.data.tasks].map((t:any)=>t.id)).size,501);
});
for(const withTable of [false,true])test(`first open measures old task backfill and notification cap; order table=${withTable}`,async()=>{
 const f=await setupSepay(),o=await f.order('OLD-BACKFILL',{status:'delivered',invoiceStatus:'issued',invoiceNo:'OLD-INVOICE',createdAt:'2020-01-01T00:00:00Z'});
 await f.db.execute(sql`drop table if exists order_liquidation_requests cascade`);
 if(withTable)await f.db.execute(sql`create table order_liquidation_requests(order_id text,status text)`);
 await f.db.insert(deliveries).values(Array.from({length:35},(_,i)=>({id:'old-slip-'+i,orderId:o.id,deliveryNo:'OLD-'+i,plannedDate:'2020-01-01',status:'delivered' as const,createdBy:'mgr',createdAt:'2020-01-01T00:00:00Z',updatedAt:f.stamp})));
 const before=(await f.db.select().from(webNotifications)).length;
 const r=await f.call('/tasks?view=all&board=daily&refresh=1',f.mgr);assert.equal(r.status,200);
 const saved=await f.db.select().from(tasks);
 const notifications=(await f.db.select().from(webNotifications)).length-before;
 const slips=saved.filter(t=>t.autoKey?.startsWith('delivery-confirm:')).length;
 const liquidation=saved.filter(t=>t.autoKey?.startsWith('liquidation:')).length;
 console.log(JSON.stringify({withTable,slips,liquidation,notifications}));
 assert.equal(slips,35);assert.equal(liquidation,withTable?1:0);assert.equal(notifications,30);
 await f.call('/tasks?view=all&board=daily&refresh=1',f.mgr);
 assert.equal((await f.db.select().from(tasks)).length,saved.length);
 assert.equal((await f.db.select().from(webNotifications)).length-before,notifications);
});
