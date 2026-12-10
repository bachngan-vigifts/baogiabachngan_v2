import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setupWarehouseOps,makeCrm} from '../helpers/warehouse-approval-fixture.ts';
import {deliveries} from '../../src/modules/sales/schema.ts';
import {deliveryTripStops} from '../../src/modules/sales/trip-schema.ts';
import {splitTripCost,suggestTrips,stopWindow} from '../../src/modules/sales/domain/delivery-trips.ts';

// Kế hoạch giao hàng – bước 2 (10/12/2026): bảng xếp xe thuê đối tác ngoài. Chỉ dữ liệu giả.
test('trip math: cost split by weight or evenly, windows, grouping by area with overlapping windows',()=>{
 assert.deepEqual(splitTripCost(300000,[null,null,null]),[100000,100000,100000]);
 assert.deepEqual(splitTripCost(100000,[1,2]),[33333,66667],'remainder goes to the last stop so the total is exact');
 assert.deepEqual(splitTripCost(100000,[5,null]),[50000,50000],'one missing weight → split evenly');
 assert.deepEqual(stopWindow('delivery','2026-10-28'),{from:'2026-10-26',to:'2026-10-28'});
 assert.deepEqual(stopWindow('supplier_order','2026-10-28'),{from:'2026-10-27',to:'2026-10-29'});
 const g=suggestTrips([
  {kind:'delivery',refId:'a',date:'2026-10-27',areaKey:'79|Quận 10',areaLabel:'Quận 10'},
  {kind:'delivery',refId:'b',date:'2026-10-29',areaKey:'79|Quận 10',areaLabel:'Quận 10'},
  {kind:'delivery',refId:'c',date:'2026-10-31',areaKey:'79|Quận 10',areaLabel:'Quận 10'},
  {kind:'delivery',refId:'d',date:'2026-10-27',areaKey:'79|Gò Vấp',areaLabel:'Gò Vấp'},
  {kind:'delivery',refId:'e',date:'2026-10-27',areaKey:'',areaLabel:'Chưa rõ'},
  {kind:'delivery',refId:'f',date:'2026-10-27',areaKey:'',areaLabel:'Chưa rõ'},
 ]);
 assert.deepEqual(g,[{date:'2026-10-27',areaLabel:'Quận 10',stops:[{kind:'delivery',refId:'a'},{kind:'delivery',refId:'b'}]}],'c is 4 days later; lone areas and unknown areas are not grouped');
});

