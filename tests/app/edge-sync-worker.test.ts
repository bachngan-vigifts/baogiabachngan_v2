import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq,inArray,like} from 'drizzle-orm';
import {setup} from '../helpers/pos-fixture.ts';
import {sourceAssignmentFixture} from '../helpers/warehouse-source-assignment-fixture.ts';
import {syncJobs} from '../../src/core/db/schema.ts';
import {products,productPrices,productStock,warehouses} from '../../src/modules/catalog/schema.ts';
import {webStoreOrders} from '../../src/modules/sales/pos-schema.ts';
import {stockMoves} from '../../src/modules/inventory/schema.ts';
import {sapoHealthMonitorState,sapoInventoryDocs} from '../../src/modules/integrations/schema.ts';
import {createAppRouter} from '../../src/app/router.ts';
import {tasks} from '../../src/modules/tasks/schema.ts';
import {packingSlips} from '../../src/modules/sales/schema.ts';
import {RULES} from '../../src/modules/tasks/api/auto-tasks.ts';
const secret='test-sync-job-token-at-least-32-characters';
async function tick(f:{router:ReturnType<typeof createAppRouter>;env:object}) {
 const r=await f.router.handle(new Request('https://trial.test/api/staff/integrations/sync-jobs/tick',{method:'POST',headers:{authorization:'Bearer '+secret,'content-type':'application/json'},body:'{}'}),f.env as never);
 assert.equal(r.status,200);return await r.json();
}

test('Sapo request queues only; bounded pages checkpoint, survive a router restart and resume failed reads',async()=>{
 const f=await setup();Object.assign(f.env,{durableSyncJobs:true,sapoSyncToken:secret});
 await f.db.insert(warehouses).values({id:'sync-wh',name:'Kho đồng bộ thử'});
 const all=Array.from({length:101},(_,i)=>({id:10000+i,name:'Sản phẩm thử '+i,variants:[{sku:'SYNC'+i,price:100000,inventories:[{location_name:'Kho đồng bộ thử',available:i}]}]}));
 const requests:URL[]=[];let failPage2=false;
 f.env.sapoFetch=(async url=>{const u=new URL(String(url));requests.push(u);const key=u.pathname.split('/').pop()!.replace('.json',''),page=Number(u.searchParams.get('page')||1),size=Number(u.searchParams.get('limit')||250);
  if(key==='products'&&page===2&&failPage2)return new Response('',{status:503});
  const rows=key==='products'?all:key==='locations'?[{id:1,name:'Kho đồng bộ thử'}]:[];
  return Response.json({[key]:rows.slice((page-1)*size,page*size),metadata:{total:rows.length}});
 }) as typeof fetch;
 assert.equal((await f.call('/admin/sapo-session',f.mgr,'POST',{cookie:'_admin_session_id=test'})).status,200);
 requests.length=0;
 const queued=await f.call('/admin/sapo-pull',f.mgr,'POST',{});assert.equal(queued.data.queued,true);assert.equal(requests.length,0,'user request performs no remote sync');
 // Staff, customers, then products page 1.
 for(let i=0;i<3;i++)await tick(f);
 const [partial]=await f.db.select().from(sapoHealthMonitorState).where(eq(sapoHealthMonitorState.id,'pull'));
 assert.equal(JSON.parse(partial!.data).cursors.products.offset,50);assert.equal(JSON.parse(partial!.data).cursors.products.page,1,'legacy rollback overlaps the partial page rather than skipping rows');
 assert.equal((await f.db.select().from(products).where(like(products.sku,'SYNC%'))).length,50);
 const before=(await f.db.select().from(syncJobs).where(eq(syncJobs.key,'sapo')))[0]!.state;
 await f.call('/admin/sapo-pull',f.mgr,'POST',{});assert.equal((await f.db.select().from(syncJobs).where(eq(syncJobs.key,'sapo')))[0]!.state,before);
 failPage2=true;assert.equal((await tick(f)).failed,true);
 assert.equal((await f.db.select().from(products).where(like(products.sku,'SYNC%'))).length,50);
 failPage2=false;await f.db.update(syncJobs).set({availableAt:'1970-01-01T00:00:00.000Z'}).where(eq(syncJobs.key,'sapo'));
 f.router=createAppRouter(); // Persisted state, not module memory, drives continuation.
 for(let i=0;i<25;i++){await tick(f);if((await f.db.select().from(syncJobs).where(eq(syncJobs.key,'sapo')))[0]!.status==='completed')break;}
 const [job]=await f.db.select().from(syncJobs).where(eq(syncJobs.key,'sapo'));assert.equal(job!.status,'completed');
 assert.equal((await f.db.select().from(products).where(like(products.sku,'SYNC%'))).length,101);
 assert.equal((await f.db.select().from(productStock).where(eq(productStock.warehouseId,'sync-wh'))).length,101);
 assert(requests.filter(u=>u.pathname.endsWith('/products.json')).every(u=>u.searchParams.get('limit')==='50'));
 const status=await f.call('/admin/sapo-sync',f.mgr);assert.equal(status.data.pull.job.status,'completed');
 await f.call('/admin/sapo-pull',f.mgr,'POST',{});await f.db.update(syncJobs).set({state:JSON.stringify({phase:3,phaseSteps:29})}).where(eq(syncJobs.key,'sapo'));
 await f.db.update(sapoHealthMonitorState).set({data:JSON.stringify({cursors:{stock:{page:1,offset:0}}})}).where(eq(sapoHealthMonitorState.id,'pull'));
 await tick(f);assert.equal(JSON.parse((await f.db.select().from(syncJobs).where(eq(syncJobs.key,'sapo')))[0]!.state).phase,4,'stock quota yields to the next kind without losing its rotating cursor');
 assert.equal(JSON.parse((await f.db.select().from(sapoHealthMonitorState).where(eq(sapoHealthMonitorState.id,'pull')))[0]!.data).cursors.stock.offset,50);
});

