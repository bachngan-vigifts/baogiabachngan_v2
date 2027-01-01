import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
test('stocktake migration is additive, repeatable, private; gate detects missing schema and role grants',async()=>{
 const db=new PGlite();try{await db.waitReady;await db.exec('CREATE TABLE staff_members(id text primary key); CREATE TABLE inventory_adjustments(id text primary key); CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; ALTER DEFAULT PRIVILEGES GRANT ALL ON TABLES TO service_role;');
 const workflow=readFileSync(new URL('../../.github/workflows/deploy-api.yml',import.meta.url),'utf8');assert.ok(workflow.indexOf('scripts/sql/assert-stocktake-workspace.sql')>0);assert.ok(workflow.indexOf('scripts/sql/assert-stocktake-workspace.sql')<workflow.indexOf('supabase secrets set'),'gate runs before secrets/deploy');
 const gate=readFileSync(new URL('../../scripts/sql/assert-stocktake-workspace.sql',import.meta.url),'utf8'),migration=readFileSync(new URL('../../migrations/postgres/20261124043000_stocktake_workspace.sql',import.meta.url),'utf8');
 const file='20270101070000_stocktake_report_period.sql';
 const period=readFileSync(new URL('../../migrations/postgres/'+file,import.meta.url),'utf8');
 assert.ok(!workflow.includes(file),'the period migration remains manual');
 await assert.rejects(db.exec(gate),/missing inventory_stocktake_states/);
 await db.exec(migration);
 const blocked=(reason='nullable text')=>assert.rejects(db.exec(gate),
  (e:Error)=>e.message.includes(file)&&e.message.includes(reason));
 await blocked();
 const alter='ALTER TABLE public.inventory_stocktake_states ';
 // Isolate the wrong type even with the correct CHECK.
 await db.exec(period.replace('report_period text','report_period varchar(7)'));
 await blocked();
 await db.exec(alter+'DROP COLUMN report_period');
 await db.exec(period);
 await db.exec(gate);
 await db.exec(migration);
 await db.exec(period);
 await db.exec('BEGIN READ ONLY');
 await db.exec(gate);
 await db.exec('ROLLBACK');
 await db.exec(alter+'ALTER COLUMN report_period SET NOT NULL');
 await blocked();
 await db.exec(alter+'ALTER COLUMN report_period DROP NOT NULL');
 const dropCheck=alter+'DROP CONSTRAINT inventory_stocktake_states_report_period_check';
 await db.exec(dropCheck);
 await blocked('validated');
 await db.exec(alter+'ADD CONSTRAINT inventory_stocktake_states_report_period_check CHECK (report_period IS NULL OR true)');
 await blocked('validated');
 await db.exec(dropCheck);
 await db.exec(alter+"ADD CONSTRAINT period_format CHECK (report_period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$') NOT VALID");
 await blocked('validated');
 await db.exec(alter+'VALIDATE CONSTRAINT period_format');
 await db.exec(gate);
 assert.equal((await db.query<{allowed:boolean}>("select has_table_privilege('anon','inventory_stocktake_commands','SELECT') as allowed")).rows[0]!.allowed,false);
 assert.equal((await db.query<{allowed:boolean}>("select has_table_privilege('service_role','inventory_stocktake_commands','DELETE') as allowed")).rows[0]!.allowed,false);
 }finally{await db.close();}
});
