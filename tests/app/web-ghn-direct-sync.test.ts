import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setup} from '../helpers/pos-fixture.ts';
import {webStoreOrders} from '../../src/modules/sales/pos-schema.ts';
import {stockBalances,stockMoves} from '../../src/modules/inventory/schema.ts';
import {syncPosLockGhn} from '../../src/modules/sales/api/pos-ghn-sync.ts';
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
