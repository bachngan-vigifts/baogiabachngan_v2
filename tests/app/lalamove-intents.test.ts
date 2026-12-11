import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq,sql} from 'drizzle-orm';
import {setupWarehouseOps,makeCrm} from '../helpers/warehouse-approval-fixture.ts';
import {deliveries} from '../../src/modules/sales/schema.ts';
import {deliveryTrips,deliveryTripBookings,deliveryTripBookingIntents} from '../../src/modules/sales/trip-schema.ts';
import {webNotifications} from '../../src/modules/notifications/schema.ts';

async function fixture() {
 const f=await setupWarehouseOps();f.env.nowSec=()=>Date.parse('2026-10-27T03:00:00Z')/1000;
 let sends=0,mode='ok',status='ASSIGNING_DRIVER';let gate:(()=>Promise<void>)|undefined,orderGate:(()=>Promise<void>)|undefined,getGate:(()=>Promise<void>)|undefined;
 f.env.geoFetch=(async()=>{throw Error('Public geocoding is forbidden in fixture');}) as typeof fetch;
 f.env.lalamove={apiKey:'fake-intent',apiSecret:'fake',env:'sandbox',geoFetch:f.env.geoFetch,sleep:async()=>{},fetch:(async(url:string,init:RequestInit)=>{
  const path=new URL(url).pathname,body=init.body?JSON.parse(String(init.body)).data:null;
  if(path==='/v3/cities')return Response.json({data:[{locode:'VN SGN',services:[{key:'VAN',specialRequests:[]}]}]});
  if(path==='/v3/quotations'){if(gate)await gate();return Response.json({data:{quotationId:'Q',priceBreakdown:{total:'100000',currency:'VND'},stops:body.stops.map((s:any,i:number)=>({...s,stopId:'S'+i}))}});}
  if(path==='/v3/orders'&&init.method==='POST'){sends++;if(orderGate)await orderGate();if(mode==='reject')return Response.json({message:'ERR_INSUFFICIENT_CREDIT'},{status:402});if(mode==='unknown')throw Error('lost response');return Response.json({data:{orderId:mode==='missing-id'?'':'FAKE-'+sends,status,priceBreakdown:{total:'100000'},shareLink:'https://example.invalid/fake'}});}
  if(path.startsWith('/v3/orders/')){const observed=status;if(getGate)await getGate();return Response.json({data:{orderId:path.split('/').at(-1),status:observed,priceBreakdown:{total:'100000'}}});}
  throw Error('Unexpected fake request '+path);
 }) as typeof fetch};
 const make=async(key:string)=>{
  const d=await makeCrm(f,key);const r=await f.call('/deliveries',f.emp,'POST',{orderId:d.order.id,plannedDate:'2026-10-28',address:'Điểm giả '+key,receiverName:'Khách giả',receiverPhone:'0901234567',lines:[{orderLineId:d.lines[0].id,qty:2}]});assert.equal(r.status,201,JSON.stringify(r.data));
  const plan={planDate:'2026-10-27',partner:'Lalamove',vehicle:'VAN',cost:100000,note:'',driverName:'',driverPhone:'',stops:[{kind:'delivery',refId:r.data.id}]};
  const body={expectedEnv:f.env.lalamove!.env,expectedTotal:100000,pickupNow:true,serviceType:'VAN',start:'Kho giả',sender:{name:'Kho giả',phone:'0911111111'},points:{start:{lat:'10.77',lng:'106.70'},['delivery:'+r.data.id]:{lat:'10.78',lng:'106.71'}}};
  return {plan,body,deliveryId:r.data.id};
 };
 const snapshot=async()=>JSON.stringify({trips:await f.db.select().from(deliveryTrips),deliveries:await f.db.select().from(deliveries),notifications:await f.db.select().from(webNotifications)});
 return {...f,make,snapshot,sends:()=>sends,setMode:(m:string)=>mode=m,setStatus:(s:string)=>status=s,setGate:(g?:()=>Promise<void>)=>gate=g,setOrderGate:(g?:()=>Promise<void>)=>orderGate=g,setGetGate:(g?:()=>Promise<void>)=>getGate=g};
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


const latch=()=>{let enter!:()=>void,release!:()=>void;const started=new Promise<void>(r=>enter=r),wait=new Promise<void>(r=>release=r);return {started,release,gate:async()=>{enter();await wait;}};};
async function deferredConfirmed(f:Awaited<ReturnType<typeof fixture>>,key:string){
 const x=await f.make(key),operationId=crypto.randomUUID();
 assert.equal((await f.call('/delivery-trips/lalamove/intents',f.sa,'POST',{operationId,expectedEnv:'production',plan:x.plan})).status,201);
 const path='/delivery-trips/lalamove/intents/'+operationId,hold=latch();f.setOrderGate(hold.gate);
 const request=f.call(path+'/book',f.sa,'POST',x.body);await hold.started;
 await f.db.update(deliveries).set({address:'Địa chỉ giả thay đổi'}).where(eq(deliveries.id,x.deliveryId));
 hold.release();assert.equal((await request).status,409);f.setOrderGate();
 await f.db.update(deliveries).set({address:'Điểm giả '+key}).where(eq(deliveries.id,x.deliveryId));
 return {...x,path,operationId};
}

test('terminal refresh prevents deferred confirmation materialization and replay for cancel/reject/expiry',async()=>{
 const f=await fixture();f.env.lalamove!.env='production';
 for(const terminal of ['CANCELED','REJECTED','EXPIRED']){
  f.setStatus('ASSIGNING_DRIVER');const x=await deferredConfirmed(f,'TERMINAL_'+terminal),before=await f.snapshot(),sends=f.sends();
  f.setStatus(terminal);const r=await f.call(x.path+'/refresh',f.sa,'POST',{});assert.equal(r.status,200);assert.equal(r.data.booking.status,terminal);
  for(let n=0;n<2;n++)assert.equal((await f.call(x.path+'/book',f.sa,'POST',x.body)).status,409);
  f.setStatus('ASSIGNING_DRIVER');assert.equal((await f.call(x.path+'/refresh',f.sa,'POST',{})).data.booking.status,terminal);
  const [i]=await f.db.select().from(deliveryTripBookingIntents).where(eq(deliveryTripBookingIntents.id,x.operationId));
  assert.equal(JSON.parse(i!.result).record.status,terminal);assert.equal(i!.state,'rejected');assert.equal(await f.snapshot(),before);assert.equal(f.sends(),sends);
 }
});

test('in-flight refresh blocks apply; late active response cannot overwrite terminal or resurrect a trip',async()=>{
 const f=await fixture();f.env.lalamove!.env='production';const x=await deferredConfirmed(f,'REFRESH_RACE'),before=await f.snapshot();
 const old=latch();f.setGetGate(old.gate);f.setStatus('ASSIGNING_DRIVER');const stale=f.call(x.path+'/refresh',f.sa,'POST',{});await old.started;
 assert.equal((await f.call(x.path+'/book',f.sa,'POST',x.body)).status,409,'apply waits for unresolved status lookup');
 f.setGetGate();f.setStatus('CANCELED');assert.equal((await f.call(x.path+'/refresh',f.sa,'POST',{})).data.booking.status,'CANCELED');
 old.release();assert.equal((await stale).data.booking.status,'CANCELED');
 assert.equal((await f.call(x.path+'/book',f.sa,'POST',x.body)).status,409);assert.equal(await f.snapshot(),before);assert.equal(f.sends(),1);
});

test('late terminal refresh preserves applied identity and fees; concurrent success replays apply only once',async()=>{
 const f=await fixture();f.env.lalamove!.env='production';const x=await deferredConfirmed(f,'APPLY_ONCE');
 const [a,b]=await Promise.all([f.call(x.path+'/book',f.sa,'POST',x.body),f.call(x.path+'/book',f.sa,'POST',x.body)]);
 assert.ok([200,201].includes(a.status),JSON.stringify(a.data));assert.ok([200,201].includes(b.status));assert.equal(a.data.tripId,b.data.tripId);
 const before=await f.snapshot();assert.equal((await f.db.select().from(deliveryTrips)).length,1);
 const late=latch();f.setStatus('CANCELED');f.setGetGate(late.gate);const cancel=f.call(x.path+'/refresh',f.sa,'POST',{});await late.started;
 f.setGetGate();f.setStatus('ON_GOING');await f.call(x.path+'/refresh',f.sa,'POST',{});
 late.release();const r=await cancel;assert.equal(r.data.state,'applied');assert.equal(r.data.tripId,a.data.tripId);assert.equal(r.data.booking.status,'CANCELED');
 const replay=await f.call(x.path+'/book',f.sa,'POST',x.body);assert.equal(replay.data.tripId,a.data.tripId);assert.equal(replay.data.booking.status,'CANCELED');assert.equal(await f.snapshot(),before);assert.equal(f.sends(),1);
});

test('accepted response without a verifiable ID stays unknown with tracing IDs and no retry placement',async()=>{
 const f=await fixture();f.env.lalamove!.env='production';f.setMode('missing-id');const x=await f.make('NO_PROVIDER_ID'),id=crypto.randomUUID(),before=await f.snapshot();
 await f.call('/delivery-trips/lalamove/intents',f.sa,'POST',{operationId:id,expectedEnv:'production',plan:x.plan});const path='/delivery-trips/lalamove/intents/'+id;
 assert.equal((await f.call(path+'/book',f.sa,'POST',x.body)).status,409);
 const lookup=await f.call(path+'/refresh',f.sa,'POST',{});assert.equal(lookup.data.state,'unknown');assert.equal(lookup.data.quotationId,'Q');assert.match(lookup.data.guidance,/Không đặt lại/);
 assert.equal((await f.call(path+'/book',f.sa,'POST',x.body)).status,409);assert.equal(f.sends(),1);assert.equal(await f.snapshot(),before);
});

test('real PostgreSQL: accepted order cannot be resent after local confirmation persistence fails',{skip:!process.env.TEST_PG_URL},async()=>{
 const f=await fixture();f.env.lalamove!.env='production';const x=await f.make('STORE_FAIL'),id=crypto.randomUUID(),before=await f.snapshot();
 await f.call('/delivery-trips/lalamove/intents',f.sa,'POST',{operationId:id,expectedEnv:'production',plan:x.plan});
 await f.client.exec(`CREATE FUNCTION fail_confirmation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.state='confirmed' THEN RAISE EXCEPTION 'fixture storage failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_confirmation BEFORE UPDATE ON delivery_trip_booking_intents FOR EACH ROW EXECUTE FUNCTION fail_confirmation();`);
 const path='/delivery-trips/lalamove/intents/'+id;const r=await f.call(path+'/book',f.sa,'POST',x.body);assert.equal(r.status,409);assert.match(JSON.stringify(r.data),/FAKE-1/);assert.match(JSON.stringify(r.data),/Không đặt lại/);
 await f.client.exec('DROP TRIGGER fail_confirmation ON delivery_trip_booking_intents; DROP FUNCTION fail_confirmation();');
 const lookup=await f.call(path+'/refresh',f.sa,'POST',{});assert.equal(lookup.data.state,'pending');assert.equal(lookup.data.quotationId,'Q');
 assert.equal((await f.call(path+'/book',f.sa,'POST',x.body)).status,409);assert.equal(f.sends(),1);assert.equal(await f.snapshot(),before);
});


test('failed status lookup stays closed until a verified refresh; success still applies once',async()=>{
 const f=await fixture();f.env.lalamove!.env='production';const x=await deferredConfirmed(f,'LOOKUP_FAIL'),before=await f.snapshot();
 const provider=f.env.lalamove!.fetch!;
 f.env.lalamove!.fetch=(async(url:string,init:RequestInit)=>new URL(url).pathname.startsWith('/v3/orders/')?Response.json({data:{orderId:'WRONG',status:'ASSIGNING_DRIVER'}}):provider(url,init)) as typeof fetch;
 assert.equal((await f.call(x.path+'/refresh',f.sa,'POST',{})).status,409);
 assert.equal((await f.call(x.path+'/book',f.sa,'POST',x.body)).status,409);assert.equal(await f.snapshot(),before);
 f.env.lalamove!.fetch=provider;assert.equal((await f.call(x.path+'/refresh',f.sa,'POST',{})).status,200);
 assert.equal((await f.call(x.path+'/book',f.sa,'POST',x.body)).status,201);
 const after=await f.snapshot();assert.equal((await f.call(x.path+'/book',f.sa,'POST',x.body)).status,200);assert.equal(await f.snapshot(),after);assert.equal(f.sends(),1);
});

// Every call uses its own transaction; TEST_PG_URL runs these against the real
// PostgreSQL pool, with provider promises held outside any transaction.
test('overlapping refreshes own separate barriers: later active reply cannot release earlier cancellation',async()=>{
 const f=await fixture();f.env.lalamove!.env='production';const x=await deferredConfirmed(f,'OWNER_CANCEL'),before=await f.snapshot();
 const a=latch();f.setStatus('CANCELED');f.setGetGate(a.gate);const first=f.call(x.path+'/refresh',f.sa,'POST',{});await a.started;
 f.setStatus('ON_GOING');f.setGetGate();assert.equal((await f.call(x.path+'/refresh',f.sa,'POST',{})).status,200);
 const [pending]=await f.db.select().from(deliveryTripBookingIntents).where(eq(deliveryTripBookingIntents.id,x.operationId));
 assert.equal(Object.keys(JSON.parse(pending!.result).refreshOwners).length,1);
 assert.equal((await f.call(x.path+'/book',f.sa,'POST',x.body)).status,409);assert.equal(await f.snapshot(),before);
 a.release();assert.equal((await first).data.booking.status,'CANCELED');
 assert.equal((await f.call(x.path+'/book',f.sa,'POST',x.body)).status,409);assert.equal(await f.snapshot(),before);assert.equal(f.sends(),1);
});

test('expired refresh owner remains fenced; late owner cannot clear a newer live owner; success applies once',async()=>{
 const f=await fixture();f.env.lalamove!.env='production';const x=await deferredConfirmed(f,'LEASE_FENCE'),before=await f.snapshot();
 const a=latch();f.setStatus('ASSIGNING_DRIVER');f.setGetGate(a.gate);const first=f.call(x.path+'/refresh',f.sa,'POST',{});await a.started;
 const clock=f.env.nowSec!();f.env.nowSec=()=>clock+61;
 f.setGetGate();f.setStatus('ON_GOING');assert.equal((await f.call(x.path+'/refresh',f.sa,'POST',{})).status,200);
 const [pending]=await f.db.select().from(deliveryTripBookingIntents).where(eq(deliveryTripBookingIntents.id,x.operationId));
 assert.deepEqual(Object.values(JSON.parse(pending!.result).refreshOwners).map((v:any)=>v.state),['uncertain']);
 assert.equal((await f.call(x.path+'/book',f.sa,'POST',x.body)).status,409);assert.equal(await f.snapshot(),before);
 const c=latch();f.setGetGate(c.gate);const third=f.call(x.path+'/refresh',f.sa,'POST',{});await c.started;
 a.release();assert.equal((await first).data.booking.status,'ON_GOING');
 assert.equal((await f.call(x.path+'/book',f.sa,'POST',x.body)).status,409,'expired owner cannot settle newer nonce');
 c.release();assert.equal((await third).status,200);
 const [one,two]=await Promise.all([f.call(x.path+'/book',f.sa,'POST',x.body),f.call(x.path+'/book',f.sa,'POST',x.body)]);
 assert.ok([200,201].includes(one.status));assert.ok([200,201].includes(two.status));assert.equal(one.data.tripId,two.data.tripId);
 assert.equal((await f.db.select().from(deliveryTrips)).length,1);assert.equal(f.sends(),1);
});

test('settled timeout requires a fresh verified lookup, not an already running lookup',async()=>{
 const f=await fixture();f.env.lalamove!.env='production';const x=await deferredConfirmed(f,'TIMEOUT_OWNER'),before=await f.snapshot();
 const provider=f.env.lalamove!.fetch!,a=latch(),b=latch();let count=0;
 f.env.lalamove!.fetch=(async(url:string,init:RequestInit)=>{
  if(new URL(url).pathname.startsWith('/v3/orders/')){
   if(++count===1){await a.gate();throw new DOMException('fixture timeout','TimeoutError');}
   if(count===2)await b.gate();
  }
  return provider(url,init);
 }) as typeof fetch;
 const first=f.call(x.path+'/refresh',f.sa,'POST',{});await a.started;
 const second=f.call(x.path+'/refresh',f.sa,'POST',{});await b.started;
 a.release();assert.ok((await first).status>=400);
 b.release();assert.equal((await second).status,200);
 assert.equal((await f.call(x.path+'/book',f.sa,'POST',x.body)).status,409);assert.equal(await f.snapshot(),before);
 assert.equal((await f.call(x.path+'/refresh',f.sa,'POST',{})).status,200);
 assert.equal((await f.call(x.path+'/book',f.sa,'POST',x.body)).status,201);assert.equal(f.sends(),1);
});

test('dead or legacy refresh owner permits controlled lookup but never timeout materialization',async()=>{
 const f=await fixture();f.env.lalamove!.env='production';
 for(const legacy of [false,true]){
  f.setStatus('ASSIGNING_DRIVER');const x=await deferredConfirmed(f,'DEAD_'+legacy),before=await f.snapshot();
  const [i]=await f.db.select().from(deliveryTripBookingIntents).where(eq(deliveryTripBookingIntents.id,x.operationId));const result=JSON.parse(i!.result);
  result.refreshPending=true;
  if(!legacy)result.refreshOwners={'dead-nonce':{state:'running',leaseUntil:0,resolves:[]}};
  await f.db.update(deliveryTripBookingIntents).set({result:JSON.stringify(result)}).where(eq(deliveryTripBookingIntents.id,i!.id));
  f.setStatus('ON_GOING');assert.equal((await f.call(x.path+'/refresh',f.sa,'POST',{})).status,200);
  assert.equal((await f.call(x.path+'/book',f.sa,'POST',x.body)).status,409);assert.equal(await f.snapshot(),before);
  f.setStatus('CANCELED');assert.equal((await f.call(x.path+'/refresh',f.sa,'POST',{})).data.state,'rejected');
  f.setStatus('ON_GOING');assert.equal((await f.call(x.path+'/refresh',f.sa,'POST',{})).data.booking.status,'CANCELED');
  assert.equal((await f.call(x.path+'/book',f.sa,'POST',x.body)).status,409);assert.equal(await f.snapshot(),before);
 }
});

test('real PostgreSQL: two refresh connections queue on short lock, faster active result cannot release cancel owner',{skip:!process.env.TEST_PG_URL},async()=>{
 const f=await fixture();f.env.lalamove!.env='production';const x=await deferredConfirmed(f,'PG_OWNERS'),before=await f.snapshot();
 const provider=f.env.lalamove!.fetch!,cancel=latch();let gets=0;
 f.env.lalamove!.fetch=(async(url:string,init:RequestInit)=>{
  if(new URL(url).pathname.startsWith('/v3/orders/')){
   const status=++gets===1?'CANCELED':'ON_GOING';if(status==='CANCELED')await cancel.gate();
   return Response.json({data:{orderId:url.split('/').at(-1),status,priceBreakdown:{total:'100000'}}});
  }
  return provider(url,init);
 }) as typeof fetch;
 const lock=latch();const holder=f.db.transaction(async tx=>{await tx.execute(sql`select pg_advisory_xact_lock(681304271)`);await lock.gate();});await lock.started;
 const a=f.call(x.path+'/refresh',f.sa,'POST',{}),b=f.call(x.path+'/refresh',f.sa,'POST',{});
 try{
  let waiting=0;
  for(let n=0;n<100;n++){
   const r=await f.client.query<{n:number}>("select count(distinct pid)::integer n from pg_stat_activity where datname=current_database() and wait_event_type='Lock'");waiting=r.rows[0]!.n;
   if(waiting>=2)break;await new Promise(r=>setTimeout(r,20));
  }
  assert.ok(waiting>=2,'two independent PostgreSQL refresh connections are waiting');
 }finally{lock.release();await holder;}
 await cancel.started;const faster=await Promise.race([a,b]);assert.equal(faster.data.booking.status,'ON_GOING');
 // Provider A is still blocked, but all DB locks have been released for retry.
 assert.equal((await f.call(x.path+'/book',f.sa,'POST',x.body)).status,409);assert.equal(await f.snapshot(),before);
 cancel.release();const done=await Promise.all([a,b]);assert.ok(done.some(r=>r.data.booking.status==='CANCELED'));
 assert.equal((await f.call(x.path+'/book',f.sa,'POST',x.body)).status,409);assert.equal(await f.snapshot(),before);assert.equal(f.sends(),1);
});
