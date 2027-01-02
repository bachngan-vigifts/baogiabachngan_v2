import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq,sql} from 'drizzle-orm';
import {setupWarehouseOps} from '../helpers/warehouse-approval-fixture.ts';
import {storeReports} from '../../src/modules/store/schema.ts';
import {products} from '../../src/modules/catalog/schema.ts';
import {inventoryAdjustments as docs,stockBalances,stockMoves} from '../../src/modules/inventory/schema.ts';
import {stocktakeStates,stocktakeCommands} from '../../src/modules/inventory/stocktake-schema.ts';
import {stocktakePeriods} from '../../src/modules/inventory/domain/stocktake-period.ts';

test('Vietnam month rollover and strict submission cutoff',()=>{
 assert.deepEqual(stocktakePeriods('2026-12-31T16:59:59.999Z'),['2026-12']);
 assert.deepEqual(stocktakePeriods('2026-12-31T17:00:00.000Z'),['2027-01','2026-12']);
 assert.deepEqual(stocktakePeriods('2027-01-02T02:59:59.999Z'),['2027-01','2026-12']);
 assert.deepEqual(stocktakePeriods('2027-01-02T03:00:00.000Z'),['2027-01']);
});

const key=()=>crypto.randomUUID();
const warehouseId='pos-wh',path='/inventory/stocktakes';
const reportPeriod=stocktakePeriods(new Date().toISOString())[0]!;
const items=Array.from({length:900},(_,i)=>({sku:'LOCK-'+i,expectedQty:0,countedQty:i===300?null:0}));
async function fixture(){
 const f=await setupWarehouseOps();
 await f.db.insert(products).values(items.map(({sku})=>({sku,name:sku,unit:'cái',updatedAt:new Date().toISOString()})));
 const batch=(n:number)=>({warehouseId,key:key(),reportPeriod,lines:items.slice(0,n)});
 const send=(body:unknown,who=f.emp)=>f.call(path+'/import',who,'POST',body);
 return {...f,batch,send};
}

test('one atomic command per file, no stock posting, replay and overlap across connections',async()=>{
 const f=await fixture(),a=f.batch(729);
 const before=await f.db.select().from(stockMoves);
 for(const body of [{...a,reportPeriod:'1990-01'},{...a,reportPeriod:'2999-01'},{...a,reportPeriod:null},
  {...a,lines:[...items,items[1]]},{...a,lines:[...items.slice(0,500),items[1]]},
  {...a,lines:[...items.slice(0,500),{...items[500],sku:'ABSENT'}]},
  {...a,lines:[...items.slice(0,500),{...items[500],countedQty:-1}]}]){
  assert.equal((await f.send(body)).status,400);
 }
 assert.equal((await f.send({...a,warehouseId:'outside'})).status,403);
 assert.equal((await f.send(a,f.ncc)).status,403);
 assert.equal((await f.send({...a,lines:[{...items[0],expectedQty:2}]})).status,409);
 assert.equal((await f.db.select().from(docs)).length,0);
 const [x,y]=await Promise.all([f.send(a),f.send(a)]);
 assert.deepEqual([x.status,y.status].sort(),[200,201],JSON.stringify(x.data).slice(0,180));
 assert.deepEqual(x.data.sheets,y.data.sheets);
 assert.equal((await f.send({...a,note:'changed'})).status,409);
 assert.equal((await f.send(f.batch(730))).status,409);
 const rows=await f.db.select().from(docs);
 assert.equal(rows.length,3);
 const groups=x.data.sheets.map((s:{id:string})=>JSON.parse(rows.find(r=>r.id===s.id)!.lines));
 assert.deepEqual(groups.map((g:unknown[])=>g.length),[300,300,129]);
 const detail=await f.call(path+'/'+x.data.id,f.emp);
 assert.equal(detail.data.sheet.reportPeriod,reportPeriod);
 assert.equal(detail.data.sheet.lines[0].cost,undefined);
 const changed={...a,key:key(),revision:1,reportPeriod:'2000-01',lines:a.lines.slice(0,300)};
 assert.equal((await f.call(path+'/'+x.data.id,f.emp,'PUT',changed)).status,409);
 assert.equal(groups[1][0].countedQty,null);
 assert.equal(groups[0][0].countedQty,0);
 assert.equal(new Set(groups.flat().map((l:{sku:string})=>l.sku)).size,729);
 assert.equal((await f.call(path+'/'+x.data.id+'/complete',f.emp,'POST',{key:key(),revision:1})).status,403);
 assert.equal((await f.call(path+'/'+x.data.sheets[1].id+'/complete',f.mgr,'POST',{key:key(),revision:1})).status,400);
 assert.deepEqual(await f.db.select().from(stockMoves),before);
 for(const s of x.data.sheets)assert.equal((await f.call(path+'/'+s.id+'/cancel',f.emp,'POST',{key:key(),revision:1,reason:'Fixture cancellation'})).status,200);
 const race=await Promise.all([f.send(f.batch(730)),f.send(f.batch(730),f.other)]);
 assert.deepEqual(race.map(r=>r.status).sort(),[201,409]);
 assert.equal((await f.db.select().from(docs)).length,6);
});

