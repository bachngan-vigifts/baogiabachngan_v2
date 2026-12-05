import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupPayroll,configureStores} from '../helpers/payroll-fixture.ts';

test('retired override endpoint cannot change either store source and historical rows remain intact',async()=>{
 const f=await setupPayroll(), month='2026-11';
 await configureStores(f,month);
 await f.client.exec("insert into sales_store_revenue_overrides values ('2026-11','lock',789,123,'Fixture lịch sử','mgr','2026-12-01')");
 const history=async()=>(await f.client.query('select * from sales_store_revenue_overrides')).rows;
 const before=await history(), board=async()=>(await f.call('/hr/payroll/'+month,f.mgr)).data.groupMonth;
 assert.equal((await board()).lockRevenue,0);
 for(const amount of [987,null]){
   const r=await f.call('/hr/store-revenue/'+month,f.mgr,'PUT',{group:'lock',amount,expectedAuto:0,reason:'Fixture thử'});
   assert.equal(r.status,404);
 }
 assert.equal((await board()).lockRevenue,0);
 assert.equal((await f.call('/hr/months/'+month+'/store-revenue/lock',f.mgr,'PUT',{registerId:'reg-lock',expected:0,amount:456,reason:'Fixture quầy'})).status,200);
 assert.equal((await board()).lockRevenue,456);
 assert.deepEqual(await history(),before);
});
