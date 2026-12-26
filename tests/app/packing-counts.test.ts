import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eq, sql } from 'drizzle-orm';
import { adjustmentFixture } from '../helpers/packing-adjustment-fixture.ts';
import { packingSlips, packingSlipLines, salesOrderLines } from '../../src/modules/sales/schema.ts';

test('Count the remaining shipment by line, even with repeated SKU; reject stale counts without issuing stock', async () => {
  const f = await adjustmentFixture();
  const now = new Date().toISOString();
  // The first 10 of 20 units are already packed. This slip covers another 5.
  await f.db.insert(packingSlips).values({id:'next',slipNo:'DG-NEXT',orderId:'adjust-order',status:'sent',
    totalQty:5,createdBy:'emp',createdAt:now,updatedAt:now,sentBy:'emp',sentAt:now,revision:1});
  await f.db.insert(packingSlipLines).values([2,3].map((qty,i) => ({
    id:'part'+i,slipId:'next',orderLineId:'adjust-line',sku:'PACK-ADJUST',name:'Bộ',unit:'Bộ',qty,
  })));
  const check={total:4,packingDate:'2025-04-30',printedDates:{part0:'2024-02-29',part1:'2025-04-01'},countConfirmed:true,dateConfirmed:true};
  const confirm = (pickedCounts: object, expectedRevision = 1, cartonCheck:unknown=check) => f.call('/packing/next/confirm', f.kho, 'POST', {
    warehouseId:'adjust-wh', expectedWarehouseId:'adjust-wh', photos:['data:image/jpeg;base64,YW5o'], pickedCounts, expectedRevision, cartonCheck,
  });
  const counts = {part0:2,part1:3};
  assert.equal((await confirm({part0:3,part1:2})).status,409);
  assert.equal((await confirm(counts,0)).status,409);
  for(const invalid of [null,...[0,-1,1.5,'3',Number.MAX_SAFE_INTEGER+1].map(total=>({...check,total})),
    {...check,packingDate:'2099-12-31'},{...check,packingDate:'2025-02-29'},
    {...check,countConfirmed:false},{...check,dateConfirmed:'true'},
    ...[{part0:'2024-02-29'}, {...check.printedDates,part2:'2025-04-01'}, {...check.printedDates,part1:'2025-04-31'}].map(printedDates=>({...check,printedDates}))]){
    const bad=await confirm(counts,1,invalid);
    assert.equal(bad.status,400);assert.match(bad.data.code,/^(CARTON_|PACKING_DATE)/);
  }
  if (process.env.TEST_PG_URL) {
    // Pause the real confirmation between its first read and its ledger lock.
    let pending!: ReturnType<typeof confirm>;
    await f.db.transaction(async tx => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('stock_holds'))`);
      pending = confirm(counts);
      for (let i=0;i<200;i++) {
        const waiting = await tx.select({pid:sql<number>`pid`}).from(sql`pg_locks`).where(sql`not granted and pg_backend_pid() = any(pg_blocking_pids(pid))`);
        if (waiting.length) break;
        assert.ok(i<199,'confirmation did not reach lock');
        await new Promise(resolve => setTimeout(resolve,10));
      }
      await tx.update(packingSlipLines).set({qty:4}).where(eq(packingSlipLines.id,'part1'));
    });
    assert.equal((await pending).status,409);
    await f.db.update(packingSlipLines).set({qty:3}).where(eq(packingSlipLines.id,'part1'));
  }
  assert.equal(await f.balance(),40);
  const before = (await f.call('/packing/next',f.kho)).data;
  assert.equal(before.slip.status,'sent');
  assert.equal(before.photos.length,0);assert.equal(before.cartonCheck,null);
  assert.equal((await confirm(counts)).status,200);
  assert.equal((await confirm(counts)).status,409);
  assert.equal(await f.balance(),35);
  const saved=(await f.call('/packing/next',f.kho)).data;
  assert.deepEqual(saved.cartonCheck,{...check,quantities:counts});
  assert.notEqual(saved.slip.packedAt,check.packingDate);
  const [line] = await f.db.select().from(salesOrderLines).where(eq(salesOrderLines.id,'adjust-line'));
  assert.equal(line?.qty,20);
});
