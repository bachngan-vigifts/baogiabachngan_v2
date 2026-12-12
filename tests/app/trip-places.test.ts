import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eq} from 'drizzle-orm';
import {setupWarehouseOps} from '../helpers/warehouse-approval-fixture.ts';
import {warehouses} from '../../src/modules/catalog/schema.ts';

// Địa chỉ kho để chọn nhanh điểm xuất phát / điểm về trên trang Xếp xe (10/12/2026). Chỉ dữ liệu giả.
test('API: list and edit warehouse addresses for trip planning; only the address column changes',async()=>{
 const f=await setupWarehouseOps();
 const [w]=await f.db.select().from(warehouses).where(eq(warehouses.kind,'stock')).limit(1);assert.ok(w);
 assert.equal((await f.call('/delivery-trips/places',f.emp)).status,403,'plain sales cannot use trip planning');
 const list=await f.call('/delivery-trips/places',f.sa);assert.equal(list.status,200,JSON.stringify(list.data));
 assert.ok(list.data.places.some((p:any)=>p.id===w!.id&&p.address===''));
 assert.equal((await f.call('/delivery-trips/places',f.sa,'PUT',{places:[{id:'khong-co',address:'x'}]})).status,400);
 assert.equal((await f.call('/delivery-trips/places',f.sa,'PUT',{places:[{id:w!.id,address:'x'.repeat(301)}]})).status,400);
 const put=await f.call('/delivery-trips/places',f.sa,'PUT',{places:[{id:w!.id,address:'  12  Nguyễn Huệ, Bến Nghé,   TP.HCM '}]});
 assert.equal(put.status,200,JSON.stringify(put.data));assert.equal(put.data.changed,1);
 const [after]=await f.db.select().from(warehouses).where(eq(warehouses.id,w!.id));
 assert.equal(after!.address,'12 Nguyễn Huệ, Bến Nghé, TP.HCM');
 assert.deepEqual([after!.name,after!.kind,after!.active,after!.stockPrivate,after!.sapoLocation],[w!.name,w!.kind,w!.active,w!.stockPrivate,w!.sapoLocation],'nothing else on the warehouse changes');
 assert.equal((await f.call('/delivery-trips/places',f.sa,'PUT',{places:[{id:w!.id,address:'12 Nguyễn Huệ, Bến Nghé, TP.HCM'}]})).data.changed,0);
});
