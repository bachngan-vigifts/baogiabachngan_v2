import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {createTestDb} from '../helpers/postgres.ts';
const gate=readFileSync(new URL('../../scripts/sql/assert-store-manager-payroll.sql',import.meta.url),'utf8');
const migration=readFileSync(new URL('../../migrations/postgres/20261203090000_store_manager_payroll.sql',import.meta.url),'utf8');
test('CHT gate blocks old schema and disabled RLS; new migration is repeatable',async()=>{
 const {client}=await createTestDb();await client.exec(gate);await client.exec(migration);await client.exec(gate);
 await client.exec('BEGIN; DROP TABLE hr_store_manager_months');
 await assert.rejects(client.exec(gate),/DUYỆT MIGRATION/);await client.exec('ROLLBACK');
 await client.exec('BEGIN; ALTER TABLE hr_store_manager_months DISABLE ROW LEVEL SECURITY');
 await assert.rejects(client.exec(gate),/RLS/);await client.exec('ROLLBACK');await client.exec(gate);
});
