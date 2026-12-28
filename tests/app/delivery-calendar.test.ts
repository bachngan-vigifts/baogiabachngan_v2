import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { setup } from '../helpers/pos-fixture.ts';
import { employees } from '../../src/modules/staff/schema.ts';
import { salesOrders, salesOrderLines, deliveries, deliveryLines, packingSlips, packingSlipLines } from '../../src/modules/sales/schema.ts';

test('lịch bắt đầu thứ Hai, qua năm/nhuận; quá hạn chỉ tính chuyến chưa hoàn tất', async () => {
  const ui = await import(new URL('../../trial-ui/delivery-calendar.js', import.meta.url).href);
  const days = ui.deliveryCalendarDays('2026-11-07');
  assert.equal(days.length, 42); assert.equal(days[0], '2026-10-26'); assert.equal(days.at(-1), '2026-12-06');
  assert.deepEqual(ui.deliveryCalendarDays('2027-01-01', 'week'), ['2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03']);
  assert.deepEqual(ui.deliveryCalendarDays('2024-02-29', 'day'), ['2024-02-29']);
  assert.equal(ui.deliveryDay('2024-02-28', 1), '2024-02-29');
  for (const status of ['planned','in_transit','failed']) assert.equal(ui.deliveryIsOverdue({status,plannedDate:'2026-11-06'}, '2026-11-07'), true);
  for (const status of ['delivered','cancelled']) assert.equal(ui.deliveryIsOverdue({status,plannedDate:'2026-11-06'}, '2026-11-07'), false);
  assert.equal(ui.deliveryIsOverdue({status:'planned',plannedDate:'2026-11-07'}, '2026-11-07'), false);
});

test('lọc lịch trên server trước giới hạn; batch sản phẩm đúng chuyến và giữ phạm vi/quyền giá', async () => {
  const f = await setup(), now = '2026-11-01T00:00:00.000Z';
    await f.db.insert(salesOrders).values([
      {id:'cal-own',orderNo:'CAL-OWN',quoteType:'HRC',ownerId:'emp',createdBy:'emp',customerName:'Công ty lịch thử',contact:'Liên hệ',phone:'0900000000',address:'Cần Thơ',orderDate:'2026-11-01',status:'confirmed',createdAt:now,updatedAt:now},
      {id:'cal-private',orderNo:'CAL-PRIVATE',quoteType:'HRC',ownerId:'mgr',createdBy:'mgr',customerName:'Khách riêng',orderDate:'2026-11-01',status:'confirmed',createdAt:now,updatedAt:now},
    ]);
    await f.db.insert(salesOrderLines).values({id:'cal-line',orderId:'cal-own',lineNo:1,sku:'CAL-SKU',name:'Ly kiểm thử',unit:'Cái',qty:10,unitPrice:1000,taxRate:8,amount:10000});
    await f.db.insert(deliveries).values([
      {id:'cal-a',deliveryNo:'CAL-A',orderId:'cal-own',plannedDate:'2026-11-03',receiverName:'Người nhận thử',receiverPhone:'0911111111',address:'Sóc Trăng',trackingCode:'CAL-TRACK',assigneeId:'mgr',note:'kiện dễ vỡ',createdBy:'emp',createdAt:now,updatedAt:now},
      {id:'cal-b',deliveryNo:'CAL-B',orderId:'cal-private',plannedDate:'2026-11-04',createdBy:'mgr',createdAt:now,updatedAt:now},
    ]);
    await f.db.insert(deliveryLines).values({deliveryId:'cal-a',orderLineId:'cal-line',qty:3});
    const read = async (params: string, who = f.mgr) => { const r = await f.call('/deliveries?from=2026-11-01&to=2026-11-30&'+params, who); assert.equal(r.status,200,JSON.stringify(r.data)); return r.data; };
    for (const query of ['product=CAL-SKU','product='+encodeURIComponent('Ly kiểm thử'),'customer='+encodeURIComponent('lịch thử'),'receiver=091111','address='+encodeURIComponent('Sóc Trăng'),'assignee=mgr','tracking=yes','confirmation=no&q=CAL-TRACK','q='+encodeURIComponent('dễ vỡ')])
      assert.deepEqual((await read(query)).deliveries.map((d:any)=>d.id),['cal-a'],query);
    assert.equal((await read('product=missing')).deliveries.length,0);
    assert.deepEqual((await read('sort=date_asc')).deliveries.map((d:any)=>d.id),['cal-a','cal-b']);
    assert.deepEqual((await read('sort=date_desc')).deliveries.map((d:any)=>d.id),['cal-b','cal-a']);
    assert.equal((await read('product=%25')).deliveries.length,0,'ký tự % là nội dung tìm kiếm, không phải wildcard');
    assert.equal((await read('q='+encodeURIComponent("' OR 1=1 --"))).deliveries.length,0);
    const data = await read('product=CAL-SKU'), product = data.deliveries[0].products[0];
    assert.deepEqual([product.qty,product.unitPrice,product.amount,product.total],[3,1000,3000,3240]);
    assert.ok(data.filterOptions.assignees.some((p:any)=>p.id==='mgr'));
    assert.equal((await read('',f.emp)).deliveries.some((d:any)=>d.id==='cal-b'),false,'không lộ chuyến của người khác');
    await f.db.update(employees).set({positionId:'warehouse'}).where(eq(employees.id,'cashier2'));
    const warehouse = await read('product=CAL-SKU',f.other);
    assert.equal(warehouse.deliveries[0].shippingFee,null);
    assert.equal('unitPrice' in warehouse.deliveries[0].products[0],false,'kho không nhận giá bán');
    for (const query of ['due=bad','tracking=bad','confirmation=bad','status=bad','kind=bad','invoice=bad','sort=bad','to=2026-10-01','q='+'a'.repeat(201)])
      assert.equal((await f.call('/deliveries?from=2026-11-01&'+query,f.mgr)).status,400,query);
    await f.db.insert(deliveries).values(Array.from({length:501},(_,i)=>({id:'bulk-'+i,deliveryNo:i===0?'TARGET-OLDEST':'BULK-'+i,orderId:'cal-own',plannedDate:'2028-01-01',createdBy:'emp',createdAt:now,updatedAt:now})));
    const all = await f.call('/deliveries?from=2028-01-01&to=2028-01-01',f.mgr);
    assert.equal(all.data.deliveries.length,500); assert.equal(all.data.truncated,true);
    const target = await f.call('/deliveries?from=2028-01-01&to=2028-01-01&q=TARGET-OLDEST',f.mgr);
    assert.equal(target.data.deliveries.length,1); assert.equal(target.data.truncated,false);
    assert.equal((await read('due=no-time&tracking=yes')).deliveries[0].id,'cal-a');
});

