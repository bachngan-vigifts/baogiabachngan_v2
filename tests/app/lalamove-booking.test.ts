import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setupWarehouseOps,makeCrm} from '../helpers/warehouse-approval-fixture.ts';
import {deliveries} from '../../src/modules/sales/schema.ts';
import {deliveryTrips,deliveryTripBookings} from '../../src/modules/sales/trip-schema.ts';
import {intlPhone,specialLabel} from '../../src/modules/sales/api/lalamove.ts';

// Đặt xe Lalamove từ trang Xếp xe (10/12/2026). Lalamove và bản đồ đều là máy chủ giả – không đặt xe thật.
test('phone numbers are sent to Lalamove in +84 form',()=>{
 assert.equal(intlPhone('0901 234 567'),'+84901234567');
 assert.equal(intlPhone('84901234567'),'+84901234567');
 assert.equal(intlPhone('+84 90 123 4567'),'+84901234567');
 assert.equal(intlPhone('12345'),'');
 assert.equal(specialLabel('SERVICE_X','Cargo handling support 2-ways, upstairs'),'Bốc xếp 2 chiều (lấy + giao) · lên lầu');
 assert.equal(specialLabel('SERVICE_Y','Cargo handling support 1-way, ground floor'),'Bốc xếp 1 chiều · tầng trệt');
});

