import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setup} from '../helpers/pos-fixture.ts';
import {webStoreOrders} from '../../src/modules/sales/pos-schema.ts';
import {stockBalances,stockMoves} from '../../src/modules/inventory/schema.ts';
import {resetGhnSyncThrottle,syncPosGhnPage,syncPosLockGhn} from '../../src/modules/sales/api/pos-ghn-sync.ts';
async function fixture(){const f=await setup();await f.db.insert(webStoreOrders).values(['lock','minhlong'].map((source,i)=>({id:'web-'+source,source,externalId:String(i+1),orderNo:String(i+1),registerId:f.registerId,status:'processing',ghnOrderCode:source==='lock'?'GYMR68EC':'MLTEST',ghnStatus:'ready_to_pick',lines:JSON.stringify([{sku:'00123',quantity:2}]),orderedAt:'2026-11-02T03:24:42Z',updatedAt:'2026-11-02T03:24:44Z'})));f.env.ghnToken='fake-lock';f.env.ghnMlToken='fake-ml';f.env.ghnMlShopId='885001';f.env.webOrderAction={token:'fake-action',lockUrl:'https://locknlockonline.com/bridge',minhlongUrl:'https://minhlongonline.com/bridge'};return f;}
test('web Lock and Minh Long poll their own GHN accounts even with bridges; delivered updates CRM and stock once',async()=>{
 const f=await fixture(),calls:{code:string;token:string;shop:string}[]=[];f.env.ghnFetch=(async(_url,init)=>{const b=JSON.parse(String(init?.body)),h=new Headers(init?.headers);calls.push({code:b.order_code,token:h.get('Token')!,shop:h.get('ShopId')!});return Response.json({data:{is_partial_return:false,status:'delivered',updated_date:'2026-11-03T01:00:00Z'}});}) as typeof fetch;
 const r=await syncPosLockGhn(f.env);assert.equal(r.checked,2);assert.equal(r.errors.length,0);assert.deepEqual(calls,[{code:'GYMR68EC',token:'fake-lock',shop:'6096731'},{code:'MLTEST',token:'fake-ml',shop:'885001'}]);assert((await f.db.select().from(webStoreOrders)).every(o=>o.status==='completed'&&o.ghnStatus==='delivered'&&o.stockStatus==='issued'));assert.equal((await f.db.select().from(stockBalances))[0]!.qty,6);assert.equal((await f.db.select().from(stockMoves)).filter(m=>m.refType==='web_order').length,2);await syncPosLockGhn(f.env);assert.equal(calls.length,2);assert.equal((await f.db.select().from(stockBalances))[0]!.qty,6);
});
test('one account failure leaves the other source syncing and reports the affected code',async()=>{
 const f=await fixture();f.env.ghnFetch=(async(_url,init)=>new Headers(init?.headers).get('Token')==='fake-lock'?Response.json({message:'Lookup failed'},{status:502}):Response.json({data:{is_partial_return:false,status:'delivered'}})) as typeof fetch;const r=await syncPosLockGhn(f.env);assert.equal(r.checked,2);assert.equal(r.errors.length,1);assert.equal(r.errors[0]!.code,'GYMR68EC');const rows=await f.db.select().from(webStoreOrders);assert.equal(rows.find(o=>o.source==='lock')!.ghnStatus,'ready_to_pick');assert.equal(rows.find(o=>o.source==='minhlong')!.ghnStatus,'delivered');
});
test('a delayed poll cannot regress a delivered webhook or apply results to a replaced waybill',async()=>{
 const f=await fixture();f.env.ghnFetch=(async(_url,init)=>{const code=JSON.parse(String(init?.body)).order_code;if(code==='GYMR68EC')await f.db.update(webStoreOrders).set({ghnStatus:'delivered',status:'completed'}).where(eq(webStoreOrders.id,'web-lock'));else await f.db.update(webStoreOrders).set({ghnOrderCode:'NEW-ML',ghnStatus:'ready_to_pick'}).where(eq(webStoreOrders.id,'web-minhlong'));return Response.json({data:{status:code==='GYMR68EC'?'ready_to_pick':'delivered'}});}) as typeof fetch;await syncPosLockGhn(f.env);const rows=await f.db.select().from(webStoreOrders);assert.equal(rows.find(o=>o.source==='lock')!.ghnStatus,'delivered');assert.equal(rows.find(o=>o.source==='minhlong')!.ghnStatus,'ready_to_pick');assert.equal(rows.find(o=>o.source==='minhlong')!.ghnOrderCode,'NEW-ML');
});
test('one-time reconciliation can recheck terminal web labels; normal polling preserves its bounded active queue',async()=>{
 const f=await fixture();await f.db.update(webStoreOrders).set({ghnStatus:'cancel',status:'cancelled'});let calls=0;f.env.ghnFetch=(async()=>{calls++;return Response.json({data:{is_partial_return:false,status:'delivered'}});}) as typeof fetch;assert.equal((await syncPosLockGhn(f.env)).checked,0);const result=await syncPosLockGhn(f.env,{recheckWebTerminal:true});assert.equal(result.checked,2);assert.equal(calls,2);assert((await f.db.select().from(webStoreOrders)).every(o=>o.ghnStatus==='delivered'));
});
test('missing credentials for a web source are reported instead of claiming all orders were synced',async()=>{
 const f=await fixture();f.env.ghnToken=undefined;f.env.ghnFetch=(async()=>Response.json({data:{is_partial_return:false,status:'delivered'}})) as typeof fetch;const result=await syncPosLockGhn(f.env);assert.equal(result.checked,1);assert.equal(result.ok,false);assert.equal(result.errors[0]!.code,'GYMR68EC');assert.match(result.errors[0]!.message,/web Lock/);
});

