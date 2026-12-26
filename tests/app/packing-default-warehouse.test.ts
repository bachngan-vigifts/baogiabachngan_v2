import {confirmCartons} from '../helpers/confirm-cartons.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { adjustmentFixture } from '../helpers/packing-adjustment-fixture.ts';
import { warehouses } from '../../src/modules/catalog/schema.ts';
import { packingSlips, salesContracts, salesOrders } from '../../src/modules/sales/schema.ts';

test('Kho sees only the available mandatory issue warehouse for CRM orders and contracts', async () => {
  const f = await adjustmentFixture();
  const read = async () => (await f.call('/packing/adjust-slip', f.kho)).data;
  const now = new Date().toISOString();
  assert.ok(!('fixedIssueWarehouse' in await read()));
  await f.db.update(packingSlips).set({ status: 'sent', stockWarehouseId: null }).where(eq(packingSlips.id, 'adjust-slip'));
  const expected = { id: 'adjust-wh', name: 'Kho điều chỉnh thử' };
  assert.deepEqual((await read()).fixedIssueWarehouse, expected);
  await f.db.insert(salesContracts).values({ id: 'ct', orderId: 'adjust-order', contractNo: 'HD-TEST',
    legalEntity: 'BN', createdBy: 'mgr', createdAt: now, updatedAt: now });
  const contract = await read();
  assert.equal(contract.order.contractNo, 'HD-TEST');
  assert.equal(contract.canOpenOrder, false);
  assert.deepEqual(contract.fixedIssueWarehouse, expected);
  await f.db.update(warehouses).set({ stockPrivate: true }).where(eq(warehouses.id, expected.id));
  assert.equal((await read()).fixedIssueWarehouse, null);
  assert.deepEqual((await f.read()).fixedIssueWarehouse, expected);
  const confirm = () => confirmCartons(f.call,'/packing/adjust-slip/confirm', f.kho, 'POST', {
    warehouseId: expected.id, expectedWarehouseId: expected.id, photos: ['data:image/jpeg;base64,YW5o'],
  });
  assert.equal((await confirm()).status, 403);
  await f.db.update(warehouses).set({ active: false }).where(eq(warehouses.id, expected.id));
  assert.equal((await f.read()).fixedIssueWarehouse, null);
  await f.db.update(salesOrders).set({ warehouseId: null }).where(eq(salesOrders.id, 'adjust-order'));
  assert.ok(!('fixedIssueWarehouse' in await read()));
  await f.db.update(warehouses).set({active:true, stockPrivate:false}).where(eq(warehouses.id, expected.id));
  assert.equal((await confirm()).status, 409);
  assert.equal((await read()).slip.status, 'sent');
  assert.equal(await f.balance(), 40);
});
