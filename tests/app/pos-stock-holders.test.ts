import {test} from 'node:test';
import assert from 'node:assert/strict';
import { setup } from '../helpers/pos-fixture.ts';

test('POS liệt kê ai đang giữ đúng bằng số "đang giữ" của quầy',async()=>{
 const f=await setup(),now=new Date().toISOString();
 const {salesOrders,salesOrderLines}=await import('../../src/modules/sales/schema.ts');
 const insert=async(id:string,warehouseId:string|null,qty:number)=>{
  await f.db.insert(salesOrders).values({id,orderNo:id,quoteType:'HRC',customerName:'Khách '+id,ownerId:'mgr',createdBy:'mgr',warehouseId,orderDate:now.slice(0,10),status:'confirmed',holdsStock:true,holdMode:'legacy',createdAt:now,updatedAt:now});
  await f.db.insert(salesOrderLines).values({id:id+'-line',orderId:id,lineNo:1,sku:'00123',name:'Ly sứ',unit:'cái',qty});
 };
 await insert('DH_TAI_QUAY','pos-wh',2);
 await insert('DH_CHUA_GAN_KHO',null,3);
 const p=(await f.call(`/pos/catalog?registerId=${f.registerId}&q=00123`,f.emp)).data.products[0];
 assert.ok(p.reserved>0,JSON.stringify(p));
 const r=await f.call(`/pos/stock-holders?registerId=${f.registerId}&sku=00123`,f.emp);
 assert.equal(r.status,200,JSON.stringify(r.data));
 assert.equal(r.data.total,p.reserved,'cùng số với màn Bán nhanh');
 assert.deepEqual(r.data.here.map((h:any)=>[h.ref,h.qty]),[['DH_TAI_QUAY',2]]);
 assert.deepEqual(r.data.shared.map((h:any)=>[h.ref,h.qty,h.kind]),[['DH_CHUA_GAN_KHO',3,'order']]);
 assert.equal(r.data.sharedTotal,3);
 assert.equal((await f.call(`/pos/stock-holders?registerId=${f.registerId}`,f.emp)).status,400);
});
