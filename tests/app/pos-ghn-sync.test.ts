import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { setup } from '../helpers/pos-fixture.ts';
import { customerPayments, deliveries, packingSlips, salesOrders } from '../../src/modules/sales/schema.ts';
import { posRegisters, webStoreOrders } from '../../src/modules/sales/pos-schema.ts';
import { postMoves } from '../../src/modules/inventory/api/ledger.ts';
import { stockBalances, stockMoves } from '../../src/modules/inventory/schema.ts';
import { applyGhnStatus, syncPosLockGhn } from '../../src/modules/sales/api/pos-ghn-sync.ts';

const delivery = { address: '123 Test', receiverName: 'Khách', receiverPhone: '0901234567', plannedDate: '2026-10-22' };

test('GHN lỗi trước khi lấy hàng không xuất kho; GHN huỷ thì đóng chuyến để lên lịch lại', async () => {
  const f = await setup(), shift = await f.open();
  const made = await f.call('/pos/checkout', f.emp, 'POST', f.cart(shift.id, {
    fulfillmentMode: 'cod', delivery, note: 'GHN-PREPICK1', depositAmount: 0,
  }));
  assert.equal(made.status, 201, JSON.stringify(made.data));
  const [ship] = await f.db.select().from(deliveries);
  assert.ok(ship);

  await applyGhnStatus(f.env, ship.id, 'delivery_fail', '2026-10-22T01:00:00Z');
  assert.equal((await f.db.select().from(deliveries))[0]!.status, 'failed');
  assert.equal((await f.db.select().from(stockBalances))[0]!.qty, 10, 'chưa có bằng chứng GHN lấy hàng nên không trừ kho');
  assert.equal((await f.db.select().from(stockMoves).where(eq(stockMoves.refId, ship.id))).length, 0);

  await applyGhnStatus(f.env, ship.id, 'cancel', '2026-10-22T01:05:00Z');
  const [cancelled] = await f.db.select().from(deliveries);
  assert.deepEqual([cancelled!.status, cancelled!.trackingStatus], ['cancelled', 'cancel']);
  assert.equal((await f.db.select().from(stockBalances))[0]!.qty, 10);
});

test('GHN huỷ sau khi đã lấy hàng không tự hoàn tồn; chuyến về Thất bại để thu hồi', async () => {
  const f = await setup(), shift = await f.open();
  const made = await f.call('/pos/checkout', f.emp, 'POST', f.cart(shift.id, {
    fulfillmentMode: 'cod', delivery, note: 'GHN-AFTERPICK', depositAmount: 0,
  }));
  assert.equal(made.status, 201, JSON.stringify(made.data));
  const [ship] = await f.db.select().from(deliveries);
  assert.ok(ship);

  await applyGhnStatus(f.env, ship.id, 'picked', '2026-10-22T01:00:00Z');
  await applyGhnStatus(f.env, ship.id, 'cancel', '2026-10-22T02:00:00Z');
  const [kept] = await f.db.select().from(deliveries);
  assert.deepEqual([kept!.status, kept!.trackingStatus], ['failed', 'cancel'], 'không kẹt ở Đang giao');
  assert.equal((await f.db.select().from(stockBalances))[0]!.qty, 8, 'đã xuất kho thì phải qua thu hồi, không tự cộng lại');
});

test('GHN huỷ khi đơn đã xuất kho theo phiếu xuất: không tự đóng chuyến', async () => {
  const f = await setup(), shift = await f.open();
  const made = await f.call('/pos/checkout', f.emp, 'POST', f.cart(shift.id, {
    fulfillmentMode: 'cod', delivery, note: 'GHN-PACKED', depositAmount: 0,
  }));
  assert.equal(made.status, 201, JSON.stringify(made.data));
  const [ship] = await f.db.select().from(deliveries);
  assert.ok(ship);
  const now = new Date().toISOString();
  await f.db.insert(packingSlips).values({ id: 'GHN-PACK', slipNo: 'GHN-PACK', orderId: ship.orderId, source: 'warehouse', sourceNote: 'Kho POS', status: 'packed', createdBy: 'mgr', createdAt: now, updatedAt: now });
  await postMoves(f.db, 'mgr', [{ sku: '00123', warehouseId: 'pos-wh', qty: -2, kind: 'issue', refType: 'packing_slip', refId: 'GHN-PACK' }]);

  await applyGhnStatus(f.env, ship.id, 'cancel', '2026-10-22T01:05:00Z');
  const [kept] = await f.db.select().from(deliveries);
  assert.deepEqual([kept!.status, kept!.trackingStatus], ['failed', 'cancel'], 'hàng đã rời kho theo phiếu xuất: phải đi luồng thu hồi');
});

