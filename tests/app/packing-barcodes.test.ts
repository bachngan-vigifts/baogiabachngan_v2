import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adjustmentFixture } from '../helpers/packing-adjustment-fixture.ts';
import { productBarcodes, products } from '../../src/modules/catalog/schema.ts';
import { packingSlipLines, salesOrderLines } from '../../src/modules/sales/schema.ts';

test('GET /packing/:id: mỗi dòng có barcodes (mảng, sắp xếp, không trùng); SKU không có mã vạch trả []', async () => {
  const f = await adjustmentFixture(), now = new Date().toISOString();
  await f.db.insert(products).values({ sku: 'PACK-NOCODE', name: 'Không mã vạch', unit: 'Cái', updatedAt: now });
  await f.db.insert(salesOrderLines).values({ id: 'nocode-line', orderId: 'adjust-order', lineNo: 2, sku: 'PACK-NOCODE', name: 'Không mã vạch', unit: 'Cái', qty: 1, unitPrice: 0, amount: 0 });
  await f.db.insert(packingSlipLines).values({ id: 'nocode-slip-line', slipId: 'adjust-slip', orderLineId: 'nocode-line', sku: 'PACK-NOCODE', name: 'Không mã vạch', unit: 'Cái', qty: 1 });
  await f.db.insert(productBarcodes).values([{ barcode: '8938505974194', sku: 'PACK-ADJUST' }, { barcode: '0012345678905', sku: 'PACK-ADJUST' }]);
  const view = await f.read();
  const byId = Object.fromEntries(view.lines.map((l: { id: string }) => [l.id, l]));
  assert.deepEqual(byId['adjust-slip-line'].barcodes, ['0012345678905', '8938505974194']);
  assert.deepEqual(byId['nocode-slip-line'].barcodes, []);
  assert.equal(byId['adjust-slip-line'].sku, 'PACK-ADJUST', 'các trường cũ giữ nguyên');
  assert.equal(typeof byId['adjust-slip-line'].suggestion, 'string');
});