test('insufficient delivery evidence leaves both web shops open through callbacks and fallback polling',async()=>{
 const f=await fixture();
 const {tasks}=await import('../../src/modules/tasks/schema.ts');
 const {customerPayments}=await import('../../src/modules/sales/schema.ts');
 f.env.ghnWebhookToken='w'.repeat(40);
 const beforeTasks=await f.db.select().from(tasks), beforeMoves=await f.db.select().from(stockMoves);
 for(const [code,shop] of [['GYMR68EC',6096731],['MLTEST',885001]] as const){
   for(const change of [{Type:'Update_fee'},{Type:'Update_cod'},{Type:'Update_weight'},{IsPartialReturn:true},{PartialReturnCode:'FIXTURE-RETURN'},{}]){
     const r=await f.call('/integrations/ghn/pos-lock/webhook?token='+f.env.ghnWebhookToken,'','POST',{
       Type:'Switch_status',ShopID:shop,Status:'delivered',OrderCode:code,Time:'2026-11-03T03:00:00Z',...change});
     assert.equal(r.data.ignored,true,JSON.stringify(r.data));
   }
 }
 f.env.ghnFetch=async()=>Response.json({data:{status:'delivered',is_partial_return:true}});
 const result=await syncPosLockGhn(f.env);
 assert.equal(result.checked,2);assert.equal(result.updated,0);assert.equal(result.errors.length,2);
 assert.ok((await f.db.select().from(webStoreOrders)).every(o=>o.status==='processing' && o.ghnStatus==='ready_to_pick'));
 assert.deepEqual(await f.db.select().from(tasks),beforeTasks);
 assert.deepEqual(await f.db.select().from(stockMoves),beforeMoves);
 assert.equal((await f.db.select().from(customerPayments)).length,0);
});

test('Lock and Minh Long accept a dated delivery after an undated pickup poll',async()=>{
 const f=await fixture(),time=new Date(Date.now()-5000).toISOString();
 f.env.ghnWebhookToken='w'.repeat(40);
 f.env.ghnFetch=async()=>Response.json({data:{status:'picked'}});
 assert.equal((await syncPosLockGhn(f.env)).updated,2);
 for(const [code,shop] of [['GYMR68EC',6096731],['MLTEST',885001]] as const){
   const event={Type:'Switch_status',ShopID:shop,OrderCode:code,Time:time,Status:'delivered',IsPartialReturn:false};
   const reply=await f.call('/integrations/ghn/pos-lock/webhook?token='+f.env.ghnWebhookToken,'','POST',event);
   assert.equal(reply.data.updated,1);assert.deepEqual(reply.data.processingErrors,[]);
 }
 for(const row of await f.db.select().from(webStoreOrders)){
   assert.equal(row.status,'completed');
   const observation=JSON.parse(row.crmEditSnapshot).ghnObservation;
   assert.equal(observation.reportedAt,time);
   assert.ok(Date.parse(observation.observedAt)>Date.parse(time));
 }
});

