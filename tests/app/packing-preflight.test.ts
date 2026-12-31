import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

test('packing release checks refuse unknown roles and failed or invalid responses',()=>{
 const dir=mkdtempSync(join(tmpdir(),'packing-check-'));
 try{
  const mock=join(dir,'curl');
  writeFileSync(mock,`#!/bin/bash
set -eu
jq -er '.query' > "$CAPTURE"
case "$RESULT" in
 good) echo '[{"packing_preflight_ok":true}]';;
 bad) echo '[{"packing_preflight_ok":false}]';;
 html) echo '<html/>';;
 *) exit 22;;
esac
`,{mode:0o700});
  const capture=join(dir,'query');
  const run=(role:string,result='good',canary='',extra='')=>{
    const r=spawnSync('bash',['-c','curl() { bash "$MOCK"; }; source scripts/check-packing-handoff.sh'],{encoding:'utf8',env:{
     MOCK:mock,PATH:'/usr/bin:/bin',PROJECT_REF:'fake',SUPABASE_ACCESS_TOKEN:'local-fake-only',
     PACKING_PRIMARY_ROLE:role,POOLER_CANARY_URL:canary,PACKING_CANARY_ROLE:extra,RESULT:result,CAPTURE:capture}});
    assert.doesNotMatch(r.stdout+r.stderr,/local-fake-only/);
    return r.status;
  };
  for(const role of ['','a"','a;','a b'])assert.notEqual(run(role),0);
  for(const result of ['bad','html','forbidden'])assert.notEqual(run('writer',result),0);
  assert.notEqual(run('writer','good','test'),0);
  assert.equal(run('writer','good','test','second'),0);
  const sql=readFileSync(capture,'utf8');
  assert.ok(sql.startsWith('BEGIN READ ONLY;'));
  assert.match(sql,/SET LOCAL ROLE "writer";/);assert.match(sql,/SET LOCAL ROLE "second";/);
  const workflow=readFileSync('.github/workflows/deploy-api.yml','utf8');
  const gate='run: bash scripts/check-packing-handoff.sh';
  assert.ok(workflow.indexOf(gate)>0&&workflow.indexOf(gate)<workflow.indexOf('supabase secrets set'));
  assert.ok(workflow.lastIndexOf(gate)>workflow.indexOf('supabase secrets set')&&workflow.lastIndexOf(gate)<workflow.indexOf('run: node scripts/build-edge-bundle'));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
