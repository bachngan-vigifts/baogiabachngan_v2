import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTestDb } from '../helpers/postgres.ts';
import { netUnitPrice } from '../../src/modules/integrations/domain/sapo-docs.ts';

const script = readFileSync(new URL('../../scripts/sql/repair-sapo-purchase-net-price.sql', import.meta.url), 'utf8');

test('script sửa giá nhập Sapo cho ra đúng giá như netUnitPrice, chạy lại không đổi gì; mặc định ROLLBACK', async () => {
  assert.match(script.trim(), /ROLLBACK; -- đổi thành COMMIT/);
  const { client } = await createTestDb();
  const items = [
    { sku: 'A', quantity: 60, price: 70000, excluded_tax_price: 70000, tax_included: false, applied_discount: { amount: 1050000, value: 25, value_type: 'percentage' } },
    { sku: 'B', quantity: 4, price: 1705000, excluded_tax_price: 1550000, tax_included: true, applied_discount: null, discount_allocation: 1295800, excluded_discount_allocation: 1178000 },
    { sku: 'C', quantity: 2, price: 5000 },
  ];
  await client.query(`insert into sapo_inventory_docs(id,kind,sapo_id,data,synced_at) values('purchase_order:1','purchase_order','1',$1,'2026-11-01T00:00:00Z')`, [JSON.stringify({ id: 1, line_items: items })]);
  for (const [i, it] of items.entries())
    await client.query(`insert into product_movements(id,ref_key,sku,kind,qty,unit_price,occurred_at,recorded_at) values($1,$2,$3,'purchase',$4,$5,'2026-11-01T00:00:00Z','2026-11-01T00:00:00Z')`,
      ['m' + i, `sapo:purchase_order:1:${i + 1}`, it.sku, it.quantity, it.price]);
  const run = async () => { await (client as any).exec(script.replace(/ROLLBACK; -- đổi thành COMMIT[^\n]*\n?$/, 'COMMIT;')); };
  await run();
  const rows = (await client.query<{ sku: string; unit_price: number }>(`select sku, unit_price from product_movements order by sku`)).rows;
  assert.deepEqual(rows.map(r => [r.sku, Number(r.unit_price)]), items.map(it => [it.sku, netUnitPrice(it, it.quantity)]));
  assert.deepEqual(rows.map(r => Number(r.unit_price)), [52500, 1255500, 5000]);
  await run();
  assert.deepEqual((await client.query<{ unit_price: number }>(`select unit_price from product_movements order by sku`)).rows.map(r => Number(r.unit_price)), [52500, 1255500, 5000]);
});
