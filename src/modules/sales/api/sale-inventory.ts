import { sql, eq, inArray } from 'drizzle-orm';
import type { StaffEnv } from '../../staff/api/auth-routes.ts';
import { quotations } from '../../quotes/schema.ts';
import { quoteStockSku, type QuoteRow } from '../../quotes/domain/quote-math.ts';
import { products } from '../../catalog/schema.ts';
import { AppError } from '../../../core/errors.ts';
const tracked = new Set(['minhlong','minhlongi','minhlong1','lys','minhlonglys','healthycook','minhlonghealthycook','sứdưỡngsinh','suduongsinh','minhlongsứdưỡngsinh','minhlongsuduongsinh','lock','locknlock','locklock','lockandlock']);
// Proposed Sale defaults for approved catalog rows only. Do not strip punctuation,
// accents or internal spaces when matching an exemption.
const untrackedLabels=new Set([
  'la fresh','npfood','dalat beco','macafood','biscafun','chivas',
  'johnnie walker','sakos','elmich','jenniferoom','richy','sunhouse',
]);
export function classifySaleBrand(brand?:string|null):'managed'|'review'|'untracked' {
 const label=(brand??'').normalize('NFC').trim().toLowerCase();
 if(label==='gốm sứ minh long cần thơ')return 'managed';
 const key=(brand||'').normalize('NFKC').toLowerCase().replace(/[\s_&-]+/gu,'');
 if(tracked.has(key))return 'managed';
 return untrackedLabels.has(label)?'untracked':'review';
}
export function managedIds(lines:readonly {id:string;inventoryPolicy:string|null}[]) {
 if(!lines.length||lines.some(l=>!['managed','untracked'].includes(l.inventoryPolicy||'')))
  throw new AppError(409,'Kiểm tra thương hiệu và chế độ kho từng dòng trước khi tiếp tục.','LINE_REVIEW');
 return new Set(lines.filter(l=>l.inventoryPolicy==='managed').map(l=>l.id));
}

type Tx = Parameters<Parameters<StaffEnv['db']['transaction']>[0]>[0];
type Line = {id:string;lineNo:number;name:string;qty:number;unit:string;inventoryManual:boolean;sku:string;inventoryPolicy:string|null;inventoryBrand:string|null};

export const sameSaleUnit=(unit:string,expected:string)=>!!unit.trim()&&unit.trim().toLowerCase()===expected.trim().toLowerCase();

function review(message:string):never {
  throw new AppError(409,message+' Nhờ Manager kiểm tra lại mã và đơn vị tính. Bản nháp có thể gắn lại mã. Nếu đã duyệt, dừng xuất và đối chiếu chứng từ.','LINE_REVIEW');
}

// A row lock cannot protect an absent catalog code. Only for non-empty display
// codes distinct from the stock SKU, serialize the absence check with inserts.
export async function checkManualCodes(tx:Tx,quoteId:string|null,lines:readonly Line[],final:boolean){
  const manual=lines.filter(l=>l.inventoryManual);
  if(!manual.length)return;
  if(!quoteId)review('Thiếu báo giá gốc.');
  const query=tx.select({data:quotations.data}).from(quotations).where(eq(quotations.id,quoteId));
  const [source]=await (final?query.for('share',{noWait:true}):query);
  const raw=source && JSON.parse(source.data).rows;
  if(!Array.isArray(raw))review('Thiếu dòng báo giá gốc.');
  const rows:QuoteRow[]=raw.filter(r=>String(r.name??'').trim()&&Number(r.qty)>0);
  const codes=new Set<string>();
  for(const l of manual){
    const row=rows[l.lineNo-1];
    if(!row || quoteStockSku(row) || String(row.name).trim()!==l.name || Number(row.qty)!==l.qty)
      review('Dòng báo giá đã thay đổi.');
    const code=String(row.sku??'').trim();
    if(code && code!==l.sku)codes.add(code);
  }
  if(!codes.size)return;
  if(final)await tx.execute(sql`lock table ${products} in share mode nowait`);
  const [known]=await tx.select({sku:products.sku}).from(products).where(inArray(products.sku,[...codes])).limit(1);
  if(known)review('Mã '+known.sku+' đã có trong danh mục. Cần gắn đúng mã này.');
}

async function verifiedManagedIds(tx:Tx,lines:readonly Line[],quoteId:string|null,final:boolean){
  const ids=managedIds(lines);
  const query=tx.select({sku:products.sku,brand:products.brand,unit:products.unit,active:products.active,status:products.approvalStatus}).from(products)
    .where(inArray(products.sku,lines.map(l=>l.sku))).orderBy(products.sku);
  const catalog=await (final?query.for('share',{noWait:true}):query);
  const bySku=new Map(catalog.map(p=>[p.sku,p]));
  for(const line of lines){
    if(line.inventoryManual && !line.sku && line.inventoryPolicy==='untracked')continue;
    const product=bySku.get(line.sku);
    if(!product?.active||product.status!=='approved'||product.brand!==line.inventoryBrand||
      (!ids.has(line.id)&&classifySaleBrand(product.brand)==='managed'))
      review('Danh mục đã thay đổi. Kiểm tra thương hiệu và chế độ kho của dòng hàng.');
    if(line.inventoryManual&&!sameSaleUnit(product.unit,line.unit))
      review('Mã '+line.sku+' có đơn vị tính khác dòng nhập tay ('+line.unit+').');
  }
  await checkManualCodes(tx,quoteId,lines,final);
  return ids;
}

type Check = (lines:readonly Line[],quoteId:string|null)=>Promise<Set<string>>;

// Keep the early validation for helpful errors, but never lock the catalog until
// all business writes have finished. A failed final check rolls back those writes.
// Every caller locks its order and owns/locks the lines before registering a check.
export async function saleTransaction(db:StaffEnv['db'],enabled:boolean,work:(tx:Tx,check:Check)=>Promise<void>){
  try{
    await db.transaction(async tx=>{
      if(enabled)await tx.execute(sql`set local lock_timeout = '2500ms'`);
      let finish:(()=>Promise<Set<string>>)|undefined;
      await work(tx,async (lines,quoteId)=>{
        if(!enabled||finish)throw new Error('Unexpected Sale inventory validation');
        finish=()=>verifiedManagedIds(tx,lines,quoteId,true);
        return verifiedManagedIds(tx,lines,quoteId,false);
      });
      if(finish){
        // Bound even relation-level waits (e.g. concurrent DDL). No more business SQL.
        await tx.execute(sql`set local lock_timeout = '150ms'`);
        await finish();
      }
    });
  }catch(error){
    const e=error as {code?:string;cause?:{code?:string}};
    if(enabled && [e?.code,e?.cause?.code].some(code=>code==='55P03'||code==='40P01'||code==='40001'))
      throw new AppError(409,'Hồ sơ hoặc danh mục đang cập nhật. Chưa lưu thay đổi. Tải lại và thử lại.','LINE_REVIEW');
    throw error;
  }
}
