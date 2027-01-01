import {PASSWORD} from '../helpers/staff-fixture.ts';
import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {eq,sql} from 'drizzle-orm';
import {periodLock} from '../../src/modules/inventory/api/stocktake-period-history.ts';
import {setupWarehouseOps} from '../helpers/warehouse-approval-fixture.ts';
import {storeReports,storeReportVersions} from '../../src/modules/store/schema.ts';
import {inventoryAdjustments as docs,stockBalances,stockMoves} from '../../src/modules/inventory/schema.ts';
import {stocktakeStates} from '../../src/modules/inventory/stocktake-schema.ts';
import {auditLogs} from '../../src/core/db/schema.ts';
import {productMovements,warehouses} from '../../src/modules/catalog/schema.ts';

const at='2027-01-01T03:54:00.000Z', previous='2026-12', current='2027-01';
const key=()=>crypto.randomUUID();
async function setup(t:TestContext){
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2027-01-01T06:00:00.000Z')});
 const f=await setupWarehouseOps();
 const {db,registerId}=f;
 assert.equal((await f.call('/store/managers',f.mgr,'PUT',{registerId,memberId:'emp'})).status,200);
 const legacy=async(id:string,status:'approved'|'pending'|'rejected'='approved',warehouseId='pos-wh',createdAt=at)=>{
  await db.insert(docs).values({id,refNo:'KK-'+id,clientKey:key(),payloadHash:'fixture',
   warehouseId,createdAt,createdBy:'emp',status,reason:'test',
   ...(status==='pending'?{}:{reviewedBy:'mgr',reviewedAt:at}),
   lines:JSON.stringify([{sku:'00123',source:'stocktake',expectedQty:10,countedQty:10,qty:0}])});
 };
 const path=(id:string)=>'/inventory/stocktakes/'+id;
 const detail=async(id:string,who=f.mgr)=>(await f.call(path(id),who)).data.sheet;
 const assign=(id:string,k=key(),month=previous,who=f.mgr,revision=0)=>f.call(path(id)+'/period',who,'POST',
  {key:k,reportPeriod:month,revision,reason:'Kiểm đếm cuối tháng theo biên bản'});
 const scope=async(period:string)=>{
  const r=await f.call('/store/reports/draft?registerId='+registerId+'&kind=stocktake&period='+period,f.emp);
  assert.equal(r.status,200);return r.data.facts.scope.countedSkus;
 };
 const stock=async()=>[await db.select().from(stockMoves),await db.select().from(stockBalances),await db.select().from(docs)];
 return {...f,legacy,detail,assign,scope,stock};
}

test('legacy overlap: only Manager can explicitly assign once, no inventory writes, automatic replay',async t=>{
 const f=await setup(t);
 await f.legacy('balanced');
 await f.db.insert(stocktakeStates).values({adjustmentId:'balanced',revision:2,balancedAt:at,balancedBy:'mgr'});
 const before=await f.stock();
 assert.deepEqual((await f.detail('balanced')).periodChoices,[current,previous]);
 assert.equal((await f.detail('balanced',f.emp)).periodChoices.length,0);
 assert.equal((await f.assign('balanced',key(),previous,f.emp,2)).status,403);
 assert.equal((await f.assign('balanced')).status,409);
 assert.equal((await f.assign('balanced',key(),'2026-11',f.mgr,2)).status,400);
 const k=key(),send=()=>f.assign('balanced',k,previous,f.mgr,2);
 const [a,b]=await Promise.all([send(),send()]);
 assert.equal(a.status,200);assert.equal(b.status,200);
 assert.notEqual(a.data.replayed,b.data.replayed);
 assert.equal((await f.assign('balanced',k,current,f.mgr,2)).status,409);
 assert.equal((await f.assign('balanced',key(),current,f.mgr,3)).status,409);
 assert.equal(await f.scope(previous),1);assert.equal(await f.scope(current),0);
 assert.equal((await f.detail('balanced')).reportPeriod,previous);
 assert.deepEqual(await f.stock(),before);
 const [s]=await f.db.select().from(stocktakeStates);
 assert.equal(s!.balancedAt,at);assert.equal(s!.revision,3);
 const logs=await f.db.select().from(auditLogs).where(eq(auditLogs.action,'stocktake-period-assigned'));
 assert.equal(logs.length,1);assert.equal(logs[0]!.actorId,'mgr');
 assert.equal(JSON.parse(logs[0]!.data).reportPeriod,previous);
});