test('GHN queue checks one waybill per step, advances unchanged/failed rows and preserves stock idempotency',async()=>{
 const f=await setup();Object.assign(f.env,{durableSyncJobs:true,sapoSyncToken:secret,ghnToken:'test-only',ghnMlToken:'test-only',ghnMlShopId:'885001'});
 const ml=await f.call('/pos/registers',f.mgr,'POST',{name:'Quầy Minh Long',warehouseId:'pos-wh',pricePolicyId:'retail-vat',secondPricePolicyId:'retail',taxRate:8});
 assert.equal(ml.status,200);
 await f.db.insert(webStoreOrders).values(['a','b','c'].map((id,i)=>({id:'queued-web-'+id,source:i===2?'minhlong':'lock',externalId:id,orderNo:id,registerId:i===2?ml.data.id:f.registerId,status:'processing',ghnOrderCode:id,ghnStatus:'ready_to_pick',lines:JSON.stringify([{sku:'00123',quantity:2}]),orderedAt:'2026-11-02T00:00:00Z',updatedAt:'2026-11-02T00:00:00Z'})));
 const calls:string[]=[];f.env.ghnFetch=(async(_url,init)=>{const code=JSON.parse(String(init?.body)).order_code;calls.push(code);return code==='b'?new Response('',{status:502}):Response.json({data:{is_partial_return:false,partial_return_code:'',status:code==='c'?'delivered':'ready_to_pick'}});}) as typeof fetch;
 assert.equal((await f.call('/pos/ghn/sync',f.mgr,'POST',{})).data.queued,true);assert.equal(calls.length,0);
 const [queued]=await f.db.select().from(syncJobs).where(eq(syncJobs.kind,'ghn'));
 assert.ok(queued);assert.notEqual(queued.key,'ghn');
 assert.deepEqual(JSON.parse(queued.state).registerIds,[f.registerId,ml.data.id].sort());
 for(let i=0;i<20;i++){const previous=calls.length;await tick(f);assert(calls.length-previous<=2,'one read plus at most one retry');if((await f.db.select().from(syncJobs).where(eq(syncJobs.key,queued.key)))[0]!.status==='completed')break;}
 assert.deepEqual(calls,['a','b','b','c']);
 const [job]=await f.db.select().from(syncJobs).where(eq(syncJobs.key,queued.key));assert.equal(job!.status,'completed');assert.equal(JSON.parse(job!.result).checked,3);
 assert.equal((await f.db.select().from(stockMoves).where(eq(stockMoves.refType,'web_order'))).length,1);
 await f.call('/pos/ghn/sync',f.mgr,'POST',{});for(let i=0;i<20;i++){await tick(f);if((await f.db.select().from(syncJobs).where(eq(syncJobs.key,queued.key)))[0]!.status==='completed')break;}
 assert.equal((await f.db.select().from(stockMoves).where(eq(stockMoves.refType,'web_order'))).length,1);
 const bad=await f.call('/integrations/sync-jobs/tick',f.emp,'POST',{});assert.equal(bad.status,401);
 assert.equal((await f.call('/admin/sync-jobs',f.emp)).status,403);
});

