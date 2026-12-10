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
   if(String(url).endsWith('/v3/cities'))return Response.json({data:[{locode:'VN HAN',services:[{key:'BIKE'}]},{locode:'VN SGN',name:'Ho Chi Minh',services:[{key:'MOTORCYCLE',description:'Xe máy',load:{value:'30',unit:'kg'}},{key:'VAN',description:'Van',load:{value:'500',unit:'kg'}}]}]});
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
 assert.deepEqual(svc.data,{enabled:true,env:'sandbox',services:[{key:'MOTORCYCLE',description:'Xe máy',load:'30 kg'},{key:'VAN',description:'Van',load:'500 kg'}]},'HCM city services; no key in the response');
 assert.ok(!JSON.stringify(svc.data).includes('pk_test_fake'));

 assert.equal((await f.call('/delivery-trips/lalamove/quote',f.sa,'POST',{serviceType:'van; drop',start:'Kho',stops})).status,400);
 const q=await f.call('/delivery-trips/lalamove/quote',f.sa,'POST',{serviceType:'VAN',start:'12 Nguyễn Huệ, Bến Nghé, TP.HCM',stops,planDate:'2099-01-02'});
 assert.equal(q.status,200,JSON.stringify(q.data));
 assert.equal(q.data.total,210000);assert.equal(q.data.distanceKm,12.3);assert.deepEqual(q.data.breakdown,{base:150000,extraMileage:60000});
 assert.deepEqual(q.data.stops.map((s:any)=>s.precision),['exact','street'],'house number unknown → falls back to the street');
 assert.equal(geo[2],'Lý Thường Kiệt, Phường 7, Quận 10, Hồ Chí Minh');

 const post=calls.find(c=>c.url.endsWith('/v3/quotations'))!;
 assert.equal(post.url,'https://rest.sandbox.lalamove.com/v3/quotations');
 const h=post.init.headers as Record<string,string>,m=/^hmac pk_test_fake:(\d+):([0-9a-f]{64})$/.exec(h.Authorization!)!,ts=m[1]!,sig=m[2]!;
 assert.equal(h.Market,'VN');
 assert.equal(sig,createHmac('sha256','sk_test_fake').update(`${ts}\r\nPOST\r\n/v3/quotations\r\n\r\n${post.init.body}`).digest('hex'));
 const sent=JSON.parse(String(post.init.body)).data;
 assert.equal(sent.serviceType,'VAN');assert.equal(sent.scheduleAt,'2099-01-02T01:00:00.000Z','future plan date → 8:00 VN');
 assert.deepEqual(sent.stops.map((s:any)=>s.coordinates),[{lat:'10.76',lng:'106.66'},{lat:'10.76',lng:'106.66'}]);

 f.env.lalamove.fetch=(async()=>new Response('{"errors":[{"id":"ERR_UNAUTHORIZED"}]}',{status:401})) as typeof fetch;
 const bad=await f.call('/delivery-trips/lalamove/quote',f.sa,'POST',{serviceType:'VAN',start:'12 Nguyễn Huệ, Bến Nghé, TP.HCM',stops});
 assert.equal(bad.status,502);assert.match(JSON.stringify(bad.data),/từ chối key/);
});