test('legacy pending vs balanced in current and superseded submissions, no attribution drift',async t=>{
 const f=await setup(t);
 await f.legacy('pending','pending');await f.legacy('done');
 const data=(id:string)=>JSON.stringify({facts:{counts:[{id}],lines:[]},inputs:{counted:true}});
 await f.db.insert(storeReports).values({id:'report',registerId:f.registerId,kind:'stocktake',period:previous,memberId:'emp',
  data:data('done'),submittedAt:at,updatedAt:at,clientKey:key()});
 await f.db.insert(storeReportVersions).values({id:'earlier',reportId:'report',version:1,memberId:'emp',data:data('pending'),submittedAt:at});
 for(const id of ['pending','done']){
  const d=await f.detail(id);
  assert.equal(d.reportPeriod,previous);
  assert.deepEqual(d.periodChoices,[]);
  assert.equal((await f.assign(id)).status,409);
 }
 assert.equal(await f.scope(previous),1);assert.equal(await f.scope(current),0);
 assert.equal((await f.db.select().from(storeReports))[0]!.data,data('done'));
 assert.equal((await f.db.select().from(storeReportVersions))[0]!.data,data('pending'));
});
test('legacy assignment enforces warehouse, cancellation, creation and deadline, no racing decisions',async t=>{
 const f=await setup(t);
 await f.db.insert(warehouses).values({id:'inactive',name:'Other',kind:'stock',active:false});
 await f.legacy('hidden','approved','inactive');
 assert.equal((await f.assign('hidden')).status,404);
 await f.legacy('cancelled','rejected');assert.equal((await f.assign('cancelled')).status,409);
 await f.legacy('prior','approved','pos-wh','2026-12-31T16:59:59.000Z');
 assert.equal((await f.assign('prior')).status,409);
 await f.legacy('pending','pending');
 const outcomes=await Promise.all([f.assign('pending'),f.assign('pending',key(),current)]);
 assert.deepEqual(outcomes.map(x=>x.status).sort(),[200,409]);
 await f.legacy('cutoff');
 t.mock.timers.setTime(Date.parse('2027-01-02T03:00:00.000Z'));
 assert.deepEqual((await f.detail('cutoff')).periodChoices,[]);
 assert.equal((await f.assign('cutoff')).status,409);
});

test('unversioned submitted sheet keeps counts and timestamps through assignment and later approval',async t=>{
 const f=await setup(t);
 await f.legacy('waiting','pending');
 const before=await f.stock(),k=key();
 assert.equal((await f.assign('waiting',k)).status,200);
 assert.deepEqual(await f.stock(),before);
 assert.equal(await f.scope(previous),1);assert.equal(await f.scope(current),0);
 const [sheet]=await f.db.select().from(docs);
 assert.equal(sheet!.status,'pending');
 assert.equal(sheet!.reviewedAt,null);
 const ok=await f.call('/inventory/stocktakes/waiting/complete',f.mgr,'POST',{revision:1,key:key()});
 assert.equal(ok.status,200,JSON.stringify(ok.data));
 assert.equal((await f.detail('waiting')).reportPeriod,previous);
 assert.equal((await f.detail('waiting')).status,'balanced');
 assert.equal((await f.assign('waiting',k)).data.replayed,true);
 assert.equal((await f.detail('waiting')).revision,2);
});

test('CHT submit includes legacy sheet assigned after preview but before publication lock',async t=>{
 const f=await setup(t);
 await f.legacy('dec','approved','pos-wh','2026-12-31T02:00:00.000Z');
 await f.legacy('jan','pending');
 const before=await f.stock();
 assert.equal(await f.scope(previous),1);
 const body={registerId:f.registerId,kind:'stocktake',period:previous,clientKey:key(),inputs:{counted:true}};
 const submit=()=>f.call('/store/reports',f.emp,'POST',body);
 // Force a completed Manager request in the gap immediately before the submit transaction.
 const run=f.db.transaction.bind(f.db);
 let assigned=0;
 t.mock.method(f.db,'transaction',async (...args:Parameters<typeof run>)=>{
  assigned=(await f.assign('jan')).status;
  return run(...args);
 },{times:1});
 const result=await submit();
 assert.equal(assigned,200);
 assert.equal(result.status,201,JSON.stringify(result.data));
 const versions=await f.db.select().from(storeReportVersions);
 const [report]=await f.db.select().from(storeReports);
 assert.equal(versions[0]!.data,report!.data);
 const snapshot=JSON.parse(report!.data);
 assert.deepEqual(snapshot.facts.counts.map((r:{id:string})=>r.id),['dec','jan']);
 assert.equal(snapshot.facts.pending,1);
 assert.equal(snapshot.meta.provisional,false);
 assert.equal((await submit()).data.replayed,true);
 assert.equal((await f.db.select().from(storeReportVersions)).length,1);
 assert.equal(await f.scope(current),0);
 assert.deepEqual(await f.stock(),before);
});

