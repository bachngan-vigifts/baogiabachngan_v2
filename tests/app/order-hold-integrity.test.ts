import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createTestDb} from '../helpers/postgres.ts';

test('hold preflight is read-only and rejects missing quantity or idempotency guards',async()=>{
  const {client}=await createTestDb();
  const gate=readFileSync(new URL('../../scripts/sql/assert-order-hold-integrity.sql',import.meta.url),'utf8');
  await client.exec('BEGIN READ ONLY;'+gate+'ROLLBACK;');
  await client.exec('DROP INDEX public.uq_order_stock_holds_key');
  await assert.rejects(client.exec(gate),/Missing unique/);
  await client.exec('ALTER TABLE public.order_stock_holds DROP CONSTRAINT order_stock_holds_qty_check');
  await assert.rejects(client.exec(gate),/Missing validated/);
});
