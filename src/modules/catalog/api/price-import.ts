import {asc, inArray, sql} from 'drizzle-orm';
import {z} from 'zod';
import type {Router} from '../../../core/http/router.ts';
import {json, readJson} from '../../../core/http/router.ts';
import {auditLogs} from '../../../core/db/schema.ts';
import {AppError} from '../../../core/errors.ts';
import type {StaffEnv, SessionState} from '../../staff/api/auth-routes.ts';
import {products, pricePolicies, productPrices} from '../schema.ts';

const rate=z.number().finite().min(0).max(100).optional();
const tax=z.object({taxable:z.boolean().optional(),taxIn:rate,taxOut:rate,taxBasis:z.enum(['Giá đã bao gồm thuế','Giá chưa bao gồm thuế']).optional()}).strict();
const row=z.object({sku:z.string().trim().min(1).max(500),prices:z.record(z.number().finite().min(0).max(1e12)),tax}).strict();
const payload=z.object({filename:z.string().min(1).max(300),rows:z.array(row).min(1).max(1000),version:z.string().length(64).optional()}).strict();
type Db=StaffEnv['db'];
type Tx=Parameters<Parameters<Db['transaction']>[0]>[0];
async function plan(db:Db|Tx,input:z.infer<typeof payload>,lock=false){
 const skus=input.rows.map(r=>r.sku);
 if(new Set(skus).size!==skus.length)throw new AppError(400,'SKU trùng trong file.');
 const policies=await db.select().from(pricePolicies).orderBy(asc(pricePolicies.id));
 const ids=new Set(policies.map(p=>p.id));
 for(const r of input.rows){
  if(r.tax.taxOut===8)throw new AppError(400,`SKU ${r.sku}: VAT 8% đã tắt. Nhập thuế đầu ra 10.`);
  if(!Object.keys(r.prices).length&&!Object.keys(r.tax).length)throw new AppError(400,`SKU ${r.sku}: chưa có giá hoặc thuế cần cập nhật.`);
  if(Object.keys(r.prices).some(id=>!ids.has(id)))throw new AppError(400,'Bảng giá đã thay đổi. Tải lại file mẫu.');
 }
 const q=db.select().from(products).where(inArray(products.sku,skus)).orderBy(asc(products.sku));
 const found=lock?await q.for('update'):await q;
 const bySku=new Map(found.map(p=>[p.sku,p]));
 const old=await db.select().from(productPrices).where(inArray(productPrices.sku,skus)).orderBy(asc(productPrices.sku),asc(productPrices.policyId));
 const cells: {sku:string;field:string;before:unknown;after:unknown}[]=[];
 for(const r of input.rows){
  const p=bySku.get(r.sku);
  if(!p||!p.active||p.approvalStatus!=='approved')throw new AppError(400,`SKU ${r.sku}: không tồn tại, đã ẩn hoặc chưa duyệt.`);
  const merged={...p,...r.tax};
  if(merged.taxable&&merged.taxOut===null)throw new AppError(400,`SKU ${r.sku}: hàng chịu thuế cần thuế đầu ra.`);
  for(const [id,after] of Object.entries(r.prices))cells.push({sku:r.sku,field:policies.find(p=>p.id===id)!.name,before:old.find(p=>p.sku===r.sku&&p.policyId===id)?.price??null,after});
  for(const [field,after] of Object.entries(r.tax))cells.push({sku:r.sku,field,before:p[field as keyof typeof r.tax],after});
 }
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify({rows:input.rows,filename:input.filename,found,old,policies})));
 const version=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
 return {version,cells,found};
}
export function registerPriceImportRoutes(router:Router<StaffEnv>){
 router.get('/admin/product-prices/template',async c=>json({policies:await c.env.db.select().from(pricePolicies).orderBy(asc(pricePolicies.sortOrder),asc(pricePolicies.id))}),'admin');
 for(const action of ['preview','apply'])router.post('/admin/product-prices/'+action,async c=>{
  const parsed=payload.safeParse(await readJson(c.req,4_000_000));
  if(!parsed.success)throw new AppError(400,'File không hợp lệ: tối đa 1.000 SKU, giá không âm, thuế từ 0 đến 100.');
  const input=parsed.data;
  if(action==='preview'){
   const p=await plan(c.env.db,input);return json({version:p.version,rows:input.rows.length,cells:p.cells.length,samples:p.cells});
  }
  if(!input.version)throw new AppError(400,'Cần xem trước trước khi cập nhật.');
  const actor=(c.state.session as SessionState).member.id;
  await c.env.db.transaction(async tx=>{
   const p=await plan(tx,input,true);
   if(p.version!==input.version)throw new AppError(409,'Giá hoặc sản phẩm đã thay đổi. Xem trước lại.');
   const now=new Date(Math.max(Date.now(),...p.found.map(p=>Date.parse(p.updatedAt)+1))).toISOString();
   for(let offset=0;offset<input.rows.length;offset+=100){
    const chunk=input.rows.slice(offset,offset+100),changes:Record<string,unknown>={updatedAt:now};
    for(const field of ['taxable','taxIn','taxOut','taxBasis'] as const){
     const filled=chunk.filter(r=>r.tax[field]!==undefined);
     if(filled.length)changes[field]=sql`CASE ${products.sku} ${sql.join(filled.map(r=>sql`WHEN ${r.sku} THEN ${r.tax[field]}`),sql` `)} ELSE ${products[field]} END`;
    }
    await tx.update(products).set(changes).where(inArray(products.sku,chunk.map(r=>r.sku)));
    const values=chunk.flatMap(r=>Object.entries(r.prices).map(([policyId,price])=>({sku:r.sku,policyId,price})));
    for(let i=0;i<values.length;i+=1000)await tx.insert(productPrices).values(values.slice(i,i+1000)).onConflictDoUpdate({target:[productPrices.sku,productPrices.policyId],set:{price:sql`excluded.price`}});
   }
   await tx.insert(auditLogs).values({id:crypto.randomUUID(),actorId:actor,module:'catalog',action:'price-import',entityType:'products',entityId:crypto.randomUUID(),data:JSON.stringify({filename:input.filename,changes:p.cells}),createdAt:new Date().toISOString()});
  });
  return json({ok:true,rows:input.rows.length});
 },'admin');
}