test('failure in second insert rolls back group one and permits a safe retry of all 900',async()=>{
 const f=await fixture(),body=f.batch(900);
 await f.db.execute(sql.raw("ALTER TABLE inventory_adjustments ADD CONSTRAINT fixture_fail_second CHECK (lines NOT LIKE '%LOCK-450%')"));
 assert.ok((await f.send(body)).status>=400);
 assert.equal((await f.db.select().from(docs)).length,0);
 await f.db.execute(sql.raw('ALTER TABLE inventory_adjustments DROP CONSTRAINT fixture_fail_second'));
 const r=await f.send(body);
 assert.equal(r.status,201);assert.equal(r.data.sheets.length,3);
 assert.equal((await f.db.select().from(docs)).length,3);
});

test('CHT live data respects one period, status and legacy creation month across year boundary',async()=>{
 const f=await setupWarehouseOps(),registerId=f.registerId;
 assert.equal((await f.call('/store/managers',f.mgr,'PUT',{registerId,memberId:'emp'})).status,200);
 const scope=async(period:string)=>{
  const r=await f.call('/store/reports/draft?registerId='+registerId+'&kind=stocktake&period='+period,f.emp);
  assert.equal(r.status,200);return r.data.facts.scope.countedSkus;
 };
 const create=await f.call(path,f.emp,'POST',{warehouseId,reportPeriod,lines:[{sku:'00123',expectedQty:10,countedQty:10}],key:key()});
 assert.equal(create.status,201);
 const id=create.data.id;
 assert.equal((await f.call(path+'/'+id+'/complete',f.mgr,'POST',{key:key(),revision:1})).status,200);
 await f.db.update(docs).set({createdAt:'2027-01-01T01:00:00.000Z'}).where(eq(docs.id,id));
 const periods=async()=>[await scope('2026-12'),await scope('2027-01')];
 for(const [month,want] of [['2026-12',[1,0]],['2027-01',[0,1]],[null,[0,1]]] as const){
  await f.db.update(stocktakeStates).set({reportPeriod:month}).where(eq(stocktakeStates.adjustmentId,id));
  assert.deepEqual(await periods(),want);
 }
 // An old report submitted in the overlap keeps its original evidence.
 const stamp='2027-01-01T02:00:00.000Z';
 const data=JSON.stringify({facts:{counts:[{id}],lines:[],scope:{countedSkus:1}},inputs:{counted:true}});
 await f.db.insert(storeReports).values({id:'snapshot',registerId,kind:'stocktake',period:'2026-12',memberId:'emp',
  data,submittedAt:stamp,updatedAt:stamp,clientKey:key(),review:'ok',reviewedAt:stamp,reviewedBy:'mgr'});
 assert.deepEqual(await periods(),[1,0]);
 assert.equal((await f.db.select().from(storeReports))[0]?.data,data);
 await f.db.update(docs).set({status:'rejected'}).where(eq(docs.id,id));
 assert.deepEqual(await periods(),[0,0]);
});