test('đóng từ lịch chỉ chọn đúng dòng, ngày và quyền, kiểm lại khi xác nhận, không ghi hai lần', async () => {
  const f=await setup(), now='2026-11-01T00:00:00.000Z', date='2026-11-03';
  await f.db.insert(salesOrders).values({id:'ord',orderNo:'ORD',quoteType:'B2B',stockMode:'untracked',ownerId:'emp',createdBy:'emp',customerName:'Test',orderDate:date,status:'confirmed',createdAt:now,updatedAt:now});
  for(const [i,id] of ['A','B'].entries()) await f.db.insert(salesOrderLines).values({id,orderId:'ord',lineNo:i+1,sku:'SAME',name:id,unit:'Cái',qty:10,unitPrice:1000,taxRate:8,amount:10000});
  await f.db.insert(deliveries).values({id:'trip',deliveryNo:'GH',orderId:'ord',plannedDate:date,createdBy:'emp',createdAt:now,updatedAt:now});
  await f.db.insert(deliveryLines).values({deliveryId:'trip',orderLineId:'A',qty:3});
  for(const id of ['ok','wrong-line','too-many','tomorrow','draft','cancelled','workshop']) {
    const qty=id==='too-many'?4:3;
    await f.db.insert(packingSlips).values({id,slipNo:id,orderId:'ord',status:id==='draft'||id==='cancelled'?id:'sent',shipTo:id==='workshop'?'workshop':'customer',
      plannedDeliveryDate:id==='tomorrow'?'2026-11-04':date,totalQty:qty,createdBy:'emp',createdAt:now,updatedAt:now});
    await f.db.insert(packingSlipLines).values({id,slipId:id,orderLineId:id==='wrong-line'?'B':'A',sku:'SAME',name:id,unit:'Cái',qty});
  }
  const path='/deliveries/trip/packing';
  assert.equal((await f.call(path,f.emp)).status,403);
  await f.db.update(employees).set({positionId:'warehouse'}).where(eq(employees.id,'cashier2'));
  for(const who of [f.other,f.mgr]){
    const r=await f.call(path,who);
    assert.equal(r.status,200,JSON.stringify(r.data));
    assert.deepEqual(r.data.slips.map((s:any)=>s.id),['ok']);
  }
  const confirm=(id:string)=>f.call('/packing/'+id+'/confirm',f.mgr,'POST',{
    calendarDeliveryId:'trip',calendarDeliveryDate:date,calendarVersion:now,expectedRevision:1,pickedCounts:{[id]:id==='too-many'?4:3},
    photos:['data:image/png;base64,AAAA'],cartonCheck:{total:1,packingDate:'2025-01-02',countConfirmed:true,dateConfirmed:true,printedDates:{[id]:'2025-01-01'}}
  });
  for (const id of ['wrong-line','too-many','tomorrow','workshop']) assert.equal((await confirm(id)).status,409,id);
  await f.db.update(deliveries).set({plannedDate:'2026-11-04'}).where(eq(deliveries.id,'trip'));
  assert.equal((await confirm('ok')).status,409);
  await f.db.update(deliveries).set({plannedDate:date,status:'cancelled'}).where(eq(deliveries.id,'trip'));
  assert.equal((await confirm('ok')).status,409);
  await f.db.update(deliveries).set({status:'planned'}).where(eq(deliveries.id,'trip'));
  await f.db.insert(deliveries).values({id:'other',deliveryNo:'GH2',orderId:'ord',plannedDate:date,createdBy:'emp',createdAt:now,updatedAt:now});
  await f.db.insert(deliveryLines).values({deliveryId:'other',orderLineId:'A',qty:3});
  assert.deepEqual((await f.call(path,f.mgr)).data.slips,[]);
  assert.equal((await confirm('ok')).status,409,'phiếu cũ khớp hai chuyến');
  await f.db.update(deliveries).set({plannedDate:'2026-11-05'}).where(eq(deliveries.id,'other'));
  const r=await confirm('ok');
  assert.equal((await f.call('/deliveries/trip/status',f.mgr,'PUT',{status:'in_transit',calendarDay:date,calendarVersion:'stale'})).status,409);
  assert.equal(r.status,200,JSON.stringify(r.data));
  assert.equal((await confirm('ok')).status,409);
  assert.equal((await f.db.select().from(deliveries).where(eq(deliveries.id,'trip')))[0]?.status,'planned');
});