test('replayed webhook reports blocked stock until repair and issues stock once',async()=>{
 const f=await fixture(),id='web-lock';
 const {webNotifications}=await import('../../src/modules/notifications/schema.ts');
 await f.db.update(webStoreOrders).set({lines:'[]'}).where(eq(webStoreOrders.id,id));
 f.env.ghnWebhookToken='w'.repeat(40);
 const event={Type:'Switch_status',ShopID:6096731,OrderCode:'GYMR68EC',Status:'picked',Time:new Date().toISOString()};
 const send=async()=>(await f.call('/integrations/ghn/pos-lock/webhook?token='+f.env.ghnWebhookToken,'','POST',event)).data;
 const notice=()=>f.db.select().from(webNotifications).where(eq(webNotifications.eventType,'web_order_stock_blocked'));
 const moves=()=>f.db.select().from(stockMoves).where(eq(stockMoves.refId,id));
 const first=await send();assert.equal(first.updated,1);assert.equal(first.ok,false);
 const notices=await notice();assert.ok(notices.length);
 const repeat=await send();assert.equal(repeat.updated,0);assert.equal(repeat.ok,false);assert.equal(repeat.processingErrors.length,1);
 assert.deepEqual(await notice(),notices);assert.equal((await moves()).length,0);
 await f.db.update(webStoreOrders).set({lines:JSON.stringify([{sku:'00123',quantity:2}])}).where(eq(webStoreOrders.id,id));
 for(let attempt=0;attempt<2;attempt++){
   const fixed=await send();assert.equal(fixed.ok,true);assert.deepEqual(fixed.processingErrors,[]);assert.equal(fixed.updated,0);
 }
 assert.equal((await moves()).length,1);assert.deepEqual(await notice(),notices);
});

for(const path of ['callback','direct','paged'] as const){
 test(path+': both shops report unresolved terminal stock blocks on every run until repair',async()=>{
  const f=await fixture(),codes=['GYMR68EC','MLTEST'];
  const {customerPayments}=await import('../../src/modules/sales/schema.ts');
  const {webNotifications}=await import('../../src/modules/notifications/schema.ts');
  const {tasks}=await import('../../src/modules/tasks/schema.ts');
  await f.db.update(webStoreOrders).set({lines:'[]'});
  f.env.ghnWebhookToken='w'.repeat(40);
  let calls=0;
  f.env.ghnFetch=async()=>{calls++;return Response.json({data:{status:'delivered',is_partial_return:false}});};
  async function run(recheck=false){
   if(path==='callback')return Promise.all(codes.map(async(code,i)=>(await f.call('/integrations/ghn/pos-lock/webhook?token='+f.env.ghnWebhookToken,'','POST',{
     Type:'Switch_status',Status:'delivered',ShopID:i===0?6096731:885001,OrderCode:code,Time:'2026-11-30T23:58:00+07:00',IsPartialReturn:false
   })).data));
   if(path==='direct')return [await syncPosLockGhn(f.env,{recheckWebTerminal:recheck})];
   let state:Record<string,unknown>={recheckWebTerminal:recheck};
   for(let i=0;i<20;i++){
    const step=await syncPosGhnPage(f.env,state);if(step.done)return [step.result];
    state=step.state;
   }
   throw Error('GHN page cursor did not finish');
  }
  const expectBlocked=(results:any[])=>{
   assert.deepEqual(results.flatMap(r=>r.blockedOrders.map((b:any)=>b.code)).sort(),[...codes].sort());
   for(const r of results){
    assert.equal(r.ok,false);assert.equal(r.blockedOrdersTruncated,false);
    for(const b of r.blockedOrders){assert.equal(b.kind,'stock_blocked');assert.ok(b.orderNo);}
    if(path!=='callback')assert.equal(r.errors.filter((e:any)=>e.kind==='stock_blocked').length,2);
   }
  };
  expectBlocked(await run());
  const effects=async()=>Promise.all([f.db.select().from(stockMoves),f.db.select().from(customerPayments),f.db.select().from(tasks),f.db.select().from(webNotifications)]);
  const before=await effects(),reads=calls;
  expectBlocked(await run());assert.equal(calls,reads,'normal terminal replay does not query the carrier');
  expectBlocked(await run(true));assert.deepEqual(await effects(),before);
  resetGhnSyncThrottle();
  const cached=async()=>(await f.call('/pos/ghn/sync',f.mgr,'POST',{})).data;
  assert.equal((await cached()).ok,false);
  await f.db.update(webStoreOrders).set({lines:JSON.stringify([{sku:'00123',quantity:1}])});
  for(const r of await run()){assert.equal(r.ok,true);assert.deepEqual(r.blockedOrders,[]);}
  const fresh=await cached();assert.equal(fresh.cached,true);assert.equal(fresh.ok,true);assert.deepEqual(fresh.errors,[]);
  const repaired=await effects();
  assert.equal(repaired[0].length,before[0].length+2);
  assert.deepEqual(repaired.slice(1),before.slice(1));
  await run();assert.deepEqual(await effects(),repaired);
 });
}

