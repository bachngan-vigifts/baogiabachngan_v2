#!/usr/bin/env node
// Đóng gói Edge Function baogia-v2-api thành MỘT file JS trước khi triển khai.
// Lý do: Supabase giới hạn mã nguồn tải lên 5 MB; tải từng file .ts (hơn 500 file, ~4,6 MB) đã chạm trần.
// Rút gọn tên biến nội bộ, giữ tên hàm và lớp khi chạy. Deno nạp các gói npm qua deno.json.
// Dùng: node scripts/build-edge-bundle.mjs <thư mục làm việc>  →  <dir>/supabase/{config.toml,functions/baogia-v2-api/{index.js,deno.json}}
// Triển khai: supabase functions deploy baogia-v2-api --use-api --workdir <dir> ...
import {build} from 'esbuild';
import {mkdirSync,readFileSync,rmSync,statSync,writeFileSync,copyFileSync} from 'node:fs';
import {join,resolve} from 'node:path';

const NAME='baogia-v2-api';
const root=resolve(import.meta.dirname,'..');
const source=join(root,'supabase','functions',NAME);
/** Ngưỡng cảnh báo sớm, thấp hơn trần 5 MB của Supabase để còn chỗ cho phần đầu gói tải lên. */
export const MAX_BYTES=4_500_000;

export async function buildEdgeBundle(workdir){
 const out=join(workdir,'supabase','functions',NAME);
 rmSync(join(workdir,'supabase'),{recursive:true,force:true});mkdirSync(out,{recursive:true});
 const importMap=JSON.parse(readFileSync(join(source,'deno.json'),'utf8')).imports??{};
 // Gói npm khai báo trong deno.json giữ nguyên tên (Deno tự tải theo import map); node:* là thư viện có sẵn của Deno.
 const external=['node:*',...Object.keys(importMap).flatMap(k=>k.endsWith('.js')?[k]:[k,k+'/*'])];
 const result=await build({entryPoints:[join(source,'index.ts')],outfile:join(out,'index.js'),bundle:true,format:'esm',platform:'neutral',target:'es2022',
  mainFields:['module','main'],external,minifyWhitespace:true,minifySyntax:true,
  // Preserve function/class .name for diagnostics. Property names and API keys are not mangled.
  minifyIdentifiers:true,keepNames:true,legalComments:'none',charset:'utf8',metafile:true,logLevel:'warning'});
 // Mọi import còn lại phải là gói đã khai báo trong deno.json hoặc node:*; thiếu thì Deno trên Supabase sẽ không tải được.
 const imports=new Set(Object.values(result.metafile.outputs).flatMap(o=>o.imports.filter(i=>i.external).map(i=>i.path)));
 const unknown=[...imports].filter(p=>!p.startsWith('node:')&&!(p in importMap));
 if(unknown.length)throw new Error('Import chưa khai báo trong deno.json: '+unknown.join(', '));
 copyFileSync(join(source,'deno.json'),join(out,'deno.json'));
 writeFileSync(join(workdir,'supabase','config.toml'),`project_id = "baogia-v2"\n[functions.${NAME}]\nverify_jwt = false\nimport_map = "./functions/${NAME}/deno.json"\nentrypoint = "./functions/${NAME}/index.js"\n`);
 const bytes=statSync(join(out,'index.js')).size;
 if(bytes>MAX_BYTES)throw new Error(`Bản đóng gói ${bytes} byte vượt ngưỡng ${MAX_BYTES} (trần Supabase 5 MB).`);
 return {bytes,imports:[...imports].sort(),out};
}

if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename)){
 const dir=process.argv[2];if(!dir){console.error('Thiếu thư mục làm việc.');process.exit(2);}
 const r=await buildEdgeBundle(resolve(dir));
 console.log(`Đã đóng gói ${NAME}: ${(r.bytes/1e6).toFixed(2)} MB, thư viện ngoài: ${r.imports.join(', ')}`);
}
