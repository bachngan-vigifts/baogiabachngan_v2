import {confirmCartons} from '../helpers/confirm-cartons.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setupWarehouseOps,makeCrm} from '../helpers/warehouse-approval-fixture.ts';
import {deliveries} from '../../src/modules/sales/schema.ts';
import {addressAreas} from '../../src/modules/customers/address-area-schema.ts';
import {deliveryCostInput,isCustomerPickup} from '../../src/modules/sales/domain/delivery-cost.ts';
import {addressArea} from '../../src/modules/customers/domain/address-area.ts';

// Kế hoạch giao hàng – bước 1 (09/12/2026): bắt buộc chi phí khi "Đã giao" và chuẩn hoá địa chỉ về phường / xã hiện hành. Chỉ dữ liệu giả.
test('delivery cost rule: carrier and a positive cost are required, zero only for customer pickup, scheduled cost is kept when not resent',()=>{
 const code=(f:()=>unknown)=>{try{f();return 'ok';}catch(e:any){return e.code||e.message;}};
 assert.equal(code(()=>deliveryCostInput({},{carrier:'',shippingFee:0})),'DELIVERY_COST_REQUIRED');
 assert.equal(code(()=>deliveryCostInput({carrier:'Lalamove'},{carrier:'',shippingFee:0})),'DELIVERY_COST_REQUIRED');
 assert.equal(code(()=>deliveryCostInput({carrier:'Lalamove',shippingFee:0},{carrier:'',shippingFee:0})),'DELIVERY_COST_REQUIRED');
 assert.deepEqual(deliveryCostInput({carrier:'Khách tự lấy',shippingFee:0},{carrier:'',shippingFee:0}),{carrier:'Khách tự lấy',shippingFee:0});
 assert.deepEqual(deliveryCostInput({},{carrier:'Xe công ty',shippingFee:120000}),{carrier:'Xe công ty',shippingFee:120000});
 assert.deepEqual(deliveryCostInput({shippingFee:'85000'},{carrier:'Lalamove',shippingFee:0}),{carrier:'Lalamove',shippingFee:85000});
 assert.notEqual(code(()=>deliveryCostInput({carrier:'Xe công ty',shippingFee:-5},{carrier:'',shippingFee:0})),'ok');
 assert.ok(isCustomerPickup('KHÁCH  LÊN NM LẤY'));assert.ok(isCustomerPickup('khách ghé lấy'));assert.ok(!isCustomerPickup('Lalamove'));
});

test('address parser: new two-level addresses, legacy three-level addresses and unknown ones',()=>{
 const w=(a:string)=>{const r=addressArea(a);return [r.status,r.ward?.name??null,r.ward?.area??null,r.provinceCode];};
 assert.deepEqual(w('12 Nguyễn Văn Bảo, Phường Hạnh Thông, TP.HCM'),['exact','Phường Hạnh Thông','Gò Vấp','79']);
 assert.deepEqual(w('675 Võ Văn Kiệt, phường Bình Dương, thành phố Hồ Chí Minh'),['exact','Phường Bình Dương','Thủ Dầu Một (Bình Dương)','79']);
 assert.deepEqual(w('12 Lê Lợi, P. Bến Nghé, Q.1, TP.HCM'),['converted','Phường Sài Gòn','Quận 1','79']);
 assert.deepEqual(w('15 Chân Lý, Phường Bình Thọ, Thành phố Thủ Đức'),['converted','Phường Thủ Đức','Thủ Đức','79']);
 assert.deepEqual(w('Tổ 8, Đặc khu Phú Quốc, Tỉnh An Giang'),['exact','Đặc khu Phú Quốc','Phú Quốc (Kiên Giang)','91']);
 assert.equal(w('118 Cù Lao, Phú Nhuận, Thành Phố Hồ Chí Minh')[0],'province_only','no ward prefix → ask the user, never guess from a street name');
 assert.equal(w('Giao đến chành TMP')[0],'none');
 assert.equal(w('12 đường Phường Hạnh Thông')[0],'none','a street segment without a ward prefix at its start is not a ward');
});