test('CHT publication first, later assignment only affects next version and removes January coverage',async t=>{
 const f=await setup(t);
 await f.legacy('dec','approved','pos-wh','2026-12-31T02:00:00.000Z');
 await f.legacy('jan');
 await f.db.insert(stockBalances).values({sku:'00123',warehouseId:'pos-wh',qty:10,updatedAt:at})
  .onConflictDoNothing();
 const before=await f.stock();
 const send=(period:string,clientKey=key())=>f.call('/store/reports',f.emp,'POST',
  {registerId:f.registerId,kind:'stocktake',period,clientKey,inputs:{counted:true}});
 assert.equal(await f.scope(current),1);
 assert.equal((await send(current)).status,409);
 const k=key();
 const responses=await Promise.all([send(previous,k),send(previous,k)]);
 assert.deepEqual(responses.map(r=>r.status).sort(),[200,201]);
 assert.equal((await f.assign('jan')).status,200);
 assert.equal(await f.scope(current),0);
 assert.equal((await send(previous)).status,200);
 const versions=await f.db.select().from(storeReportVersions).orderBy(storeReportVersions.version);
 assert.deepEqual(versions.map(v=>JSON.parse(v.data).facts.counts.map((r:{id:string})=>r.id)),[['dec'],['dec','jan']]);
 t.mock.timers.setTime(Date.parse('2027-02-01T06:00:00Z'));
 f.emp=(await f.call('/login','','POST',{email:'emp@x.vn',password:PASSWORD})).cookie;
 const missing=await send(current);
 assert.equal(missing.status,400,JSON.stringify(missing.data));
 assert.match(JSON.stringify(missing.data),/00123/);
 assert.equal((await f.db.select().from(storeReports)).length,1);
 assert.deepEqual(await f.stock(),before);
});

test('newly assigned gap requires an explanation before any report is written',async t=>{
 const f=await setup(t);
 await f.legacy('late');
 await f.db.update(docs).set({lines:JSON.stringify([{sku:'00123',source:'stocktake',expectedQty:10,countedQty:7,qty:-3}])}).where(eq(docs.id,'late'));
 await f.db.insert(productMovements).values({id:'cost',refKey:'cost',sku:'00123',kind:'purchase',qty:10,unitPrice:60000,occurredAt:at,recordedAt:at});
 assert.equal((await f.call('/store/settings',f.mgr,'PUT',{registerId:f.registerId,stocktakeExplainThreshold:100000})).status,200);
 const before=await f.stock();
 const run=f.db.transaction.bind(f.db);
 t.mock.method(f.db,'transaction',async (...args:Parameters<typeof run>)=>{
  assert.equal((await f.assign('late')).status,200);
  return run(...args);
 },{times:1});
 const send=(skuExplanations:Record<string,string>)=>f.call('/store/reports',f.emp,'POST',
  {registerId:f.registerId,kind:'stocktake',period:previous,clientKey:key(),inputs:{counted:true,skuExplanations}});
 const missing=await send({});
 assert.equal(missing.status,400,JSON.stringify(missing.data));
 assert.match(JSON.stringify(missing.data),/Giải trình riêng/);
 assert.equal((await f.db.select().from(storeReportVersions)).length,0);
 assert.equal((await f.db.select().from(storeReports)).length,0);
 assert.equal((await send({'00123':'Thiếu ba sản phẩm'})).status,201);
 assert.equal(JSON.parse((await f.db.select().from(storeReports))[0]!.data).facts.shortage.qty,3);
 assert.deepEqual(await f.stock(),before);
});

// PGlite has one connection. On PostgreSQL force both requests to queue in a known order.
if(process.env.TEST_PG_URL) for(const managerFirst of [true,false]){
 test('period lock queue, first request = '+(managerFirst?'Manager':'CHT'),{timeout:60000},async t=>{
  const f=await setup(t);
  await f.legacy('dec','approved','pos-wh','2026-12-31T02:00:00.000Z');
  await f.legacy('jan');
  const before=await f.stock();
  const submit=()=>f.call('/store/reports',f.emp,'POST',
   {registerId:f.registerId,kind:'stocktake',period:previous,clientKey:key(),inputs:{counted:true}});
  const assign=()=>f.assign('jan');
  const requests:ReturnType<typeof submit>[]=[];
  await f.db.transaction(async tx=>{
   await tx.execute(periodLock('pos-wh'));
   for(const start of managerFirst?[assign,submit]:[submit,assign]){
    requests.push(start());
    for(let retry=0;;retry++){
     const [row]=await tx.execute(sql`select count(*)::int as n from pg_locks
      where database=(select oid from pg_database where datname=current_database())
      and locktype='advisory' and not granted and (classid,objid,objsubid) in
      (select classid,objid,objsubid from pg_locks where pid=pg_backend_pid() and locktype='advisory' and granted)`);
     if(Number(row?.n)===requests.length)break;
     assert.ok(retry<500,'both operations must reach the same lock');
     await new Promise(resolve=>setTimeout(resolve,20));
    }
   }
  });
  const results=await Promise.all(requests);
  assert.deepEqual(results.map(r=>r.status),managerFirst?[200,201]:[201,200]);
  const [report]=await f.db.select().from(storeReports);
  assert.deepEqual(JSON.parse(report!.data).facts.counts.map((r:{id:string})=>r.id),managerFirst?['dec','jan']:['dec']);
  assert.equal(await f.scope(current),0);
  assert.deepEqual(await f.stock(),before);
 });
}