test('GHN Lock: lấy hàng trừ kho một lần; giao xong hoàn tất nhưng chờ đối soát tiền GHN', async () => {
  const f = await setup(), shift = await f.open();
  const made = await f.call('/pos/checkout', f.emp, 'POST', f.cart(shift.id, {
    fulfillmentMode: 'cod', delivery, note: 'GHN-ABC1234', depositAmount: 0,
  }));
  assert.equal(made.status, 201, JSON.stringify(made.data));
  const [ship] = await f.db.select().from(deliveries);
  assert.equal(ship!.trackingCode, 'ABC1234');
  for (const status of ['in_transit','delivered','failed']) {
    const manual = await f.call('/deliveries/' + ship!.id + '/status', f.mgr, 'PUT', { status });
    assert.equal(manual.status, 409);
    assert.equal(manual.data.code, 'GHN_STATUS_MANAGED');
  }
  assert.equal((await f.db.select().from(stockBalances))[0]!.qty, 10, 'manual attempts never issue stock');
  assert.equal((await f.db.select().from(customerPayments)).length, 0);

  let ghnStatus = 'picked';
  f.env.ghnToken = 'test-ghn-token';
  f.env.ghnFetch = (async (_input, init) => {
    assert.equal((init?.headers as Record<string, string>).Token, 'test-ghn-token');
    assert.equal((init?.headers as Record<string, string>).ShopId, '6096731');
    assert.deepEqual(JSON.parse(String(init?.body)), { order_code: 'ABC1234' });
    return Response.json({ data: { order_code: 'ABC1234', is_partial_return:false,status: ghnStatus, updated_date: '2026-10-22T02:00:00Z' } });
  }) as typeof fetch;

  assert.deepEqual(await syncPosLockGhn(f.env), { ok: true, checked: 1, updated: 1, errors: [], blockedOrders:[], blockedOrdersTruncated:false });
  assert.equal((await f.db.select().from(deliveries))[0]!.status, 'in_transit');
  assert.equal((await f.db.select().from(salesOrders).where(eq(salesOrders.id, made.data.id)))[0]!.status, 'delivering');
  assert.equal((await f.db.select().from(stockBalances))[0]!.qty, 8, 'trừ kho lúc GHN đã lấy hàng');
  assert.equal((await f.db.select().from(customerPayments)).length, 0);

  await syncPosLockGhn(f.env);
  assert.equal((await f.db.select().from(stockBalances))[0]!.qty, 8, 'poll lặp không trừ kho lần hai');
  assert.equal((await f.db.select().from(stockMoves).where(eq(stockMoves.refId, ship!.id))).length, 1);

  ghnStatus = 'delivered';
  await syncPosLockGhn(f.env);
  assert.equal((await f.db.select().from(deliveries))[0]!.status, 'delivered');
  assert.equal((await f.db.select().from(salesOrders).where(eq(salesOrders.id, made.data.id)))[0]!.status, 'delivered');
  assert.equal((await f.db.select().from(stockBalances))[0]!.qty, 8, 'giao xong không trừ kho lại');
  const receipts = await f.db.select().from(customerPayments);
  assert.equal(receipts.length, 0, 'giao thành công không chứng minh tiền đã về ngân hàng');
  assert.equal((await syncPosLockGhn(f.env)).checked, 0, 'đơn hoàn thành không bị poll lại');
  assert.equal((await f.db.select().from(customerPayments)).length, 0, 'không tự ghi thu');
});

