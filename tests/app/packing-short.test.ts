import { test } from 'node:test';
import assert from 'node:assert/strict';
import { and, eq } from 'drizzle-orm';
import { adjustmentFixture } from '../helpers/packing-adjustment-fixture.ts';
import { packingSlips, packingSlipLines, salesOrders } from '../../src/modules/sales/schema.ts';
import { auditLogs } from '../../src/core/db/schema.ts';
import { webNotifications } from '../../src/modules/notifications/schema.ts';

// Kho đóng thiếu: xác nhận theo SL thực, chỉ trừ kho đúng số đã đóng, phần thiếu trở lại "chưa đóng" và Sale được báo.
async function shortFixture() {
  const f = await adjustmentFixture();
  const now = new Date().toISOString();
  // 10/20 đã đóng ở phiếu cũ; phiếu này xin 2 + 3 = 5.
  await f.db.insert(packingSlips).values({id:'short',slipNo:'DG-SHORT',orderId:'adjust-order',status:'sent',
    totalQty:5,createdBy:'emp',createdAt:now,updatedAt:now,sentBy:'emp',sentAt:now,revision:1});
  await f.db.insert(packingSlipLines).values([2,3].map((qty,i) => ({
    id:'s'+i,slipId:'short',orderLineId:'adjust-line',sku:'PACK-ADJUST',name:'Bộ',unit:'Bộ',qty,
  })));
  const check={total:1,packingDate:'2025-04-30',printedDates:{s0:'2025-04-30',s1:'2025-04-30'},countConfirmed:true,dateConfirmed:true};
  const confirm=(pickedCounts:object,extra:object={})=>f.call('/packing/short/confirm',f.kho,'POST',{
    warehouseId:'adjust-wh',expectedWarehouseId:'adjust-wh',photos:['data:image/jpeg;base64,YW5o'],pickedCounts,expectedRevision:1,cartonCheck:check,shortConfirm:true,...extra,
  });
  return {...f,confirm};
}

test('Kho confirms a short slip: stock issued for actual qty only, slip lines rewritten, audit + Sale notice', async () => {
  const f = await shortFixture();
  assert.equal(await f.balance(), 40);
  const cartonCheck = {total:2,packingDate:'2026-12-26',printedDates:{s0:'2026-12-24',s1:'2026-12-25'},countConfirmed:true,dateConfirmed:true};
  const res = await f.confirm({s0:2,s1:1}, {cartonCheck});
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(await f.balance(), 37, 'only the 3 packed units leave the warehouse');
  const [slip] = await f.db.select().from(packingSlips).where(eq(packingSlips.id,'short'));
  assert.equal(slip?.status, 'packed'); assert.equal(slip?.totalQty, 3);
  const lines = await f.db.select().from(packingSlipLines).where(eq(packingSlipLines.slipId,'short'));
  assert.deepEqual(Object.fromEntries(lines.map(l=>[l.id,l.qty])), {s0:2,s1:1});
  const [audit] = await f.db.select().from(auditLogs).where(and(eq(auditLogs.entityId,'short'),eq(auditLogs.action,'packing_short')));
  assert.deepEqual(JSON.parse(audit!.data).lines.map((l:{id:string;planned:number;actual:number})=>[l.id,l.planned,l.actual]), [['s1',3,1]]);
  const notes = await f.db.select().from(webNotifications).where(eq(webNotifications.eventType,'packing_done'));
  assert.ok(notes.some(n => n.title === 'Kho đóng thiếu hàng' && n.body.includes('PACK-ADJUST thiếu 2 Bộ')), JSON.stringify(notes.map(n=>n.title+' '+n.body)));
  const saved = (await f.call('/packing/short', f.kho)).data;
  assert.deepEqual(saved.cartonCheck.quantities, {s0:2,s1:1});
  assert.equal(saved.cartonCheck.packingDate, cartonCheck.packingDate);
  assert.deepEqual(saved.cartonCheck.printedDates, cartonCheck.printedDates);
});

test('Short confirm rejects zero, over, nothing-short, and POS orders; strict confirm stays exact', async () => {
  const f = await shortFixture();
  for (const counts of [{s0:2,s1:0},{s0:3,s1:1},{s0:2,s1:3},{s0:2},{s0:2,s1:1.0005}]) {
    const bad = await f.confirm(counts);
    assert.equal(bad.status, 400, JSON.stringify(counts)); assert.equal(bad.data.code, 'SHORT_COUNTS');
  }
  // Without shortConfirm the old exact rule holds.
  assert.equal((await f.confirm({s0:2,s1:1},{shortConfirm:undefined})).status, 409);
  await f.db.update(salesOrders).set({channel:'pos'}).where(eq(salesOrders.id,'adjust-order'));
  const pos = await f.confirm({s0:2,s1:1});
  assert.equal(pos.status, 409); assert.equal(pos.data.code, 'SHORT_NOT_ALLOWED');
  assert.equal(await f.balance(), 40, 'nothing issued by rejected attempts');
});