test('queued and paged status distinguish failed lookups from bounded outstanding blocks',async()=>{
 const f=await fixture();
 await f.db.update(webStoreOrders).set({stockStatus:'blocked',stockNote:'Fixture thiếu dòng kho'});
 f.env.durableSyncJobs=true;
 const queued=async()=>(await f.call('/pos/ghn/sync',f.mgr,'POST',{})).data;
 const first=await queued();
 assert.equal(first.queued,true);assert.equal(first.ok,false);assert.equal(first.blockedOrders.length,2);
 f.env.ghnFetch=async()=>Response.json({message:'Fixture lookup error'},{status:400});
 const step=await syncPosGhnPage(f.env,{phase:1});
 const errors=step.result.errors as {kind:string;code:string}[];
 assert.deepEqual(errors.filter(x=>x.kind==='attempt_error').map(x=>x.code),['GYMR68EC']);
 assert.equal(errors.filter(x=>x.kind==='stock_blocked').length,2);
 const [sample]=await f.db.select().from(webStoreOrders).where(eq(webStoreOrders.id,'web-lock'));
 await f.db.insert(webStoreOrders).values(Array.from({length:19},(_,i)=>({...sample!,id:'extra-'+i,externalId:'extra-'+i,orderNo:'EX'+i,ghnOrderCode:'EX'+i})));
 const bounded=await queued();assert.equal(bounded.blockedOrders.length,20);assert.equal(bounded.blockedOrdersTruncated,true);
 assert.equal((await f.db.select().from(stockMoves)).filter(m=>m.refType==='web_order').length,0);
});

test('POS GHN uses the order-list register scope before limits, polling and queue results',async()=>{
 const f=await fixture();
 const {employees}=await import('../../src/modules/staff/schema.ts');
 const {syncJobs}=await import('../../src/core/db/schema.ts');
 const ml=await f.call('/pos/registers',f.mgr,'POST',{name:'Quầy Minh Long',warehouseId:'pos-wh',pricePolicyId:'retail-vat',secondPricePolicyId:'retail',taxRate:8});
 assert.equal(ml.status,200);
 await f.db.update(employees).set({positionId:'sales-ml'}).where(eq(employees.id,'cashier2'));
 await f.db.update(webStoreOrders).set({registerId:ml.data.id}).where(eq(webStoreOrders.source,'minhlong'));
 const lookedUp:string[]=[];
 f.env.ghnFetch=async(_url,init)=>{
  lookedUp.push(JSON.parse(String(init?.body)).order_code);
  return Response.json({message:'Fixture lookup failed'},{status:400});
 };
 resetGhnSyncThrottle();
 for(const [cookie,code] of [[f.emp,'GYMR68EC'],[f.other,'MLTEST']] as const){
  const r=await f.call('/pos/ghn/sync',cookie,'POST',{});
  assert.equal(r.data.checked,1);assert.equal(r.data.updated,0);
  assert.deepEqual(r.data.errors.map((e:any)=>e.code),[code]);
  assert.deepEqual(lookedUp.splice(0),[code]);
 }
 await f.db.update(webStoreOrders).set({stockStatus:'blocked',ghnStatus:'delivered',status:'completed',lines:'[]'});
 const [sample]=await f.db.select().from(webStoreOrders).where(eq(webStoreOrders.source,'minhlong'));
 await f.db.insert(webStoreOrders).values(Array.from({length:21},(_,i)=>({...sample!,id:'aaa-'+i,externalId:'foreign-'+i,ghnOrderCode:'ML-'+i})));
 const sync=async(cookie:string)=>f.call('/pos/ghn/sync',cookie,'POST',{});
 resetGhnSyncThrottle();
 for(const durable of [false,true]){
  f.env.durableSyncJobs=durable;
  const manager=await sync(f.mgr);assert.equal(manager.data.blockedOrdersTruncated,true);
  const lock=await sync(f.emp);assert.deepEqual(lock.data.errors.map((e:any)=>e.code),['GYMR68EC']);
  assert.equal(lock.data.blockedOrdersTruncated,false);assert.equal(lock.data.cached,false);
  const other=await sync(f.other);assert.equal(other.data.blockedOrdersTruncated,true);
  assert.ok(other.data.errors.every((e:any)=>e.source==='minhlong'));
  assert.equal((await sync(f.ncc)).status,403);
  if(durable){
   await f.db.update(syncJobs).set({result:JSON.stringify({checked:999,errors:[{code:'foreign-job-result'}]})});
   const repeated=await sync(f.emp);assert.equal(repeated.data.checked,0);
   assert.deepEqual(repeated.data.errors.map((e:any)=>e.code),['GYMR68EC']);
   const jobs=await f.db.select().from(syncJobs);
   const job=jobs.find(j=>JSON.parse(j.state).registerIds?.length===1 && JSON.parse(j.state).registerIds[0]===f.registerId);
   assert.ok(job);
   const page=await syncPosGhnPage(f.env,{...JSON.parse(job.state),phase:3});
   assert.deepEqual((page.result.errors as {code:string}[]).map(e=>e.code),['GYMR68EC']);
  }else assert.equal((await sync(f.emp)).data.cached,true);
 }
});