test('Webhook GHN cập nhật đúng vận đơn, xác thực token/shop và chống ghi kho/COD trùng', async () => {
  const f = await setup(), shift = await f.open();
  const made = await f.call('/pos/checkout', f.emp, 'POST', f.cart(shift.id, {
    fulfillmentMode: 'cod', delivery, note: 'GHN-WEBHOOK1', depositAmount: 0,
  }));
  assert.equal(made.status, 201, JSON.stringify(made.data));
  f.env.ghnWebhookToken = 'w'.repeat(40);
  const payload = { OrderCode: 'WEBHOOK1', Status: 'picked', ShopID: 6096731, Time: '2026-10-22T04:00:00Z', Type: 'Switch_status' };
  assert.equal((await f.call('/integrations/ghn/pos-lock/webhook?token=bad', '', 'POST', payload)).status, 401);
  assert.equal((await f.call('/integrations/ghn/pos-lock/webhook?token=' + 'w'.repeat(40), '', 'POST', { ...payload, ShopID: 999 })).status, 403);
  f.env.ghnMlShopId='7000123';
  await f.db.insert(webStoreOrders).values({id:'other-shop',source:'minhlong',externalId:'fixture',orderNo:'WEB_FIXTURE',registerId:f.registerId,status:'processing',ghnOrderCode:'WEBHOOK1',orderedAt:payload.Time,updatedAt:payload.Time});
  const collision=await f.call('/integrations/ghn/pos-lock/webhook?token='+'w'.repeat(40),'','POST',payload);
  assert.equal(collision.status,403);
  assert.equal((await f.db.select().from(stockBalances))[0]!.qty,10);
  await f.db.delete(webStoreOrders).where(eq(webStoreOrders.id,'other-shop'));
  const hook=(event:Record<string,unknown>)=>f.call('/integrations/ghn/pos-lock/webhook?token='+f.env.ghnWebhookToken,'','POST',{...payload,...event});
  for(const event of [{Type:'Update_fee'},{Type:'Update_cod'},{Type:'Update_weight'},{Type:''},{IsPartialReturn:true},{PartialReturnCode:'TEST-PART'},{Status:'delivered'}]){
    const response=await hook({Status:'delivered',...event});
    assert.equal(response.data.ignored,true,JSON.stringify(response.data));
  }
  assert.equal((await f.db.select().from(stockBalances))[0]!.qty,10);
  assert.equal((await f.db.select().from(customerPayments)).length,0);
  const picked = await f.call('/integrations/ghn/pos-lock/webhook?token=' + 'w'.repeat(40), '', 'POST', payload);
  assert.equal(picked.status, 200, JSON.stringify(picked.data));
  assert.equal((await hook({})).data.updated,0);
  assert.equal((await hook({Status:'picking',Time:'2026-10-22T03:00:00Z'})).data.updated,0);
  assert.equal((await f.db.select().from(deliveries))[0]!.status, 'in_transit');
  assert.equal((await f.db.select().from(stockBalances))[0]!.qty, 8);
  await f.call('/integrations/ghn/pos-lock/webhook?token=' + 'w'.repeat(40), '', 'POST', payload);
  assert.equal((await f.db.select().from(stockBalances))[0]!.qty, 8, 'GHN gửi lặp không trừ kho lần hai');
  const delivered = { ...payload, Status: 'delivered', IsPartialReturn:false, Time: '2026-10-22T05:00:00Z' };
  await f.call('/integrations/ghn/pos-lock/webhook?token=' + 'w'.repeat(40), '', 'POST', delivered);
  await f.call('/integrations/ghn/pos-lock/webhook?token=' + 'w'.repeat(40), '', 'POST', delivered);
  assert.equal((await f.db.select().from(customerPayments)).length, 0, 'webhook delivered kể cả lặp không tự ghi thu COD');
});

