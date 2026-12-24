import { and, eq, inArray } from 'drizzle-orm';
import type { StaffEnv } from '../../staff/api/auth-routes.ts';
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
type Line = {id:string;inventoryManual:boolean;sku:string;inventoryPolicy:string|null;inventoryBrand:string|null};

// A Manager decision is scoped to one line and its exact catalog snapshot.
export async function verifiedManagedIds(tx:Tx, lines:readonly Line[]) {
  const ids=managedIds(lines);
  const catalog=await tx.select({sku:products.sku,brand:products.brand}).from(products)
    .where(and(inArray(products.sku,lines.map(l=>l.sku)),eq(products.active,true),eq(products.approvalStatus,'approved')))
    .orderBy(products.sku).for('share');
  const brands=new Map(catalog.map(p=>[p.sku,p.brand]));
  for(const line of lines){
    if(line.inventoryManual && !line.sku && line.inventoryPolicy==='untracked')continue;
    const brand=brands.get(line.sku);
    if(brand===undefined || (!ids.has(line.id) &&
      (brand!==line.inventoryBrand || classifySaleBrand(brand)==='managed')))
      throw new AppError(409,'Danh mục đã thay đổi. Kiểm tra thương hiệu và chế độ kho của dòng hàng.','LINE_REVIEW');
  }
  return ids;
}
