import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq,sql} from 'drizzle-orm';
import {setupWarehouseOps,makeCrm} from '../helpers/warehouse-approval-fixture.ts';
import {deliveries} from '../../src/modules/sales/schema.ts';
import {deliveryTrips,deliveryTripBookings,deliveryTripBookingIntents} from '../../src/modules/sales/trip-schema.ts';
import {webNotifications} from '../../src/modules/notifications/schema.ts';

async function fixture() {
 const f=await setupWarehouseOps();f.env.nowSec=()=>Date.parse('2026-10-27T03:00:00Z')/1000;
 let sends=0,mode='ok',status='ASSIGNING_DRIVER';let gate:(()=>Promise<void>)|undefined,orderGate:(()=>Promise<void>)|undefined;
 f.env.geoFetch=(async()=>{throw Error('Public geocoding is forbidden in fixture');}) as typeof fetch;
 f.env.lalamove={apiKey:'fake-intent',apiSecret:'fake',env:'sandbox',geoFetch:f.env.geoFetch,sleep:async()=>{},fetch:(async(url:string,init:RequestInit)=>{
  const path=new URL(url).pathname,body=init.body?JSON.parse(String(init.body)).data:null;
  if(path==='/v3/cities')return Response.json({data:[{locode:'VN SGN',services:[{key:'VAN',specialRequests:[]}]}]});
  if(path==='/v3/quotations'){if(gate)await gate();return Response.json({data:{quotationId:'Q',priceBreakdown:{total:'100000',currency:'VND'},stops:body.stops.map((s:any,i:number)=>({...s,stopId:'S'+i}))}});}
  if(path==='/v3/orders'&&init.method==='POST'){sends++;if(orderGate)await orderGate();if(mode==='reject')return Response.json({message:'ERR_INSUFFICIENT_CREDIT'},{status:402});if(mode==='unknown')throw Error('lost response');return Response.json({data:{orderId:'FAKE-'+sends,status,priceBreakdown:{total:'100000'},shareLink:'https://example.invalid/fake'}});}
  if(path.startsWith('/v3/orders/'))return Response.json({data:{orderId:path.split('/').at(-1),status,priceBreakdown:{total:'100000'}}});
  throw Error('Unexpected fake request '+path);
 }) as typeof fetch};
 const make=async(key:string)=>{
  const d=await makeCrm(f,key);const r=await f.call('/deliveries',f.emp,'POST',{orderId:d.order.id,plannedDate:'2026-10-28',address:'Điểm giả '+key,receiverName:'Khách giả',receiverPhone:'0901234567',lines:[{orderLineId:d.lines[0].id,qty:2}]});assert.equal(r.status,201,JSON.stringify(r.data));
  const plan={planDate:'2026-10-27',partner:'Lalamove',vehicle:'VAN',cost:100000,note:'',driverName:'',driverPhone:'',stops:[{kind:'delivery',refId:r.data.id}]};
  const body={expectedEnv:f.env.lalamove!.env,expectedTotal:100000,pickupNow:true,serviceType:'VAN',start:'Kho giả',sender:{name:'Kho giả',phone:'0911111111'},points:{start:{lat:'10.77',lng:'106.70'},['delivery:'+r.data.id]:{lat:'10.78',lng:'106.71'}}};
  return {plan,body,deliveryId:r.data.id};
 };
 const snapshot=async()=>JSON.stringify({trips:await f.db.select().from(deliveryTrips),deliveries:await f.db.select().from(deliveries),notifications:await f.db.select().from(webNotifications)});
 return {...f,make,snapshot,sends:()=>sends,setMode:(m:string)=>mode=m,setStatus:(s:string)=>status=s,setGate:(g?:()=>Promise<void>)=>gate=g,setOrderGate:(g?:()=>Promise<void>)=>orderGate=g};
}