test('API: book, tip, track, auto-finish and cancel a Lalamove order for a trip',async()=>{
 const f=await setupWarehouseOps();
 f.env.nowSec=()=>Date.parse('2026-10-27T03:00:00Z')/1000;
 const mk=async(key:string,address:string)=>{const d=await makeCrm(f,key);
  const r=await f.call('/deliveries',f.emp,'POST',{orderId:d.order.id,plannedDate:'2026-10-27',address,receiverName:'Khách '+key,receiverPhone:'0901234567',lines:[{orderLineId:d.lines[0].id,qty:2}]});
  assert.equal(r.status,201,JSON.stringify(r.data));return r.data.id as string;};
 const a=await mk('LLB_A','45 Lý Thường Kiệt, Phường 7, Quận 10, Hồ Chí Minh');
 const b=await mk('LLB_B','12 Ba Tháng Hai, Phường 12, Quận 10, TP.HCM');
 const base={partner:'Xe thuê',vehicle:'',driverName:'',driverPhone:'',note:'',planDate:'2026-10-27'};
 const t1=await f.call('/delivery-trips',f.sa,'POST',{...base,cost:200000,stops:[{kind:'delivery',refId:a}]});assert.equal(t1.status,201,JSON.stringify(t1.data));
 const t2=await f.call('/delivery-trips',f.sa,'POST',{...base,cost:100000,stops:[{kind:'delivery',refId:b}]});assert.equal(t2.status,201);

 const calls:{method:string;path:string;body:any}[]=[];let status='ASSIGNING_DRIVER',price='210000',n=0;
 f.env.lalamove={apiKey:'pk_test_fake',apiSecret:'sk_test_fake',env:'production',sleep:async()=>{},
  geoFetch:(async(u:string)=>Response.json([{lat:'10.76',lon:String(106.6+(++n)/1000),display_name:new URL(u).searchParams.get('q')}])) as typeof fetch,
  fetch:(async(url:string,init:RequestInit)=>{const path=new URL(url).pathname,method=init.method||'GET',body=init.body?JSON.parse(String(init.body)).data:null;calls.push({method,path,body});
   if(path==='/v3/cities')return Response.json({data:[{locode:'VN SGN',services:[{key:'VAN',description:'Cargo max 500kg & 1.5CBM',load:{value:'500',unit:'kg'},specialRequests:[{name:'LOADING_1WAY',description:'Loading 1 way'}]}]}]});
   if(path==='/v3/quotations')return Response.json({data:{quotationId:'Q'+calls.length,serviceType:body.serviceType,priceBreakdown:{base:'150000',total:price,currency:'VND'},distance:{value:'8000',unit:'m'},
    stops:body.stops.map((s:any,i:number)=>({stopId:'S'+i,...s}))}});
   if(path==='/v3/orders'&&method==='POST')return Response.json({data:{orderId:'ORD1',quotationId:body.quotationId,status:'ASSIGNING_DRIVER',shareLink:'https://share.example/ORD1',priceBreakdown:{total:price}}});
   if(path==='/v3/orders/ORD1/priority-fee')return new Response('',{status:200});
   if(path==='/v3/orders/ORD1'&&method==='GET')return Response.json({data:{orderId:'ORD1',status,driverId:status==='ASSIGNING_DRIVER'?'':'DRV9',shareLink:'https://share.example/ORD1',priceBreakdown:{total:'230000',priorityFee:'20000'}}});
   if(path==='/v3/orders/ORD1/drivers/DRV9')return Response.json({data:{driverId:'DRV9',name:'Tài xế Giả',phone:'+84900000009',plateNumber:'51A-999.99'}});
   if(path==='/v3/orders/ORD2'&&method==='DELETE')return new Response(null,{status:204});
   return new Response('{"errors":[{"id":"NOT_FOUND"}]}',{status:404});}) as typeof fetch};

 const req={serviceType:'VAN',specialRequests:['LOADING_1WAY'],start:'12 Nguyễn Huệ, Bến Nghé, TP.HCM',sender:{name:'Kho thử',phone:'0911111111'},note:'Hàng dễ vỡ'};
 assert.equal((await f.call(`/delivery-trips/${t1.data.id}/lalamove/book`,f.emp,'POST',{...req,expectedEnv:'production',expectedTotal:210000})).status,403);
 assert.equal((await f.call(`/delivery-trips/${t1.data.id}/lalamove/book`,f.sa,'POST',{...req,sender:{name:'Kho thử',phone:'abc'},expectedEnv:'production',expectedTotal:210000})).status,400,'sender needs a valid phone');
 const changed=await f.call(`/delivery-trips/${t1.data.id}/lalamove/book`,f.sa,'POST',{...req,expectedEnv:'production',expectedTotal:200000});
 assert.equal(changed.status,409);assert.match(JSON.stringify(changed.data),/vừa đổi/);
 assert.ok(!calls.some(c=>c.path==='/v3/orders'),'no order placed when the price went up');

 const booked=await f.call(`/delivery-trips/${t1.data.id}/lalamove/book`,f.sa,'POST',{...req,expectedEnv:'production',expectedTotal:210000,pickupAt:'2026-10-27T15:30'});
 assert.equal(booked.status,201,JSON.stringify(booked.data));
 assert.equal(booked.data.booking.statusLabel,'Đang tìm tài xế');assert.equal(booked.data.booking.shareLink,'https://share.example/ORD1');
 const order=calls.find(c=>c.path==='/v3/orders')!.body;
 assert.deepEqual(order.sender,{stopId:'S0',name:'Kho thử',phone:'+84911111111'});
 assert.deepEqual(order.recipients.map((r:any)=>[r.stopId,r.phone]),[['S1','+84901234567']]);
 assert.match(order.recipients[0].name,/Khách LLB_A/);assert.equal(order.recipients[0].remarks,'Hàng dễ vỡ');
 const q=calls.filter(c=>c.path==='/v3/quotations').at(-1)!.body;
 assert.equal(q.scheduleAt,'2026-10-27T08:30:00.000Z','pickup time is VN local time');assert.deepEqual(q.specialRequests,['LOADING_1WAY']);
 const [trip1]=await f.db.select().from(deliveryTrips).where(eq(deliveryTrips.id,t1.data.id));
 assert.deepEqual([trip1!.partner,trip1!.vehicle,trip1!.cost],['Lalamove','Xe van 500 kg + Bốc xếp 1 chiều',200000],'trip cost is not changed automatically');

 assert.equal((await f.call(`/delivery-trips/${t1.data.id}/lalamove/book`,f.sa,'POST',{...req,expectedEnv:'production',expectedTotal:210000})).status,409,'one running order per trip');
 const board=await f.call('/delivery-trips?from=2026-10-27&to=2026-10-27',f.sa);
 const tb=board.data.trips.find((t:any)=>t.id===t1.data.id);assert.equal(tb.booking.orderId,'ORD1');
 assert.equal((await f.call('/delivery-trips/'+t1.data.id,f.sa,'PUT',{...base,revision:tb.revision,cost:200000,stops:[{kind:'delivery',refId:a}]})).status,409,'cannot edit stops while Lalamove is running');
 assert.equal((await f.call(`/delivery-trips/${t1.data.id}/status`,f.sa,'POST',{status:'cancelled',reason:'thử'})).status,409);

 assert.equal((await f.call(`/delivery-trips/${t1.data.id}/lalamove/tip`,f.sa,'POST',{amount:500})).status,409);
 assert.equal((await f.call(`/delivery-trips/${t1.data.id}/lalamove/tip`,f.sa,'POST',{amount:20000})).status,409);
 assert.equal((await f.call(`/delivery-trips/${t1.data.id}/lalamove/tip`,f.sa,'POST',{amount:20000})).status,409);
 assert.ok(!calls.some(c=>c.path.endsWith('/priority-fee')));
 await f.db.update(deliveryTripBookings).set({refreshedAt:''}).where(eq(deliveryTripBookings.orderId,'ORD1'));

 status='ON_GOING';
 const r1=await f.call(`/delivery-trips/${t1.data.id}/lalamove/refresh`,f.sa,'POST',{});
 assert.equal(r1.status,200,JSON.stringify(r1.data));
 assert.deepEqual([r1.data.booking.statusLabel,r1.data.booking.driver,r1.data.booking.total,r1.data.booking.priorityFee],['Tài xế đang đến lấy hàng',{name:'Tài xế Giả',phone:'+84900000009',plate:'51A-999.99'},230000,20000]);
 status='COMPLETED';
 const cached=await f.call(`/delivery-trips/${t1.data.id}/lalamove/refresh`,f.sa,'POST',{});
 assert.equal(cached.data.booking.status,'ON_GOING','refreshed < 15 s ago → no new Lalamove call');
 await f.db.update(deliveryTripBookings).set({refreshedAt:''}).where(eq(deliveryTripBookings.orderId,'ORD1'));
 const r2=await f.call(`/delivery-trips/${t1.data.id}/lalamove/refresh`,f.sa,'POST',{});
 assert.equal(r2.data.booking.active,false);
 const [done]=await f.db.select().from(deliveryTrips).where(eq(deliveryTrips.id,t1.data.id));
 assert.deepEqual([done!.status,done!.driverName,done!.driverPhone],['done','Tài xế Giả','+84900000009'],'Lalamove finished → trip done');
 assert.equal((await f.db.select().from(deliveries).where(eq(deliveries.id,a)))[0]!.status,'planned','customer delivery still needs its own "Đã giao" confirmation');

 // Chuyến 2: đặt rồi huỷ – chuyến vẫn giữ, đặt lại được.
 status='ASSIGNING_DRIVER';
 f.env.lalamove.fetch=(async(url:string,init:RequestInit)=>{const path=new URL(url).pathname,method=init.method||'GET',body=init.body?JSON.parse(String(init.body)).data:null;calls.push({method,path,body});
  if(path==='/v3/cities')return Response.json({data:[{locode:'VN SGN',services:[{key:'VAN',load:{value:'500',unit:'kg'}}]}]});
  if(path==='/v3/quotations')return Response.json({data:{quotationId:'Q2',priceBreakdown:{total:'90000'},stops:body.stops.map((s:any,i:number)=>({stopId:'T'+i,...s}))}});
  if(path==='/v3/orders')return Response.json({data:{orderId:'ORD2',status:'ASSIGNING_DRIVER',priceBreakdown:{total:'90000'}}});
  if(path==='/v3/orders/ORD2'&&method==='DELETE')return new Response(null,{status:204});
  return new Response('{}',{status:404});}) as typeof fetch;
 assert.equal((await f.call(`/delivery-trips/${t2.data.id}/lalamove/book`,f.sa,'POST',{serviceType:'VAN',expectedEnv:'production',expectedTotal:90000})).status,400,'one stop and no start address → nothing to drive between');
 const bk2=await f.call(`/delivery-trips/${t2.data.id}/lalamove/book`,f.sa,'POST',{serviceType:'VAN',start:'Kho',sender:{name:'Kho thử',phone:'0911111111'},expectedEnv:'production',expectedTotal:90000});
 assert.equal(bk2.status,201,JSON.stringify(bk2.data));
 assert.equal((await f.call(`/delivery-trips/${t2.data.id}/lalamove/cancel`,f.sa,'POST',{reason:''})).status,400);
 assert.equal((await f.call(`/delivery-trips/${t2.data.id}/lalamove/cancel`,f.sa,'POST',{reason:'Khách dời lịch'})).status,200);
 assert.ok(calls.some(c=>c.method==='DELETE'&&c.path==='/v3/orders/ORD2'));
 const [c2]=await f.db.select().from(deliveryTripBookings).where(eq(deliveryTripBookings.orderId,'ORD2'));
 assert.deepEqual([c2!.status,c2!.active,c2!.cancelReason],['CANCELED',false,'Khách dời lịch']);
 assert.equal((await f.db.select().from(deliveryTrips).where(eq(deliveryTrips.id,t2.data.id)))[0]!.status,'planned');
});

