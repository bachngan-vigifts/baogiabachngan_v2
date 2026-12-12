import {and,eq} from 'drizzle-orm';
import type {AnyDb} from '../../../core/db/client.ts';
import {AppError} from '../../../core/errors.ts';
import {supplierOrderEvents} from '../schema.ts';
type Db=AnyDb|Parameters<Parameters<AnyDb['transaction']>[0]>[0];
/** Reuse order events: per-line revision and exact saved price prevent stale provenance; never infer legacy prices. */
export async function purchasePriceBases(db:Db,id:string){
 const events=await db.select({data:supplierOrderEvents.data}).from(supplierOrderEvents).where(and(eq(supplierOrderEvents.shipmentId,id),eq(supplierOrderEvents.action,'price-basis')));
 const latest=new Map<string,{revision:number;price:number|null;basis:string}>();
 for(const e of events){const data=JSON.parse(e.data);for(const row of data.rows??[]){if(!latest.has(row.id)||latest.get(row.id)!.revision<data.revision)latest.set(row.id,{revision:data.revision,price:row.price,basis:row.basis});}}
 return latest;
}
/** Called under the existing order lock, in the same transaction as prices/approval. */
export async function recordPriceBases(db:Db,id:string,actorId:string,revision:number,rows:readonly {id:string;price:number|null;purchaseDiscount:number}[],input:Map<string,Record<string,unknown>>){
 const prior=await purchasePriceBases(db,id);
 const bases=rows.map(r=>{
  const requested=input.get(r.id)?.priceBasis;
  if(requested!==undefined&&!['manual','purchase-net'].includes(String(requested)))throw new AppError(400,'Nguồn giá không hợp lệ.');
  if(requested==='purchase-net'&&r.purchaseDiscount!==0)throw new AppError(400,'Giá nhập gợi ý đã trừ CK. Nhập giá trước CK trước khi lưu hoặc duyệt.','PURCHASE_NET_PRICE_DISCOUNT');
  const old=prior.get(r.id);
  const basis=r.price!==null&&(requested==='purchase-net'||(requested!=='manual'&&old?.basis==='purchase-net'&&old.price===r.price))?'purchase-net':'manual';
  if(basis==='purchase-net'&&r.purchaseDiscount!==0)throw new AppError(400,'Giá nhập gợi ý đã trừ CK. Nhập giá trước CK trước khi lưu hoặc duyệt.','PURCHASE_NET_PRICE_DISCOUNT');
  return {id:r.id,price:r.price,basis};
 });
 await db.insert(supplierOrderEvents).values({id:crypto.randomUUID(),shipmentId:id,actorId,at:new Date().toISOString(),action:'price-basis',summary:'Ghi nguồn giá khi lưu/duyệt',data:JSON.stringify({revision,rows:bases})});
}