test('LOCK empty save rejected before SQL, then December file commits once despite lost response',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2027-01-01T09:32:53Z')});
 const f=await fixture();
 const check=await f.client.query<{rule:string}>(`select pg_get_constraintdef(oid) as rule from pg_constraint
  where conrelid='inventory_adjustments'::regclass and conname='inventory_adjustments_lines_check' and convalidated`);
 assert.match(String(check.rows[0]?.rule),/jsonb_array_length/);
 const before=await f.db.select().from(stockMoves);
 const empty={warehouseId,reportPeriod:'2027-01',key:key(),note:'LOCK',lines:[]};
 for(let i=0;i<2;i++){
  const r=await f.call(path,f.emp,'POST',empty);
  assert.equal(r.status,400,JSON.stringify(r.data));
  assert.equal(r.data.code,'STOCKTAKE_EMPTY');
  assert.match(r.data.error,/ít nhất 1 mã/);
 }
 assert.equal((await f.db.select().from(stocktakeCommands)).length,0);
 assert.equal((await f.db.select().from(docs)).length,0);
 const body={...f.batch(729),reportPeriod:'2026-12'};
 const sent=await f.send(body);
 assert.equal(sent.status,201);
 const replay=await f.send(body);
 assert.equal(replay.status,200);
 assert.equal(replay.data.replayed,true);
 assert.deepEqual(replay.data.sheets,sent.data.sheets);
 const id=sent.data.sheets[0].id;
 const update=await f.call(path+'/'+id,f.emp,'PUT',{...empty,key:key(),reportPeriod:'2026-12',revision:1});
 assert.equal(update.status,400);
 const saved=await f.db.select().from(docs);
 assert.deepEqual(saved.map(r=>JSON.parse(r.lines).length).sort(),[129,300,300]);
 assert.deepEqual((await f.db.select().from(stocktakeStates)).map(s=>[s.reportPeriod,s.revision]),Array(3).fill(['2026-12',1]));
 assert.equal((await f.db.select().from(stocktakeCommands)).length,1);
 assert.deepEqual(await f.db.select().from(stockMoves),before);
});

test('CHT report counts numbered draft lines only; blanks, cancelled drafts and stock stay untouched',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2027-01-01T09:32:53Z')});
 const f=await fixture(),registerId=f.registerId,reportPeriod='2026-12';
 assert.equal((await f.call('/store/managers',f.mgr,'PUT',{registerId,memberId:'emp'})).status,200);
 const stamp=new Date().toISOString();
 await f.db.insert(stockBalances).values([{sku:'LOCK-0',warehouseId,qty:3,updatedAt:stamp},{sku:'LOCK-1',warehouseId,qty:2,updatedAt:stamp}]);
 const facts=async()=>{
  const r=await f.call('/store/reports/draft?registerId='+registerId+'&kind=stocktake&period='+reportPeriod,f.emp);
  assert.equal(r.status,200);return r.data.facts;
 };
 const submit=()=>f.call('/store/reports',f.emp,'POST',{registerId,kind:'stocktake',period:reportPeriod,clientKey:key(),inputs:{counted:true}});
 const before=await f.db.select().from(stockMoves);
 const save=await f.call(path,f.emp,'POST',{warehouseId,reportPeriod,key:key(),lines:[
  {sku:'00123',expectedQty:10,countedQty:10},{sku:'LOCK-0',expectedQty:3,countedQty:0},{sku:'LOCK-1',expectedQty:2,countedQty:null}]});
 assert.equal(save.status,201,JSON.stringify(save.data));
 let now=await facts();
 assert.deepEqual(now.scope,{countedSkus:2,stockedSkus:3,notCounted:1,notCountedSample:['LOCK-1']});
 assert.deepEqual([now.counts[0].countedSkus,now.counts[0].blankSkus,now.counts[0].gapSkus,now.counts[0].noGap],[2,1,1,false]);
 assert.equal(now.pending,1);assert.equal(now.shortage.qty,3,'a typed zero is a real count');
 const partial=await submit();
 assert.equal(partial.status,400);assert.match(partial.data.error,/LOCK-1/);
 // A later blank must not erase an earlier count; a cancelled draft is no evidence.
 const more=await f.call(path,f.emp,'POST',{warehouseId,reportPeriod,key:key(),lines:[
  {sku:'LOCK-1',expectedQty:2,countedQty:2},{sku:'LOCK-0',expectedQty:3,countedQty:null}]});
 assert.equal(more.status,201);
 now=await facts();assert.equal(now.scope.notCounted,0);assert.equal(now.shortage.qty,3);
 assert.equal((await f.call(path+'/'+more.data.id+'/cancel',f.emp,'POST',{key:key(),revision:1})).status,200);
 now=await facts();assert.equal(now.scope.notCounted,1);assert.equal(now.counts.length,1);
 const again=await f.call(path,f.emp,'POST',{warehouseId,reportPeriod,key:key(),lines:[{sku:'LOCK-1',expectedQty:2,countedQty:2}]});
 assert.equal(again.status,201);
 const sent=await submit();assert.equal(sent.status,201,JSON.stringify(sent.data));
 assert.deepEqual(await f.db.select().from(stockMoves),before);
});
