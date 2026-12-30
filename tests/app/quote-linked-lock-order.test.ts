import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {eq, sql} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/pglite';
import * as schema from '../../src/db/schema.ts';
import {quotations} from '../../src/modules/quotes/schema.ts';
import {salesOrders} from '../../src/modules/sales/schema.ts';
import {lockHolds} from '../../src/modules/sales/api/order-hold-store.ts';
import {makeCrm,setupWarehouseOps} from '../helpers/warehouse-approval-fixture.ts';

test('Linked PUT takes stock_holds before quote and order rows, including legacy clients',
  {skip:!!process.env.TEST_PG_URL},async()=>{
  const f=await setupWarehouseOps(),d=await makeCrm(f,'lock-trace',2);
  const path='/quotes/'+d.order.quoteId;
  const queries:string[]=[];
  f.env.db=drizzle(f.client,{schema,logger:{logQuery(query){queries.push(query.toLowerCase());}}}) as unknown as typeof f.env.db;
  for(const linkedOrderId of [undefined,d.order.id]){
    const {revision,data}=(await f.call(path,f.mgr)).data;
    data.rows[0].qty++;
    queries.length=0;
    const result=await f.call(path,f.mgr,'PUT',{revision,data,linkedOrderId});
    assert.equal(result.status,200,JSON.stringify(result.data.error));
    const stock=queries.findIndex(q=>q.includes('pg_advisory_xact_lock')&&q.includes('stock_holds'));
    const quote=queries.findIndex(q=>q.includes('from "staff_quotations"')&&q.includes('for update'));
    const order=queries.findIndex(q=>q.includes('from "sales_orders"')&&q.includes('for update'));
    assert.ok(stock>=0 && stock<quote && quote<order,JSON.stringify({stock,quote,order}));
    assert.ok(!queries.slice(order).some(q=>q.includes('pg_advisory_xact_lock')&&q.includes('stock_holds')));
  }
});

test('PostgreSQL: release and re-hold contend with real quote PUT without holding its row locks',
  {skip:!process.env.TEST_PG_URL},async()=>{
  const f=await setupWarehouseOps(),d=await makeCrm(f,'lock-race',10);
  const id=d.order.id,path='/quotes/'+d.order.quoteId;
  for(const release of [true,false]){
    const {revision,data}=(await f.call(path,f.mgr)).data;
    data.rows[0].qty=release?11:12;
    const requests:ReturnType<typeof f.call>[]=[];
    await f.db.transaction(async tx=>{
      // Gate both route transactions on the exact same advisory lock.
      await lockHolds(tx);
      const change=()=>f.call('/orders/'+id+'/holds'+(release?'/release':''),f.mgr,'POST',
        release?{reason:'Kiểm tra đồng thời'}:{clientKey:crypto.randomUUID()});
      const save=()=>f.call(path,f.mgr,'PUT',{revision,data,...(release?{linkedOrderId:id}:{})});
      for(const send of release?[change,save]:[save,change]){
        requests.push(send());
        const deadline=Date.now()+10000;
        for(;;){
          const waiting=await tx.select({pid:sql<number>`pid`}).from(sql`pg_locks`)
            .where(sql`locktype='advisory' and not granted and database=(select oid from pg_database where datname=current_database())
              and objid=(hashtext('stock_holds')::bigint & 4294967295)::oid`);
          if(waiting.length>=requests.length)break;
          assert.ok(Date.now()<deadline,'Requests did not queue on stock_holds');
          await sleep(20);
        }
      }
      // A late lock in the save would already own one of these rows.
      await tx.select().from(quotations).where(eq(quotations.id,d.order.quoteId)).for('update',{noWait:true});
      await tx.select().from(salesOrders).where(eq(salesOrders.id,id)).for('update',{noWait:true});
    });
    const results=await Promise.all(requests);
    assert.deepEqual(results.map(r=>r.status),release?[200,200]:[200,201]);
    assert.equal((await f.call('/orders/'+id,f.mgr)).data.lines[0].qty,data.rows[0].qty);
  }
});
