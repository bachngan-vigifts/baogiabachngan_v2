import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import type { Sql } from 'postgres';
import {createTestDb} from '../helpers/postgres.ts';

const gate=readFileSync('scripts/sql/assert-pos-promotion-programs.sql','utf8');
test('POS promotion gate is read-only/repeatable and rejects missing/partial schema without repair',async()=>{
 const {client}=await createTestDb();
 const reserved=process.env.TEST_PG_URL ? await (client as unknown as {sql:Sql}).sql.reserve() : null;
 const exec=async (query:string)=>{if(reserved) await reserved.unsafe(query).simple(); else await client.exec(query);};
 try {
 for(let i=0;i<2;i++){
  await exec('begin read only');
  try {await exec(gate);} finally {await exec('rollback');}
 }
 const dropJson='alter table pos_promotion_programs drop constraint chk_pos_promotion_programs_json';
 const addJson='alter table pos_promotion_programs add constraint chk_pos_promotion_programs_json check';
 for(const mutation of [
  'alter table pos_promotion_programs drop column programs',
  dropJson,
  `${dropJson}; ${addJson} (true)`,
  `${dropJson}; ${addJson} (programs is null or jsonb_typeof(programs)='array') not valid`,
  'drop table pos_promotion_programs',
  'alter table pos_promotion_programs drop column revision',
  'alter table pos_promotion_programs disable row level security',
  'alter table pos_promotion_programs drop constraint pos_promotion_programs_pkey',
  'alter table pos_promotion_programs drop constraint pos_promotion_programs_gift_sku_fkey',
  'alter table pos_promotion_programs drop constraint chk_pos_promotion_values',
 ]){
  const expected=mutation.startsWith(dropJson) ? /20261223072000_pos_promotion_tiers.sql/ : /20261113054030_pos_promotion_programs.sql/;
  await exec('begin');
  try{
   await exec(mutation); await exec('savepoint broken');
   await assert.rejects(exec(gate),expected);
   await exec('rollback to savepoint broken');
   // Repeating a failed gate must not repair the deliberately broken schema.
   await assert.rejects(exec(gate),expected);
  }finally{await exec('rollback');}
 }
 } finally {reserved?.release();}
});

test('API deployment checks promotion tiers before publishing without reapplying them',()=>{
 const workflow=readFileSync('.github/workflows/deploy-api.yml','utf8');
 assert.doesNotMatch(workflow,/20261223072000_pos_promotion_tiers/);
 const check=workflow.indexOf('--rawfile query scripts/sql/assert-pos-promotion-programs.sql');
 assert.ok(check>=0 && check<workflow.indexOf('supabase functions deploy'));
});