test('Đồng bộ GHN ngay trong CRM: cần quyền bán hàng nhanh, báo rõ khi chưa có token, bấm liên tục không gọi GHN lại', async () => {
  const { resetGhnSyncThrottle } = await import('../../src/modules/sales/api/pos-ghn-sync.ts');
  resetGhnSyncThrottle();
  const f = await setup(), shift = await f.open();
  assert.equal((await f.call('/pos/checkout', f.emp, 'POST', f.cart(shift.id, { fulfillmentMode: 'cod', delivery, note: 'GHN-XYZ9876', depositAmount: 0 }))).status, 201);
  const noToken = await f.call('/pos/ghn/sync', f.emp, 'POST', {});
  assert.equal(noToken.status, 503); assert.match(noToken.data.error, /GHN_API_TOKEN/);
  assert.equal((await f.call('/pos/ghn/sync', f.ncc, 'POST', {})).status, 403, 'NCC không được đồng bộ');
  let calls = 0;
  f.env.ghnToken = 'test-ghn-token';
  f.env.ghnFetch = (async () => { calls++; return Response.json({ data: { is_partial_return:false,status: 'delivered', updated_date: '2026-10-22T03:00:00Z' } }); }) as typeof fetch;
  const first = await f.call('/pos/ghn/sync', f.emp, 'POST', {});
  assert.equal(first.status, 200, JSON.stringify(first.data));
  assert.equal(first.data.checked, 1); assert.equal(first.data.updated, 1); assert.equal(first.data.cached, false);
  assert.equal((await f.db.select().from(deliveries))[0]!.status, 'delivered');
  const again = await f.call('/pos/ghn/sync', f.emp, 'POST', {});
  assert.equal(again.data.cached, true); assert.equal(calls, 1, 'trong 60 giây không gọi GHN lại');
  resetGhnSyncThrottle();
});

test('GHN hoàn hàng (đơn chưa cọc): không huỷ thẳng; thu hồi → duyệt huỷ đơn + chuyến thất bại → nhận hàng cộng kho một lần; GHN báo lại không xuất kho / ghi thu', async () => {
  const { salesOrderLines } = await import('../../src/modules/sales/schema.ts');
  const f = await setup(), shift = await f.open();
  const made = await f.call('/pos/checkout', f.emp, 'POST', f.cart(shift.id, { fulfillmentMode: 'cod', delivery, note: 'GHN-RET1234', depositAmount: 0 }));
  assert.equal(made.status, 201, JSON.stringify(made.data));
  let ghnStatus = 'picked';
  f.env.ghnToken = 'test-ghn-token';
  f.env.ghnFetch = (async () => Response.json({ data: { is_partial_return:false,status: ghnStatus, updated_date: '2026-10-22T02:00:00Z' } })) as typeof fetch;
  await syncPosLockGhn(f.env);
  assert.equal((await f.db.select().from(stockBalances))[0]!.qty, 8, 'GHN lấy hàng: trừ kho');
  ghnStatus = 'returned';
  await syncPosLockGhn(f.env);
  assert.equal((await f.db.select().from(deliveries))[0]!.status, 'failed');

  // Hàng đã rời kho: không huỷ thẳng để tự hoàn tồn – phải thu hồi và xác nhận nhận hàng thật.
  const cancelled = await f.call('/orders/' + made.data.id + '/status', f.mgr, 'PUT', { status: 'cancelled' });
  assert.equal(cancelled.status, 409); assert.equal(cancelled.data.code, 'RETURN_REQUIRED');
  const lines = await f.db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId, made.data.id));
  const req = await f.call('/pos/returns', f.emp, 'POST', { key: crypto.randomUUID(), orderId: made.data.id, shiftId: shift.id, reason: 'GHN hoàn hàng',
    lines: lines.map(l => ({ orderLineId: l.id, qty: l.qty })) });
  assert.equal(req.status, 201, JSON.stringify(req.data)); assert.equal(req.data.requestContext, 'after_issue');
  assert.equal((await f.call('/pos/returns/' + req.data.id + '/approve', f.mgr, 'POST', {})).status, 200);
  assert.equal((await f.db.select().from(salesOrders).where(eq(salesOrders.id, made.data.id)))[0]!.status, 'cancelled');
  assert.equal((await f.db.select().from(deliveries))[0]!.status, 'cancelled', 'chuyến thất bại cũng huỷ theo đơn');
  assert.equal((await syncPosLockGhn(f.env)).checked, 0, 'đơn đã huỷ không còn bị poll GHN');
  assert.equal((await f.db.select().from(stockBalances))[0]!.qty, 8, 'chưa nhận hàng thật: chưa cộng kho');
  assert.equal((await f.call('/pos/returns/' + req.data.id + '/receive', f.emp, 'POST', { shiftId: shift.id, confirmed: true })).status, 200);
  assert.equal((await f.db.select().from(stockBalances))[0]!.qty, 10, 'nhận hàng hoàn: kho về đủ');
  assert.equal((await f.call('/pos/returns/' + req.data.id + '/receive', f.emp, 'POST', { shiftId: shift.id, confirmed: true })).data.replayed, true);

  // Dù chuyến còn mở (dữ liệu cũ), GHN báo "delivered" trên đơn đã huỷ không được xuất kho lại hay ghi thu COD.
  await f.db.update(deliveries).set({ status: 'failed' });
  ghnStatus = 'delivered';
  await syncPosLockGhn(f.env);
  assert.equal((await f.db.select().from(stockBalances))[0]!.qty, 10, 'không trừ kho lần hai');
  assert.equal((await f.db.select().from(customerPayments)).length, 0, 'không ghi thu COD trên đơn đã huỷ');
  assert.equal((await f.db.select().from(deliveries))[0]!.status, 'failed');
});