test('API: delivered needs carrier + cost; deliveries list shows the ward; a manual pick applies to every trip with the same address',async()=>{
 const f=await setupWarehouseOps(),d=await makeCrm(f,'COST_AREA',2,'00123','pos-wh',true),orderId=d.order.id,lineId=d.lines[0].id;
 const made=await f.call('/deliveries',f.emp,'POST',{orderId,plannedDate:'2026-10-26',address:'45 Lý Thường Kiệt, Phường 7, Quận 10, Hồ Chí Minh',lines:[{orderLineId:lineId,qty:2}]});assert.equal(made.status,201,JSON.stringify(made.data));const id=made.data.id;
 const pack=await f.call('/orders/'+orderId+'/packing',f.mgr,'POST',{sendToWarehouse:true,allocations:[{orderLineId:lineId,qty:2,source:'warehouse'}]});assert.equal(pack.status,201,JSON.stringify(pack.data));
 assert.equal((await confirmCartons(f.call,'/packing/'+pack.data.slips[0].id+'/confirm',f.mgr,'POST',{warehouseId:'pos-wh',photos:['data:image/jpeg;base64,YW5o']})).status,200);
 let listed=await f.call('/deliveries?id='+id,f.emp);assert.equal(listed.status,200);
 assert.deepEqual(listed.data.deliveries[0].addressArea,{status:'converted',provinceName:'Thành phố Hồ Chí Minh',wardCode:listed.data.deliveries[0].addressArea.wardCode,wardName:'Phường Diên Hồng',area:'Quận 10'});
 const noCost=await f.call('/deliveries/'+id+'/status',f.emp,'PUT',{status:'delivered'});assert.equal(noCost.status,400);assert.equal(noCost.data.code,'DELIVERY_COST_REQUIRED');
 const zero=await f.call('/deliveries/'+id+'/status',f.emp,'PUT',{status:'delivered',carrier:'Lalamove',shippingFee:0});assert.equal(zero.status,400);
 assert.equal((await f.db.select().from(deliveries).where(eq(deliveries.id,id)))[0]!.status,'planned','nothing changes when the cost is missing');
 const done=await f.call('/deliveries/'+id+'/status',f.emp,'PUT',{status:'delivered',carrier:'Lalamove',shippingFee:135000});assert.equal(done.status,200,JSON.stringify(done.data));
 const row=(await f.db.select().from(deliveries).where(eq(deliveries.id,id)))[0]!;assert.deepEqual([row.carrier,row.shippingFee,row.status],['Lalamove',135000,'delivered']);
 // Chọn tay phường cho địa chỉ không đọc được; áp lại cho mọi chuyến cùng địa chỉ (không phân biệt dấu / hoa thường).
 const resolve=await f.call('/address-areas/resolve',f.emp,'POST',{addresses:['118 Cù Lao, Phú Nhuận, TP HCM']});assert.equal(resolve.data.items[0].status,'province_only');
 const wards=await f.call('/address-areas/wards?province=79',f.emp);assert.equal(wards.status,200);const pn=wards.data.wards.find((w:any)=>w.name==='Phường Phú Nhuận');assert.ok(pn);
 assert.equal((await f.call('/address-areas',f.emp,'PUT',{address:'118 Cù Lao, Phú Nhuận, TP HCM',wardCode:'99999'})).status,400);
 const saved=await f.call('/address-areas',f.emp,'PUT',{address:'118 Cù Lao, Phú Nhuận, TP HCM',wardCode:pn.code});assert.equal(saved.status,200,JSON.stringify(saved.data));
 const again=await f.call('/address-areas/resolve',f.emp,'POST',{addresses:['118 cu lao,  PHÚ NHUẬN, tp hcm']});assert.deepEqual([again.data.items[0].status,again.data.items[0].ward.name],['manual','Phường Phú Nhuận']);
 assert.equal((await f.db.select().from(addressAreas)).length,1);
 assert.equal((await f.call('/address-areas/wards?province=00',f.emp)).status,400);
});
