import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {setupWarehouseOps,makeCrm} from '../helpers/warehouse-approval-fixture.ts';
import {lalamoveSignature} from '../../src/modules/sales/api/lalamove.ts';

// Báo giá Lalamove trên trang Xếp xe (10/12/2026). Lalamove và bản đồ đều là máy chủ giả – không gọi dịch vụ thật.
test('signature matches the official SDK format: ts\\r\\nMETHOD\\r\\npath\\r\\n\\r\\nbody, HMAC-SHA256 hex',async()=>{
 const body='{"data":{"x":1}}';
 assert.equal(await lalamoveSignature('sk_test_fake',1700000000000,'POST','/v3/quotations',body),
  createHmac('sha256','sk_test_fake').update(`1700000000000\r\nPOST\r\n/v3/quotations\r\n\r\n${body}`).digest('hex'));
});

test('API: Lalamove quote for stops in trip order, geocoded, key never leaves the server',async()=>{
 const f=await setupWarehouseOps();
 const d=await makeCrm(f,'LLM_A');
 const r=await f.call('/deliveries',f.emp,'POST',{orderId:d.order.id,plannedDate:'2026-10-27',address:'45 Lý Thường Kiệt, Phường 7, Quận 10, Hồ Chí Minh',lines:[{orderLineId:d.lines[0].id,qty:2}]});
 assert.equal(r.status,201,JSON.stringify(r.data));
 const stops=[{kind:'delivery',refId:r.data.id}];

 assert.deepEqual((await f.call('/delivery-trips/lalamove',f.sa)).data,{enabled:false,env:'',services:[]},'no key → feature is off');
 assert.equal((await f.call('/delivery-trips/lalamove/quote',f.sa,'POST',{serviceType:'VAN',start:'Kho',stops})).status,409);

 const calls:{url:string;init:RequestInit}[]=[],geo:string[]=[];
 f.env.lalamove={apiKey:'pk_test_fake',apiSecret:'sk_test_fake',env:'sandbox',sleep:async()=>{},
  fetch:(async(url:string,init:RequestInit)=>{calls.push({url:String(url),init});
   if(String(url).endsWith('/v3/cities'))return Response.json({data:[{locode:'VN HAN',services:[{key:'BIKE'}]},{locode:'VN SGN',name:'Ho Chi Minh',services:[{key:'MOTORCYCLE',description:'Xe máy',load:{value:'30',unit:'kg'}},{key:'VAN',description:'Banned hours 6H-9H & 16H-20H | Cargo max 500kg & 1.5CBM',load:{value:'500',unit:'kg'},specialRequests:[{name:'LOADING_1WAY',description:'Loading 1 way',parent_type:'LOADING',max_selection:1},{name:'LOADING_2WAY',description:'Loading round trip',parent_type:'LOADING',max_selection:1}]}]}]});
   const body=JSON.parse(String(init.body));
   return Response.json({data:{quotationId:'q1',serviceType:body.data.serviceType,expiresAt:'2026-10-26T10:00:00Z',distance:{value:'12345',unit:'m'},
    priceBreakdown:{base:'150000',extraMileage:'60000',total:'210000',currency:'VND'},stops:body.data.stops.map((s:any,i:number)=>({stopId:String(i),...s}))}});
  }) as typeof fetch,
  geoFetch:(async(url:string)=>{const q=new URL(url).searchParams.get('q')||'';geo.push(q);
   // Bản đồ giả: không biết số nhà "45 …" → phải lùi về tên đường.
   if(/^45 /.test(q))return Response.json([]);
   return Response.json([{lat:'10.76',lon:'106.66',display_name:q}]);}) as typeof fetch};

 assert.equal((await f.call('/delivery-trips/lalamove',f.emp)).status,403,'plain sales cannot use trip planning');
 const svc=await f.call('/delivery-trips/lalamove',f.sa);
 assert.equal(svc.status,200,JSON.stringify(svc.data));
 assert.deepEqual(svc.data.services.map((x:any)=>[x.key,x.name,x.description,x.load]),[['MOTORCYCLE','Xe máy','Xe máy','30 kg'],['VAN','Xe van 500 kg','cấm giờ 6h-9h, 16h-20h · chở tối đa 500 kg, 1,5 m³','500 kg']],'HCM city services in Vietnamese');
 assert.deepEqual(svc.data.services[1].specials.map((x:any)=>[x.name,x.label,x.parent,x.max]),[['LOADING_1WAY','Bốc xếp 1 chiều','LOADING',1],['LOADING_2WAY','Bốc xếp 2 chiều (lấy + giao)','LOADING',1]]);
 assert.ok(!JSON.stringify(svc.data).includes('pk_test_fake'));

 assert.equal((await f.call('/delivery-trips/lalamove/quote',f.sa,'POST',{serviceType:'van; drop',start:'Kho',stops})).status,400);
 assert.equal((await f.call('/delivery-trips/lalamove/quote',f.sa,'POST',{serviceType:'VAN',specialRequests:['HACK'],start:'Kho',stops})).status,400,'special request must belong to the vehicle');
 const q=await f.call('/delivery-trips/lalamove/quote',f.sa,'POST',{serviceType:'VAN',specialRequests:['LOADING_2WAY'],start:'12 Nguyễn Huệ, Bến Nghé, TP.HCM',startAt:{lat:'10.77',lng:'106.70'},stops,planDate:'2099-01-02'});
 assert.equal(q.status,200,JSON.stringify(q.data));
 assert.equal(q.data.total,210000);assert.equal(q.data.distanceKm,12.3);assert.deepEqual(q.data.breakdown,{base:150000,extraMileage:60000});
 assert.deepEqual(q.data.stops.map((s:any)=>s.precision),['exact','street'],'house number unknown → falls back to the street');
 assert.equal(geo[1],'Lý Thường Kiệt, Phường 7, Quận 10, Hồ Chí Minh','start point was picked from a suggestion → not geocoded again');

 const post=calls.find(c=>c.url.endsWith('/v3/quotations'))!;
 assert.equal(post.url,'https://rest.sandbox.lalamove.com/v3/quotations');
 const h=post.init.headers as Record<string,string>,m=/^hmac pk_test_fake:(\d+):([0-9a-f]{64})$/.exec(h.Authorization!)!,ts=m[1]!,sig=m[2]!;
 assert.equal(h.Market,'VN');
 assert.equal(sig,createHmac('sha256','sk_test_fake').update(`${ts}\r\nPOST\r\n/v3/quotations\r\n\r\n${post.init.body}`).digest('hex'));
 const sent=JSON.parse(String(post.init.body)).data;
 assert.equal(sent.serviceType,'VAN');assert.deepEqual(sent.specialRequests,['LOADING_2WAY']);assert.equal(sent.scheduleAt,'2099-01-02T01:00:00.000Z','future plan date → 8:00 VN');
 assert.deepEqual(sent.stops.map((s:any)=>s.coordinates),[{lat:'10.77',lng:'106.7'},{lat:'10.76',lng:'106.66'}]);

 f.env.lalamove.fetch=(async()=>new Response('{"errors":[{"id":"ERR_UNAUTHORIZED"}]}',{status:401})) as typeof fetch;
 const bad=await f.call('/delivery-trips/lalamove/quote',f.sa,'POST',{serviceType:'VAN',start:'12 Nguyễn Huệ, Bến Nghé, TP.HCM',startAt:{lat:'99',lng:'1'},stops});
 assert.equal(bad.status,502);assert.match(JSON.stringify(bad.data),/từ chối key/);
});

test('address suggestions while typing: Vietnam only, with coordinates, short queries ignored',async()=>{
 const {suggestAddress}=await import('../../src/modules/sales/api/lalamove.ts');
 const urls:string[]=[];
 const geoFetch=(async(u:string)=>{urls.push(String(u));return Response.json({features:[
  {geometry:{coordinates:[106.71,10.95]},properties:{name:'Nhà máy Gốm sứ',street:'Hưng Định',city:'Thuận An',state:'Bình Dương',countrycode:'VN'}},
  {geometry:{coordinates:[100.5,13.7]},properties:{name:'Bangkok',countrycode:'TH'}}]});}) as typeof fetch;
 assert.deepEqual(await suggestAddress({geoFetch},'nh'),[]);assert.equal(urls.length,0);
 assert.deepEqual(await suggestAddress({geoFetch},'nhà máy gốm sứ'),[{label:'Nhà máy Gốm sứ, Hưng Định, Thuận An, Bình Dương',lat:'10.95',lng:'106.71'}]);
 assert.match(urls[0]!,/^https:\/\/photon\.komoot\.io\/api\/\?/);
});