test('COD đã thu cọc, GHN hoàn hàng: không huỷ thẳng; thu hồi → duyệt huỷ đơn → nhận hàng về kho → hoàn đúng số cọc', async () => {
  const { salesOrderLines } = await import('../../src/modules/sales/schema.ts');
  const f = await setup(), shift = await f.open();
  const made = await f.call('/pos/checkout', f.emp, 'POST', f.cart(shift.id, { fulfillmentMode: 'cod', delivery, note: 'GHN-DEP1234', depositAmount: 50000 }));
  assert.equal(made.status, 201, JSON.stringify(made.data));
  let ghnStatus = 'picked';
  f.env.ghnToken = 'test-ghn-token';
  f.env.ghnFetch = (async () => Response.json({ data: { is_partial_return:false,status: ghnStatus, updated_date: '2026-10-22T02:00:00Z' } })) as typeof fetch;
  await syncPosLockGhn(f.env);
  assert.equal((await f.db.select().from(stockBalances))[0]!.qty, 8, 'GHN lấy hàng: trừ kho');
  ghnStatus = 'returned'; await syncPosLockGhn(f.env);

  const cancel = await f.call('/orders/' + made.data.id + '/status', f.mgr, 'PUT', { status: 'cancelled' });
  assert.equal(cancel.status, 409); assert.equal(cancel.data.code, 'COD_DEPOSIT_RECOVER', 'chỉ đường sang thu hồi');

  const view = (await f.call('/pos/returns?orderId=' + made.data.id, f.emp)).data;
  assert.equal(view.recoveringIssued, true, 'đơn COD đã xuất chưa giao được thu hồi');
  const lines = await f.db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId, made.data.id));
  const req = await f.call('/pos/returns', f.emp, 'POST', { key: crypto.randomUUID(), orderId: made.data.id, shiftId: shift.id, reason: 'GHN hoàn hàng',
    lines: lines.map(l => ({ orderLineId: l.id, qty: l.qty })) });
  assert.equal(req.status, 201, JSON.stringify(req.data)); assert.equal(req.data.requestContext, 'after_issue');
  assert.equal((await f.call('/pos/returns/' + req.data.id + '/approve', f.mgr, 'POST', {})).status, 200);
  assert.equal((await f.db.select().from(salesOrders).where(eq(salesOrders.id, made.data.id)))[0]!.status, 'cancelled');
  assert.equal((await f.db.select().from(deliveries))[0]!.status, 'cancelled');
  const got = await f.call('/pos/returns/' + req.data.id + '/receive', f.emp, 'POST', { shiftId: shift.id, confirmed: true });
  assert.equal(got.status, 200, JSON.stringify(got.data));
  assert.equal((await f.db.select().from(stockBalances))[0]!.qty, 10, 'nhận hàng hoàn: kho về đủ');
  const refund = (amount: number) => f.call('/pos/returns/' + req.data.id + '/refund', f.emp, 'POST', { key: crypto.randomUUID(), shiftId: shift.id, confirmed: true, amount, method: 'cash' });
  assert.equal((await refund(50001)).status, 409, 'không hoàn quá số cọc đã thu');
  assert.equal((await refund(50000)).status, 201);
  // Đơn đã huỷ: GHN báo lại không xuất kho / ghi thu.
  ghnStatus = 'delivered'; await syncPosLockGhn(f.env);
  assert.equal((await f.db.select().from(stockBalances))[0]!.qty, 10);
});