test('API: plan a hired trip, move deliveries earlier only, split the cost, restore on removal / cancel',async()=>{
 const f=await setupWarehouseOps();
 f.env.nowSec=()=>Date.parse('2026-10-27T03:00:00Z')/1000; // "hôm nay" = 27/10 giờ VN → bảng chỉ xem 20/10–03/11
 const mk=async(key:string,date:string,address:string)=>{const d=await makeCrm(f,key);
  const r=await f.call('/deliveries',f.emp,'POST',{orderId:d.order.id,plannedDate:date,address,lines:[{orderLineId:d.lines[0].id,qty:2}]});assert.equal(r.status,201,JSON.stringify(r.data));return r.data.id as string;};
 const a=await mk('TRIP_A','2026-10-27','45 Lý Thường Kiệt, Phường 7, Quận 10, Hồ Chí Minh');
 const b=await mk('TRIP_B','2026-10-28','12 Ba Tháng Hai, Phường 12, Quận 10, TP.HCM');
 const far=await mk('TRIP_FAR','2026-11-05','1 Lê Lợi, Phường Bến Thành, TP.HCM');
 const row=async(id:string)=>(await f.db.select().from(deliveries).where(eq(deliveries.id,id)))[0]!;

 assert.equal((await f.call('/delivery-trips?from=2026-10-26&to=2026-10-28',f.emp)).status,403,'a plain sales employee cannot plan trips');
 const board=await f.call('/delivery-trips?from=2026-10-26&to=2026-10-28',f.sa);assert.equal(board.status,200,JSON.stringify(board.data));
 assert.deepEqual(board.data.stops.map((s:any)=>s.refId).sort(),[a,b].sort());
 assert.equal(board.data.stops[0].area.area,'Quận 10');
 assert.deepEqual(board.data.suggestions.map((s:any)=>[s.date,s.stops.length]),[['2026-10-27',2]]);
 const wide=await f.call('/delivery-trips?from=2026-10-01&to=2026-11-30',f.sa);
 assert.equal(wide.status,200,JSON.stringify(wide.data));
 assert.deepEqual([wide.data.range,wide.data.window],[{from:'2026-10-20',to:'2026-11-03'},{from:'2026-10-20',to:'2026-11-03'}],'range is pulled into ± 7 days around today');
 assert.ok(!wide.data.stops.some((s:any)=>s.refId===far),'a delivery 9 days out is not on the board');
 assert.equal((await f.call('/delivery-trips?from=2026-11-10&to=2026-11-30',f.sa)).status,400,'entirely outside the window');

 const base={partner:'Lalamove',vehicle:'Van 500kg',driverName:'Tài xế thử',driverPhone:'0900000000',note:''};
 const late=await f.call('/delivery-trips',f.sa,'POST',{...base,planDate:'2026-10-29',cost:200000,stops:[{kind:'delivery',refId:b}]});
 assert.equal(late.status,400);assert.match(late.data.error??late.data.message??JSON.stringify(late.data),/trễ hơn ngày hẹn/);
 assert.equal((await f.call('/delivery-trips',f.sa,'POST',{...base,planDate:'2026-10-25',cost:200000,stops:[{kind:'delivery',refId:b}]})).status,400,'more than 2 days earlier is refused');
 assert.equal((await f.call('/delivery-trips',f.sa,'POST',{...base,partner:'',planDate:'2026-10-27',cost:200000,stops:[{kind:'delivery',refId:b}]})).status,400);
 assert.equal((await f.call('/delivery-trips',f.sa,'POST',{...base,planDate:'2026-10-27',cost:1.5,stops:[{kind:'delivery',refId:b}]})).status,400);

 const made=await f.call('/delivery-trips',f.sa,'POST',{...base,planDate:'2026-10-27',cost:300000,stops:[{kind:'delivery',refId:a},{kind:'delivery',refId:b}]});
 assert.equal(made.status,201,JSON.stringify(made.data));assert.equal(made.data.tripNo,'XE-20261027-01');
 assert.deepEqual([(await row(a)).plannedDate,(await row(a)).carrier,(await row(a)).shippingFee],['2026-10-27','Lalamove',150000]);
 assert.deepEqual([(await row(b)).plannedDate,(await row(b)).shippingFee],['2026-10-27',150000],'b moved one day earlier and carries its share');
 assert.equal((await f.call('/delivery-trips',f.sa,'POST',{...base,planDate:'2026-10-27',cost:100000,stops:[{kind:'delivery',refId:b}]})).status,409,'one delivery is in one trip only');

 const after=await f.call('/delivery-trips?from=2026-10-27&to=2026-10-27',f.sa);
 assert.equal(after.data.stops.length,0);const trip=after.data.trips[0];
 assert.deepEqual(trip.stops.map((s:any)=>[s.refId,s.date,s.costShare]),[[a,'2026-10-27',150000],[b,'2026-10-28',150000]],'the stop keeps its promised date');

 // Bỏ b khỏi chuyến → b trả về ngày hẹn / bên chở / phí cũ; a gánh toàn bộ tiền chuyến.
 const upd=await f.call('/delivery-trips/'+trip.id,f.sa,'PUT',{...base,revision:trip.revision,planDate:'2026-10-27',cost:300000,stops:[{kind:'delivery',refId:a}]});
 assert.equal(upd.status,200,JSON.stringify(upd.data));
 assert.deepEqual([(await row(b)).plannedDate,(await row(b)).carrier,(await row(b)).shippingFee],['2026-10-28','',0]);
 assert.equal((await row(a)).shippingFee,300000);
 assert.equal((await f.call('/delivery-trips/'+trip.id,f.sa,'PUT',{...base,revision:trip.revision,planDate:'2026-10-27',cost:300000,stops:[{kind:'delivery',refId:a}]})).status,409,'stale revision');

 assert.equal((await f.call('/delivery-trips/'+trip.id+'/status',f.sa,'POST',{status:'cancelled'})).status,400,'cancel needs a reason');
 assert.equal((await f.call('/delivery-trips/'+trip.id+'/status',f.mgr,'POST',{status:'cancelled',reason:'Khách dời lịch'})).status,200);
 assert.deepEqual([(await row(a)).plannedDate,(await row(a)).carrier,(await row(a)).shippingFee],['2026-10-27','',0]);
 assert.equal((await f.db.select().from(deliveryTripStops)).length,0,'cancelled trip frees its stops');
 assert.equal((await f.call('/delivery-trips?from=2026-10-26&to=2026-10-28',f.sa)).data.stops.length,2);
});
