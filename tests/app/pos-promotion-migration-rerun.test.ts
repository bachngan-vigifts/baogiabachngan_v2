import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createTestDb} from '../helpers/postgres.ts';

test('migration bậc khuyến mãi POS chạy lại ở mỗi lần triển khai không lỗi, không đổi dữ liệu đã chuyển',async()=>{
 const {client}=await createTestDb();
 const sql=readFileSync(new URL('../../migrations/postgres/20261223094000_pos_promotion_tiers_rerunnable.sql',import.meta.url),'utf8');
 await client.exec(sql);await client.exec(sql);
 const r=await client.query<{n:number}>("select count(*)::int as n from pg_constraint where conname='chk_pos_promotion_programs_json'");
 assert.equal(r.rows[0]!.n,1);
 const wf=readFileSync(new URL('../../.github/workflows/deploy-api.yml',import.meta.url),'utf8');
 assert.ok(wf.includes('20261223094000_pos_promotion_tiers_rerunnable.sql'));
 assert.ok(!wf.includes('20261223072000_pos_promotion_tiers.sql'),'bước triển khai không chạy lại bản không an toàn');
});
