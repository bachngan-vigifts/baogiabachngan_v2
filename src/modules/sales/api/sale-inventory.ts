import { sql, eq, inArray } from 'drizzle-orm';
import type { StaffEnv } from '../../staff/api/auth-routes.ts';
import { quotations } from '../../quotes/schema.ts';
import { quoteStockSku, type QuoteRow } from '../../quotes/domain/quote-math.ts';
import { products } from '../../catalog/schema.ts';
import { AppError } from '../../../core/errors.ts';
const tracked = new Set(['minhlong','minhlongi','minhlong1','lys','minhlonglys','healthycook','minhlonghealthycook','sứdưỡngsinh','suduongsinh','minhlongsứdưỡngsinh','minhlongsuduongsinh','lock','locknlock','locklock','lockandlock']);
// Catalog brand is free text. Approval of a SKU does not verify a stock exemption.
export function classifySaleBrand(brand?:string|null):'managed'|'review' {
 const key=(brand||'').normalize('NFKC').toLowerCase().replace(/[\s_&-]+/gu,'');
 return tracked.has(key) ? 'managed' : 'review';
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
export async function checkManualCodes(tx:Tx,quoteId:string|null,lines:readonly Line[]){
  const manual=lines.filter(l=>l.inventoryManual);
  if(!manual.length)return;
  if(!quoteId)review('Thiếu báo giá gốc.');
  const [source]=await tx.select({data:quotations.data}).from(quotations).where(eq(quotations.id,quoteId)).for('share');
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
  try{
    await tx.execute(sql`lock table ${products} in share mode nowait`);
  }catch(e){
    if((e as any)?.cause?.code==='55P03'||(e as any)?.code==='55P03')
      throw new AppError(409,'Danh mục đang cập nhật. Tải lại và kiểm tra mã hàng trước khi tiếp tục.','LINE_REVIEW');
    throw e;
  }
  const [known]=await tx.select({sku:products.sku}).from(products).where(inArray(products.sku,[...codes])).limit(1);
  if(known)review('Mã '+known.sku+' đã có trong danh mục. Cần gắn đúng mã này.');
}

export async function verifiedManagedIds(tx:Tx,lines:readonly Line[],quoteId:string|null){
  const ids=managedIds(lines);
  await checkManualCodes(tx,quoteId,lines);
  const catalog=await tx.select({sku:products.sku,brand:products.brand,unit:products.unit,active:products.active,status:products.approvalStatus}).from(products)
    .where(inArray(products.sku,lines.map(l=>l.sku))).orderBy(products.sku).for('share');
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
  return ids;
}
