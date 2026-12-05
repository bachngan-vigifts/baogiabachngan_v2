import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
// @ts-expect-error – plain ESM build script without type declarations
import {buildEdgeBundle,MAX_BYTES} from '../../scripts/build-edge-bundle.mjs';
test('Edge Function bundles into one file under the Supabase upload limit, importing only deno.json packages',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'edge-bundle-'));
 try{
  const r=await buildEdgeBundle(dir);
  assert(r.bytes>500_000&&r.bytes<MAX_BYTES,`bundle size ${r.bytes}`);
  const declared=Object.keys(JSON.parse(readFileSync('supabase/functions/baogia-v2-api/deno.json','utf8')).imports);
  for(const i of r.imports)assert(i.startsWith('node:')||declared.includes(i),i);
  const config=readFileSync(join(dir,'supabase','config.toml'),'utf8');
  assert.match(config,/entrypoint = "\.\/functions\/baogia-v2-api\/index\.js"/);assert.match(config,/verify_jwt = false/);
  const code=readFileSync(join(r.out,'index.js'),'utf8');
  assert.match(code,/Deno\.serve\(/);assert.doesNotMatch(code,/import\.meta\.(url|dirname)/,'bundled code must not depend on its own file location');
 }finally{rmSync(dir,{recursive:true,force:true});}
});