test('thu hồi COD chờ duyệt mà đơn kịp giao tới khách: không duyệt được (không huỷ đơn đã giao)', async () => {
  const { salesOrderLines } = await import('../../src/modules/sales/schema.ts');
  const f = await setup(), shift = await f.open();
  const made = await f.call('/pos/checkout', f.emp, 'POST', f.cart(shift.id, { fulfillmentMode: 'cod', delivery, note: 'GHN-LATE123', depositAmount: 0 }));
  f.env.ghnToken = 'test-ghn-token';
  f.env.ghnFetch = (async () => Response.json({ data: { status: 'picked', updated_date: '2026-10-22T02:00:00Z' } })) as typeof fetch;
  await syncPosLockGhn(f.env);
  const lines = await f.db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId, made.data.id));
  const req = await f.call('/pos/returns', f.emp, 'POST', { key: crypto.randomUUID(), orderId: made.data.id, shiftId: shift.id, reason: 'Tưởng GHN hoàn',
    lines: lines.map(l => ({ orderLineId: l.id, qty: l.qty })) });
  assert.equal(req.status, 201, JSON.stringify(req.data));
  await f.db.update(salesOrderLines).set({ deliveredQty: lines[0]!.qty }).where(eq(salesOrderLines.id, lines[0]!.id));
  const approve = await f.call('/pos/returns/' + req.data.id + '/approve', f.mgr, 'POST', {});
  assert.equal(approve.status, 409); assert.equal(approve.data.code, 'ORDER_DELIVERED');
  assert.notEqual((await f.db.select().from(salesOrders).where(eq(salesOrders.id, made.data.id)))[0]!.status, 'cancelled');
});

test('GHN callback preserves historical COD receipts unchanged',async()=>{
 const f=await setup(),shift=await f.open();
 const made=await f.call('/pos/checkout',f.emp,'POST',f.cart(shift.id,{fulfillmentMode:'cod',delivery,note:'GHN-LEGACY1',depositAmount:0}));
 assert.equal(made.status,201);
 const [ship]=await f.db.select().from(deliveries);assert.ok(ship);
 await f.db.insert(customerPayments).values({id:'legacy',orderId:made.data.id,deliveryId:ship.id,customerId:f.customerId,amount:194400,method:'other',paymentSource:'ghn_cod',paidAt:'2026-10-22',createdBy:'emp',createdAt:'2026-10-22T00:00:00Z'});
 const before=await f.db.select().from(customerPayments);
 const {applyGhnStatus}=await import('../../src/modules/sales/api/pos-ghn-sync.ts');
 await applyGhnStatus(f.env,ship.id,'delivered','2026-10-22T01:00:00Z');
 assert.deepEqual(await f.db.select().from(customerPayments),before);
});


for(const [register,shopId] of [['LocknLock',6096731],['Showroom Minh Long',885001]] as const){
  test(register+' POS: undated poll cannot suppress a dated GHN delivery',async()=>{
    const f=await setup(),shift=await f.open();
    await f.db.update(posRegisters).set({name:register}).where(eq(posRegisters.id,f.registerId));
    const made=await f.call('/pos/checkout',f.mgr,'POST',f.cart(shift.id,{fulfillmentMode:'cod',delivery,note:'GHN-CLOCKFIX',depositAmount:0}));
    assert.equal(made.status,201,JSON.stringify(made.data));
    f.env.ghnToken='fixture-lock';f.env.ghnMlToken='fixture-ml';f.env.ghnMlShopId='885001';
    f.env.ghnWebhookToken='w'.repeat(40);
    f.env.ghnFetch=async()=>Response.json({data:{status:'picked'}});
    const reportedAt=new Date(Date.now()-5000).toISOString();
    const poll=await syncPosLockGhn(f.env);assert.equal(poll.updated,1,JSON.stringify(poll));
    const [before]=await f.db.select().from(deliveries);assert.equal(before!.trackingUpdatedAt,null);
    const result=await f.call('/integrations/ghn/pos-lock/webhook?token='+f.env.ghnWebhookToken,'','POST',{Type:'Switch_status',ShopID:shopId,OrderCode:before!.trackingCode,Status:'delivered',Time:reportedAt,IsPartialReturn:false});
    assert.equal(result.data.updated,1,JSON.stringify(result.data));
    const [after]=await f.db.select().from(deliveries);
    assert.equal(after!.status,'delivered');assert.equal(after!.trackingUpdatedAt,reportedAt);
  });
}