test('sandbox success/rejection/unknown and completion never write real trips, fees, dates or notices',async()=>{
 const f=await fixture();
 for(const mode of ['ok','reject','unknown']){
  const x=await f.make('SANDBOX_'+mode),before=await f.snapshot();f.setMode(mode);const operationId=crypto.randomUUID();
  const prepared=await f.call('/delivery-trips/lalamove/intents',f.sa,'POST',{operationId,expectedEnv:'sandbox',plan:x.plan});assert.equal(prepared.status,201,JSON.stringify(prepared.data));
  const repeated=await f.call('/delivery-trips/lalamove/intents',f.sa,'POST',{operationId,expectedEnv:'sandbox',plan:x.plan});assert.equal(repeated.data.id,operationId);
  const url='/delivery-trips/lalamove/intents/'+operationId;
  const result=await f.call(url+'/book',f.sa,'POST',x.body);assert.equal(result.status,mode==='ok'?201:409,JSON.stringify(result.data));
  const sent=f.sends();await f.call(url+'/book',f.sa,'POST',x.body);assert.equal(f.sends(),sent,'replay cannot place another vehicle');
  f.setStatus('COMPLETED');await f.call(url+'/refresh',f.sa,'POST',{});f.setStatus('ASSIGNING_DRIVER');
  assert.equal(await f.snapshot(),before,'sandbox must not change operational rows or notify');
  assert.equal((await f.db.select().from(deliveryTripBookings)).length,0);
 }
});

test('confirmed production request applies once; rejection/unknown retain no trip or fees; pending refs remain reserved',async()=>{
 const f=await fixture();f.env.lalamove!.env='production';
 for(const mode of ['reject','unknown','ok']){
  f.setMode(mode);const x=await f.make('PROD_'+mode),before=await f.snapshot(),operationId=crypto.randomUUID();
  assert.equal((await f.call('/delivery-trips/lalamove/intents',f.sa,'POST',{operationId,expectedEnv:'production',plan:x.plan})).status,201);
  const url='/delivery-trips/lalamove/intents/'+operationId;
  const result=await f.call(url+'/book',f.sa,'POST',x.body);
  if(mode==='ok'){
   assert.equal(result.status,201,JSON.stringify(result.data));assert.ok(result.data.tripId);
   const [d]=await f.db.select().from(deliveries).where(eq(deliveries.id,x.deliveryId));assert.equal(d!.plannedDate,'2026-10-27');assert.equal(d!.shippingFee,100000);
   const after=await f.snapshot(),sent=f.sends();assert.equal((await f.call(url+'/book',f.sa,'POST',x.body)).status,200);assert.equal(f.sends(),sent);assert.equal(await f.snapshot(),after,'retry cannot apply fees/dates/notifications twice');
  }else{
   assert.equal(result.status,409);assert.equal(await f.snapshot(),before);
   if(mode==='unknown'){
    assert.equal((await f.call('/delivery-trips',f.sa,'POST',x.plan)).status,409,'uncertain provider result keeps refs reserved');
    const [i]=await f.db.select().from(deliveryTripBookingIntents).where(eq(deliveryTripBookingIntents.id,operationId));
    await f.db.insert(deliveryTripBookingIntents).values(Array.from({length:101},()=>({...i!,id:crypto.randomUUID(),state:'prepared',createdAt:'2099-01-01'})));
    const listed=await f.call('/delivery-trips/lalamove/intents',f.sa);
    assert.equal(listed.status,200);assert.ok(listed.data.intents.some((r:any)=>r.id===operationId&&r.quotationId==='Q'),'unresolved request must stay visible beyond recent-100 limit');
   }
  }
 }
});

test('trip cancel / revision update while provider quote is waiting wins before booking reservation',async()=>{
 const f=await fixture();f.env.lalamove!.env='production';
 for(const mutation of ['cancel','edit','stops']){
  const x=await f.make('RACE_'+mutation);
  const replacement=mutation==='stops'?await f.make('REPLACEMENT'):null;
  const created=await f.call('/delivery-trips',f.sa,'POST',x.plan);assert.equal(created.status,201);
  let release!:()=>void,entered!:()=>void;const started=new Promise<void>(r=>entered=r),hold=new Promise<void>(r=>release=r);
  f.setGate(async()=>{entered();await hold;});
  const pending=f.call('/delivery-trips/'+created.data.id+'/lalamove/book',f.sa,'POST',x.body);await started;
  const changed=mutation==='cancel'?await f.call('/delivery-trips/'+created.data.id+'/status',f.sa,'POST',{status:'cancelled',reason:'Fixture'}):await f.call('/delivery-trips/'+created.data.id,f.sa,'PUT',{...x.plan,revision:1,note:'new revision',stops:replacement?.plan.stops||x.plan.stops});
  assert.equal(changed.status,200,JSON.stringify(changed.data));release();assert.equal((await pending).status,409);assert.equal(f.sends(),0);f.setGate();
 }
});