test('API: route check per stop, prices for every vehicle, per-stop address / phone override',async()=>{
 const f=await setupWarehouseOps();
 f.env.nowSec=()=>Date.parse('2026-10-27T03:00:00Z')/1000;
 const d=await makeCrm(f,'LLR_A');
 const r=await f.call('/deliveries',f.emp,'POST',{orderId:d.order.id,plannedDate:'2026-10-27',address:'Hẻm không tên, xóm Mới',receiverName:'Khách R',receiverPhone:'0901234567',lines:[{orderLineId:d.lines[0].id,qty:2}]});
 assert.equal(r.status,201,JSON.stringify(r.data));
 const stops=[{kind:'delivery',refId:r.data.id}],ref='delivery:'+r.data.id;
 const quoted:any[]=[];
 f.env.goongKey='goong_fake';
 f.env.geoFetch=(async(u:string)=>{const url=new URL(u);
  if(url.pathname==='/Geocode'&&/Nguyễn Huệ/.test(url.searchParams.get('address')||''))return Response.json({results:[{formatted_address:'Nguyễn Huệ',geometry:{location:{lat:10.77,lng:106.70}}}]});
  return Response.json({results:[],features:[]});}) as typeof fetch;
 f.env.lalamove={apiKey:'pk_test_fake',apiSecret:'sk_test_fake',env:'production',sleep:async()=>{},
  fetch:(async(url:string,init:RequestInit)=>{const path=new URL(url).pathname,body=init.body?JSON.parse(String(init.body)).data:null;
   if(path==='/v3/cities')return Response.json({data:[{locode:'VN SGN',services:[{key:'MOTORCYCLE',load:{value:'30',unit:'kg'}},{key:'VAN',load:{value:'500',unit:'kg'}},{key:'TRUCK550',load:{value:'550',unit:'kg'}}]}]});
   if(path==='/v3/quotations'){quoted.push(body);if(body.serviceType==='TRUCK550')return new Response('{"errors":[{"id":"ERR_OUT_OF_SERVICE_AREA"}]}',{status:422});
    return Response.json({data:{quotationId:'Q',priceBreakdown:{total:body.serviceType==='VAN'?'210000':'45000'},distance:{value:'8000',unit:'m'},stops:body.stops.map((s:any,i:number)=>({stopId:'S'+i,...s}))}});}
   return new Response('{}',{status:404});}) as typeof fetch};

 const loc=await f.call('/delivery-trips/lalamove/locate',f.sa,'POST',{start:'12 Nguyễn Huệ, Bến Nghé, TP.HCM',stops});
 assert.equal(loc.status,200,JSON.stringify(loc.data));assert.equal(loc.data.map,'goong');
 assert.deepEqual(loc.data.points.map((p:any)=>[p.ref,p.precision]),[['start','exact'],[ref,'none']],'unknown address is flagged, not an error');
 const miss=await f.call('/delivery-trips/lalamove/prices',f.sa,'POST',{start:'12 Nguyễn Huệ, Bến Nghé, TP.HCM',stops});
 assert.equal(miss.status,422);assert.match(miss.data.error,/Hẻm không tên/);

 const fixed={start:'12 Nguyễn Huệ, Bến Nghé, TP.HCM',stops,points:{[ref]:{address:'88 Lê Lợi, Bến Thành, TP.HCM',lat:'10.772',lng:'106.698',phone:'0987 654 321',name:'Chị Hoa'}}};
 const pr=await f.call('/delivery-trips/lalamove/prices',f.sa,'POST',fixed);
 assert.equal(pr.status,200,JSON.stringify(pr.data));
 assert.deepEqual(pr.data.prices.map((p:any)=>[p.serviceType,p.total]),[['MOTORCYCLE',45000],['VAN',210000],['TRUCK550',null]],'one price per vehicle, in Lalamove order');
 assert.match(pr.data.prices[2].error,/OUT_OF_SERVICE_AREA/);
 assert.deepEqual(quoted[0].stops[1],{coordinates:{lat:'10.772',lng:'106.698'},address:'88 Lê Lợi, Bến Thành, TP.HCM'},'picked address and coordinates go to Lalamove');
 assert.equal((await f.db.select().from(deliveries).where(eq(deliveries.id,r.data.id)))[0]!.address,'Hẻm không tên, xóm Mới','delivery document address is not changed');

 const base={partner:'Xe thuê',vehicle:'',driverName:'',driverPhone:'',note:'',planDate:'2026-10-27',cost:50000};
 const t=await f.call('/delivery-trips',f.sa,'POST',{...base,stops});assert.equal(t.status,201);
 let placed:any=null;const prev=f.env.lalamove.fetch!;
 f.env.lalamove.fetch=(async(url:string,init:RequestInit)=>{if(new URL(url).pathname==='/v3/orders'){placed=JSON.parse(String(init.body)).data;return Response.json({data:{orderId:'ORD9',status:'ASSIGNING_DRIVER',priceBreakdown:{total:'45000'}}});}return prev(url,init);}) as typeof fetch;
 const bk=await f.call(`/delivery-trips/${t.data.id}/lalamove/book`,f.sa,'POST',{...fixed,serviceType:'MOTORCYCLE',sender:{name:'Kho',phone:'0911111111'},expectedEnv:'production',expectedTotal:45000,pickupNow:true});
 assert.equal(bk.status,201,JSON.stringify(bk.data));
 assert.deepEqual(placed.recipients.map((x:any)=>[x.name,x.phone]),[['Chị Hoa','+84987654321']],'per-stop contact override');
 assert.equal(bk.data.booking.scheduleAt,'','"Giao ngay" → no schedule');
});