test('warehouse cursor scopes closure to one document; a failed rule never closes open tasks',async()=>{
 const f=await sourceAssignmentFixture();Object.assign(f.env,{durableSyncJobs:true,sapoSyncToken:secret});
 await f.db.insert(packingSlips).values({id:'source-slip-z',slipNo:'DG_QUEUED',orderId:'liq-order',status:'sent',source:'warehouse',createdBy:'emp',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
 const machine={router:createAppRouter(),env:f.env};
 const r=await machine.router.handle(new Request('https://trial.test/api/staff/integrations/warehouse-work/reconcile',{method:'POST',headers:{authorization:'Bearer '+secret,'content-type':'application/json'},body:'{}'}),f.env);assert.equal(r.status,200);
 await f.db.update(packingSlips).set({status:'cancelled'}).where(eq(packingSlips.id,'source-slip'));
 const original=RULES.packingSlips!;RULES.packingSlips=async()=>{throw Error('failed read');};
 try{assert.equal((await tick(machine)).failed,true);assert.notEqual((await f.db.select().from(tasks).where(eq(tasks.id,f.id)))[0]!.status,'done');}finally{RULES.packingSlips=original;}
 await f.db.update(syncJobs).set({availableAt:'1970-01-01T00:00:00.000Z'}).where(eq(syncJobs.key,'warehouse'));
 await tick(machine);assert.equal((await f.db.select().from(tasks).where(eq(tasks.id,f.id)))[0]!.status,'done');
 await tick(machine);assert.equal((await f.db.select().from(tasks).where(eq(tasks.autoKey,'slip:source-slip-z'))).length,1);
});

test('warehouse purchase phase visits only recent Sapo POs plus old POs that still own an open task',async()=>{
 const f=await sourceAssignmentFixture();Object.assign(f.env,{durableSyncJobs:true,sapoSyncToken:secret});
 const machine={router:createAppRouter(),env:f.env},now=new Date(),day=(n:number)=>new Date(now.getTime()-n*86_400_000).toISOString().slice(0,10),stamp=now.toISOString();
 await f.db.insert(sapoInventoryDocs).values([
  {id:'purchase_order:old-a',kind:'purchase_order',sapoId:'old-a',code:'PON-OLD-A',status:'active',createdOn:day(200),syncedAt:stamp},
  {id:'purchase_order:old-b',kind:'purchase_order',sapoId:'old-b',code:'PON-OLD-B',status:'active',createdOn:day(150),syncedAt:stamp},
  {id:'purchase_order:new-c',kind:'purchase_order',sapoId:'new-c',code:'PON-NEW-C',status:'active',createdOn:day(3),syncedAt:stamp},
 ]);
 await f.db.insert(tasks).values({id:'old-open',title:'Nhận hàng nhập PON-OLD-B',source:'purchase',sourceId:'purchase_order:old-b',autoKey:'purchase:purchase_order:old-b',assigneePosition:'warehouse',createdAt:stamp,updatedAt:stamp});
 await f.db.insert(syncJobs).values({key:'warehouse',kind:'warehouse',state:JSON.stringify({phase:4,after:'',checked:0}),availableAt:'1970-01-01T00:00:00.000Z',updatedAt:stamp});
 const seen:string[]=[];
 for(let i=0;i<10;i++){const [job]=await f.db.select().from(syncJobs).where(eq(syncJobs.key,'warehouse'));if(job!.status==='completed')break;const after=JSON.parse(job!.state).after;if(after&&!seen.includes(after))seen.push(after);await tick(machine);}
 const [job]=await f.db.select().from(syncJobs).where(eq(syncJobs.key,'warehouse'));assert.equal(job!.status,'completed');
 assert.deepEqual(seen.sort(),['purchase_order:new-c','purchase_order:old-b'],'old PO without an open task is never visited');
 assert.equal((await f.db.select().from(tasks).where(eq(tasks.id,'old-open')))[0]!.status,'done','old open task still closes');
 assert.equal((await f.db.select().from(tasks).where(eq(tasks.autoKey,'purchase:purchase_order:new-c'))).length,1);
});

test('tick clears the cron launch marker so the next launch is not held back',async()=>{
 const f=await setup();Object.assign(f.env,{durableSyncJobs:true,sapoSyncToken:secret});
 await f.db.insert(syncJobs).values({key:'__dispatcher',kind:'__dispatcher',status:'idle',state:JSON.stringify({launchedAt:new Date().toISOString()}),availableAt:'1970-01-01T00:00:00.000Z',updatedAt:'1970-01-01T00:00:00.000Z'});
 assert.equal((await tick({router:createAppRouter(),env:f.env})).worked,false);
 assert.equal((await f.db.select().from(syncJobs).where(eq(syncJobs.key,'__dispatcher')))[0]!.state,'{}');
});

test('60-day boundary: a PO just past 60 days that still owns an open task is closed; a 59-day open PO keeps its task',async()=>{
 const f=await sourceAssignmentFixture();Object.assign(f.env,{durableSyncJobs:true,sapoSyncToken:secret});
 const machine={router:createAppRouter(),env:f.env},now=new Date(),day=(n:number)=>new Date(now.getTime()-n*86_400_000).toISOString().slice(0,10),stamp=now.toISOString();
 await f.db.insert(sapoInventoryDocs).values([
  {id:'purchase_order:d61',kind:'purchase_order',sapoId:'d61',code:'PON-D61',status:'active',createdOn:day(61),syncedAt:stamp},
  {id:'purchase_order:d59',kind:'purchase_order',sapoId:'d59',code:'PON-D59',status:'active',createdOn:day(59),syncedAt:stamp},
 ]);
 await f.db.insert(tasks).values([
  {id:'t61',title:'Nhận hàng nhập PON-D61',source:'purchase',sourceId:'purchase_order:d61',autoKey:'purchase:purchase_order:d61',assigneePosition:'warehouse',createdAt:stamp,updatedAt:stamp},
  {id:'t59',title:'Nhận hàng nhập PON-D59',source:'purchase',sourceId:'purchase_order:d59',autoKey:'purchase:purchase_order:d59',assigneePosition:'warehouse',createdAt:stamp,updatedAt:stamp},
 ]);
 await f.db.insert(syncJobs).values({key:'warehouse',kind:'warehouse',state:JSON.stringify({phase:4,after:'',checked:0}),availableAt:'1970-01-01T00:00:00.000Z',updatedAt:stamp});
 for(let i=0;i<10;i++){if((await f.db.select().from(syncJobs).where(eq(syncJobs.key,'warehouse')))[0]!.status==='completed')break;await tick(machine);}
 const status=async(id:string)=>(await f.db.select().from(tasks).where(eq(tasks.id,id)))[0]!.status;
 assert.equal(await status('t61'),'done','open task on a PO older than 60 days is still visited and closed');
 assert.notEqual(await status('t59'),'done','PO inside the 60-day window keeps its open task');
});

test('a failed step releases the launch marker and lease, retries after back-off without overlap, and never sticks in running',async()=>{
 const f=await sourceAssignmentFixture();Object.assign(f.env,{durableSyncJobs:true,sapoSyncToken:secret});
 const machine={router:createAppRouter(),env:f.env},stamp=new Date().toISOString();
 await f.db.insert(sapoInventoryDocs).values({id:'purchase_order:x',kind:'purchase_order',sapoId:'x',code:'PON-X',status:'active',createdOn:stamp.slice(0,10),syncedAt:stamp});
 await f.db.insert(syncJobs).values([{key:'warehouse',kind:'warehouse',state:JSON.stringify({phase:4,after:'',checked:0}),availableAt:'1970-01-01T00:00:00.000Z',updatedAt:stamp},
  {key:'__dispatcher',kind:'__dispatcher',status:'idle',state:JSON.stringify({launchedAt:stamp}),availableAt:'1970-01-01T00:00:00.000Z',updatedAt:'1970-01-01T00:00:00.000Z'}]);
 const original=RULES.purchaseReceive!;let calls=0;
 RULES.purchaseReceive=async()=>{calls++;throw Error('timeout');};
 try{
  const r=await tick(machine);assert.equal(r.failed,true);
  const read=async(key:string)=>(await f.db.select().from(syncJobs).where(eq(syncJobs.key,key)))[0]!;
  const d=await read('__dispatcher');assert.equal(d.state,'{}','launch marker cleared even when the step throws');assert.equal(d.leaseUntil,'1970-01-01T00:00:00.000Z');assert.equal(d.token,null);
  const w=await read('warehouse');assert.equal(w.status,'queued','never left in running');assert.equal(w.token,null);assert.equal(JSON.parse(w.state).after,'','cursor kept for the retry');
  assert(Date.parse(w.availableAt)-Date.now()>=25_000,'retry waits for back-off');
  assert.equal((await tick(machine)).worked,false,'no immediate duplicate retry');assert.equal(calls,1);
  await f.db.update(syncJobs).set({availableAt:'1970-01-01T00:00:00.000Z'}).where(eq(syncJobs.key,'warehouse'));
 }finally{RULES.purchaseReceive=original;}
 for(let i=0;i<10;i++){if((await f.db.select().from(syncJobs).where(eq(syncJobs.key,'warehouse')))[0]!.status==='completed')break;await tick(machine);}
 const [w]=await f.db.select().from(syncJobs).where(eq(syncJobs.key,'warehouse'));assert.equal(w!.status,'completed','queue drains after the retry');assert.equal(w!.attempts,0);
 assert.equal((await f.db.select().from(tasks).where(eq(tasks.autoKey,'purchase:purchase_order:x'))).length,1);
});
