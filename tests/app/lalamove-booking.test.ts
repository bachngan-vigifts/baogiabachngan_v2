import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setupWarehouseOps,makeCrm} from '../helpers/warehouse-approval-fixture.ts';
import {deliveries} from '../../src/modules/sales/schema.ts';
import {deliveryTrips,deliveryTripBookings} from '../../src/modules/sales/trip-schema.ts';
import {intlPhone} from '../../src/modules/sales/api/lalamove.ts';

// Đặt xe Lalamove từ trang Xếp xe (10/12/2026). Lalamove và bản đồ đều là máy chủ giả – không đặt xe thật.
test('phone numbers are sent to Lalamove in +84 form',()=>{
 assert.equal(intlPhone('0901 234 567'),'+84901234567');
 assert.equal(intlPhone('84901234567'),'+84901234567');
 assert.equal(intlPhone('+84 90 123 4567'),'+84901234567');
 assert.equal(intlPhone('12345'),'');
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
 f.env.lalamove={apiKey:'pk_test_fake',apiSecret:'sk_test_fake',env:'sandbox',sleep:async()=>{},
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
 assert.equal((await f.call(`/delivery-trips/${t1.data.id}/lalamove/book`,f.emp,'POST',{...req,expectedTotal:210000})).status,403);
 assert.equal((await f.call(`/delivery-trips/${t1.data.id}/lalamove/book`,f.sa,'POST',{...req,sender:{name:'Kho thử',phone:'abc'},expectedTotal:210000})).status,400,'sender needs a valid phone');
 const changed=await f.call(`/delivery-trips/${t1.data.id}/lalamove/book`,f.sa,'POST',{...req,expectedTotal:200000});
 assert.equal(changed.status,409);assert.match(JSON.stringify(changed.data),/vừa đổi/);
 assert.ok(!calls.some(c=>c.path==='/v3/orders'),'no order placed when the price went up');

 const booked=await f.call(`/delivery-trips/${t1.data.id}/lalamove/book`,f.sa,'POST',{...req,expectedTotal:210000,pickupAt:'2026-10-27T15:30'});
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

 assert.equal((await f.call(`/delivery-trips/${t1.data.id}/lalamove/book`,f.sa,'POST',{...req,expectedTotal:210000})).status,409,'one running order per trip');
 const board=await f.call('/delivery-trips?from=2026-10-27&to=2026-10-27',f.sa);
 const tb=board.data.trips.find((t:any)=>t.id===t1.data.id);assert.equal(tb.booking.orderId,'ORD1');
 assert.equal((await f.call('/delivery-trips/'+t1.data.id,f.sa,'PUT',{...base,revision:tb.revision,cost:200000,stops:[{kind:'delivery',refId:a}]})).status,409,'cannot edit stops while Lalamove is running');
 assert.equal((await f.call(`/delivery-trips/${t1.data.id}/status`,f.sa,'POST',{status:'cancelled',reason:'thử'})).status,409);

 assert.equal((await f.call(`/delivery-trips/${t1.data.id}/lalamove/tip`,f.sa,'POST',{amount:500})).status,400);
 assert.equal((await f.call(`/delivery-trips/${t1.data.id}/lalamove/tip`,f.sa,'POST',{amount:20000})).status,200);
 assert.deepEqual(calls.find(c=>c.path.endsWith('/priority-fee'))!.body,{priorityFee:'20000'});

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
  if(path==='/v3/quotations')return Response.json({data:{quotationId:'Q2',priceBreakdown:{total:'90000'},stops:body.stops.map((s:any,i:number)=>({stopId:'T'+i,...s}))}});
  if(path==='/v3/orders')return Response.json({data:{orderId:'ORD2',status:'ASSIGNING_DRIVER',priceBreakdown:{total:'90000'}}});
  if(path==='/v3/orders/ORD2'&&method==='DELETE')return new Response(null,{status:204});
  return new Response('{}',{status:404});}) as typeof fetch;
 assert.equal((await f.call(`/delivery-trips/${t2.data.id}/lalamove/book`,f.sa,'POST',{serviceType:'VAN',expectedTotal:90000})).status,400,'one stop and no start address → nothing to drive between');
 const bk2=await f.call(`/delivery-trips/${t2.data.id}/lalamove/book`,f.sa,'POST',{serviceType:'VAN',start:'Kho',sender:{name:'Kho thử',phone:'0911111111'},expectedTotal:90000});
 assert.equal(bk2.status,201,JSON.stringify(bk2.data));
 assert.equal((await f.call(`/delivery-trips/${t2.data.id}/lalamove/cancel`,f.sa,'POST',{reason:''})).status,400);
 assert.equal((await f.call(`/delivery-trips/${t2.data.id}/lalamove/cancel`,f.sa,'POST',{reason:'Khách dời lịch'})).status,200);
 assert.ok(calls.some(c=>c.method==='DELETE'&&c.path==='/v3/orders/ORD2'));
 const [c2]=await f.db.select().from(deliveryTripBookings).where(eq(deliveryTripBookings.orderId,'ORD2'));
 assert.deepEqual([c2!.status,c2!.active,c2!.cancelReason],['CANCELED',false,'Khách dời lịch']);
 assert.equal((await f.db.select().from(deliveryTrips).where(eq(deliveryTrips.id,t2.data.id)))[0]!.status,'planned');
});