test('booking reserves a trip before sending; ambiguous results cannot place a second vehicle',async()=>{
 const f=await setupWarehouseOps();f.env.nowSec=()=>Date.parse('2026-10-27T03:00:00Z')/1000;
 const d=await makeCrm(f,'LL_LOCK');
 const delivery=await f.call('/deliveries',f.emp,'POST',{orderId:d.order.id,plannedDate:'2026-10-27',address:'Kho thử',receiverName:'Khách thử',receiverPhone:'0901234567',lines:[{orderLineId:d.lines[0].id,qty:2}]});
 const t=await f.call('/delivery-trips',f.sa,'POST',{partner:'Lalamove',vehicle:'',driverName:'',driverPhone:'',note:'',planDate:'2026-10-27',cost:100000,stops:[{kind:'delivery',refId:delivery.data.id}]});
 assert.equal(t.status,201,JSON.stringify(t.data));
 let malformed=false,rejected=true,sends=0,release!:()=>void,entered!:()=>void;const started=new Promise<void>(r=>entered=r),hold=new Promise<void>(r=>release=r);
 f.env.lalamove={apiKey:'fake_lock',apiSecret:'fake',env:'production',sleep:async()=>{},fetch:(async(url:string,init:RequestInit)=>{
  const path=new URL(url).pathname,body=init.body?JSON.parse(String(init.body)).data:null;
  if(path==='/v3/cities')return Response.json({data:[{locode:'VN SGN',services:[{key:'VAN',specialRequests:[]}]}]});
  if(path==='/v3/quotations')return Response.json({data:{quotationId:'Q_LOCK',priceBreakdown:{total:'100000',currency:'VND'},stops:body.stops.map((s:any,i:number)=>({...s,stopId:malformed?'':('S'+i)}))}});
  if(path==='/v3/orders'){if(rejected){rejected=false;return Response.json({message:'ERR_INSUFFICIENT_CREDIT'},{status:402});}sends++;entered();await hold;throw Error('response lost after accepted');}
  throw Error('unexpected provider request '+path);
 }) as typeof fetch};
 const payload={serviceType:'VAN',pickupNow:true,start:'Kho gửi thử',sender:{name:'Kho',phone:'0911111111'},expectedEnv:'production',expectedTotal:100000,
  points:{start:{lat:'10.77',lng:'106.70'},['delivery:'+delivery.data.id]:{lat:'10.78',lng:'106.71'}}};
 const path=`/delivery-trips/${t.data.id}/lalamove/book`;
 assert.equal((await f.call(path,f.sa,'POST',{...payload,pickupNow:false,pickupAt:'2026-10-26T15:00'})).status,400,'past schedule must not become immediate');
 f.env.lalamove.env='production';
 assert.equal((await f.call(path,f.sa,'POST',{...payload,expectedEnv:'sandbox'})).status,409,'sandbox confirmation cannot place a real booking');
 assert.equal(sends,0);f.env.lalamove.env='production';
 malformed=true;assert.equal((await f.call(path,f.sa,'POST',payload)).status,502,'missing stop IDs must not book');malformed=false;
 const reject=await f.call(path,f.sa,'POST',payload);assert.equal(reject.status,502);assert.match(JSON.stringify(reject.data),/INSUFFICIENT_CREDIT/);
 const first=f.call(path,f.sa,'POST',payload);await started;
 assert.equal((await f.call(path,f.sa,'POST',payload)).status,409);
 release();assert.equal((await first).status,409);
 assert.equal((await f.call(path,f.sa,'POST',payload)).status,409);assert.equal(sends,1);
 const refreshed=await f.call(`/delivery-trips/${t.data.id}/lalamove/refresh`,f.sa,'POST',{});
 assert.equal(refreshed.status,200);assert.equal(refreshed.data.booking.status,'BOOKING_UNKNOWN');
 assert.equal((await f.call(`/delivery-trips/${t.data.id}/lalamove/cancel`,f.sa,'POST',{reason:'Thử'})).status,409);
});
