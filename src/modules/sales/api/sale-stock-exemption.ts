import {packingSlips} from '../schema.ts';
import {and,eq,inArray} from 'drizzle-orm';
import {auditLogs} from '../../../core/db/schema.ts';
import {products,warehouses} from '../../catalog/schema.ts';
import {quotations} from '../../quotes/schema.ts';
import type {StaffEnv} from '../../staff/api/auth-routes.ts';
type Db=StaffEnv['db']|Parameters<Parameters<StaffEnv['db']['transaction']>[0]>[0];
export const EXEMPT_ACTION='sale-vigifts-stock-exemption-v1';
const fold=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/đ/g,'d').replace(/[^a-z0-9]/g,'');
// Same catalogue aliases used by portal/purchasing; never classify by product name.
const protectedBrands=new Set(['minhlong','minhlongi','minhlonglys','lys','healthycook','lock','locklock','locknlock','suduongsinh','minhlongsuduongsinh']);
const unclassifiedBrands=new Set(['','unknown','unclassified','other','others','na','none','null','undefined','khac','hangkhac','thuonghieukhac','khongro','chuaro','chuaphanloai','chuacothuonghieu','khongcothuonghieu','khongthuonghieu','nobrand','oem','quatang']);
export function protectedSaleBrand(brand:string){return protectedBrands.has(fold(brand));}
function classifiedOutsideProtectedBrands(brand:string){
 const b=fold(brand);
 return /[a-z]/.test(b)&&!unclassifiedBrands.has(b)&&!protectedSaleBrand(brand);
}
/** Server-only eligibility; never infer Sale from the salesperson or quote number. */
export async function eligibleSaleStockSkus(db:Db,order:{channel:string;quoteId:string|null;warehouseId:string|null},warehouseId:string,skus:string[]){
 const result=new Set<string>();
 if(order.channel!=='crm'||!order.quoteId||order.warehouseId!==warehouseId||!skus.length)return result;
 const [w]=await db.select().from(warehouses).where(eq(warehouses.id,warehouseId));
 if(!w?.active||w.kind!=='stock'||fold(w.name)!=='khovigifts')return result;
 const [q]=await db.select({data:quotations.data,status:quotations.approvalStatus}).from(quotations).where(eq(quotations.id,order.quoteId));
 if(!q||q.status!=='approved')return result;
 const data=JSON.parse(q.data);if(data.template!=='sale'||data.type!=='B2B')return result;
 for(const p of await db.select({sku:products.sku,brand:products.brand,active:products.active,approvalStatus:products.approvalStatus}).from(products).where(inArray(products.sku,skus)))if(p.active&&p.approvalStatus==='approved'&&classifiedOutsideProtectedBrands(p.brand))result.add(p.sku);
 return result;
}
export type ExemptLine={id:string;orderLineId:string;sku:string;qty:number};
/** Durable evidence is written in the confirmation transaction, never supplied by the client. */
export async function stockExemptionProofs(db:Db,slipIds:string[]){
 const result=new Map<string,{warehouseId:string;lines:ExemptLine[]}>();if(!slipIds.length)return result;
 const rows=await db.select({id:auditLogs.entityId,data:auditLogs.data}).from(auditLogs).where(and(eq(auditLogs.entityType,'packing_slips'),eq(auditLogs.action,EXEMPT_ACTION),inArray(auditLogs.entityId,slipIds)));
 for(const r of rows){const d=JSON.parse(r.data);if(d.version===1&&typeof d.warehouseId==='string'&&Array.isArray(d.lines))result.set(r.id,d);}
 return result;
}

export async function exemptOrderLineIds(db:Db,orderId:string){
 const slips=await db.select({id:packingSlips.id}).from(packingSlips).where(and(eq(packingSlips.orderId,orderId),eq(packingSlips.status,'packed')));
 const proofs=await stockExemptionProofs(db,slips.map(s=>s.id));return new Set([...proofs.values()].flatMap(p=>p.lines.map(l=>l.orderLineId)));
}