test('legacy sandbox completion cannot finish a real trip; saved-trip sandbox booking and tip are blocked at API',async()=>{
 const f=await fixture(),x=await f.make('LEGACY_SANDBOX');
 const created=await f.call('/delivery-trips',f.sa,'POST',x.plan);assert.equal(created.status,201);
 await f.db.insert(deliveryTripBookings).values({id:'legacy',tripId:created.data.id,env:'sandbox',orderId:'FAKE-LEGACY',serviceType:'VAN',status:'ASSIGNING_DRIVER',createdBy:'ops-admin',createdAt:'2026-10-27',updatedAt:'2026-10-27'});
 await f.db.insert(deliveryTripBookings).values({id:'production-slot',tripId:created.data.id,env:'production',orderId:'PROD-SLOT',serviceType:'VAN',status:'ASSIGNING_DRIVER',createdBy:'ops-admin',createdAt:'2026-10-28',updatedAt:'2026-10-28'});
 const before=await f.snapshot();f.setStatus('COMPLETED');
 assert.equal((await f.call('/delivery-trips/'+created.data.id+'/lalamove/refresh',f.sa,'POST',{})).status,200);
 assert.equal(await f.snapshot(),before);
 assert.equal((await f.call('/delivery-trips/'+created.data.id+'/lalamove/book',f.sa,'POST',x.body)).status,409);
 for(let n=0;n<2;n++)assert.equal((await f.call('/delivery-trips/'+created.data.id+'/lalamove/tip',f.sa,'POST',{amount:20000})).status,409);
 assert.equal(f.sends(),0);
});


test('real PostgreSQL: reservation waits for the shared edit lock and revalidates after commit',{skip:!process.env.TEST_PG_URL},async()=>{
 const f=await fixture();f.env.lalamove!.env='production';const x=await f.make('PG_LOCK');
 const created=await f.call('/delivery-trips',f.sa,'POST',x.plan);assert.equal(created.status,201);
 let locked!:()=>void,release!:()=>void;const entered=new Promise<void>(r=>locked=r),hold=new Promise<void>(r=>release=r);
 const edit=f.db.transaction(async tx=>{
  await tx.execute(sql`select pg_advisory_xact_lock(681304271)`);
  await tx.select().from(deliveryTrips).where(eq(deliveryTrips.id,created.data.id)).for('update');locked();await hold;
  await tx.update(deliveryTrips).set({revision:2,note:'committed while booking waited'}).where(eq(deliveryTrips.id,created.data.id));
 });await entered;
 const booking=f.call('/delivery-trips/'+created.data.id+'/lalamove/book',f.sa,'POST',x.body);
 let waiting=false;
 try { for(let n=0;n<100;n++){
  const r=await f.client.query<{n:number}>("select count(*)::integer n from pg_stat_activity where datname=current_database() and wait_event_type='Lock'");
  if(r.rows[0]!.n>0){waiting=true;break;}await new Promise(r=>setTimeout(r,20));
 } assert.ok(waiting,'independent booking connection must wait on shared planning lock'); }
 finally{release();await edit;}
 assert.equal((await booking).status,409);assert.equal(f.sends(),0);
});


test('confirmation after source edit is retained for reconciliation without partial fees or a second order',async()=>{
 const f=await fixture();f.env.lalamove!.env='production';const x=await f.make('SOURCE_CHANGED'),operationId=crypto.randomUUID();
 assert.equal((await f.call('/delivery-trips/lalamove/intents',f.sa,'POST',{operationId,expectedEnv:'production',plan:x.plan})).status,201);
 let release!:()=>void,entered!:()=>void;const started=new Promise<void>(r=>entered=r),hold=new Promise<void>(r=>release=r);
 f.setOrderGate(async()=>{entered();await hold;});
 const path='/delivery-trips/lalamove/intents/'+operationId;
 const pending=f.call(path+'/book',f.sa,'POST',x.body);await started;
 await f.db.update(deliveries).set({address:'Địa chỉ giả đã đổi'}).where(eq(deliveries.id,x.deliveryId));
 const before=await f.snapshot();release();assert.equal((await pending).status,409);assert.equal(await f.snapshot(),before);
 const [i]=await f.db.select().from(deliveryTripBookingIntents).where(eq(deliveryTripBookingIntents.id,operationId));assert.equal(i!.state,'confirmed');assert.ok(JSON.parse(i!.result).booking.orderId);
 assert.equal((await f.call(path+'/book',f.sa,'POST',x.body)).status,409);assert.equal(f.sends(),1);assert.equal(await f.snapshot(),before);
});
