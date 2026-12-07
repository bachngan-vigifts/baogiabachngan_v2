import {and,eq,gt,inArray,isNull,ne,or,sql} from 'drizzle-orm';
import type {AnyDb} from '../core/db/client.ts';
import type {Router} from '../core/http/router.ts';
import {json,readJson} from '../core/http/router.ts';
import {AppError} from '../core/errors.ts';
import {auditLogs} from '../core/db/schema.ts';
import type {StaffEnv,SessionState} from '../modules/staff/api/auth-routes.ts';
import {products,warehouses} from '../modules/catalog/schema.ts';
import {inventoryAdjustments,stockBalances,stockMoves,stockTransfers,warehouseSellers} from '../modules/inventory/schema.ts';
import {lockLedger,postMoves} from '../modules/inventory/api/ledger.ts';
import {posRegisters,posShifts} from '../modules/sales/pos-schema.ts';
import {incomingShipments} from '../modules/suppliers/schema.ts';
import {sha256Hex} from '../modules/staff/domain/session.ts';
/**
 * Tách một kho thật thành hai theo thương hiệu (vd. kho Cần Thơ → CH LOCK + CH MINH LONG):
 *  - tạo kho mới, chuyển TOÀN BỘ tồn dương của thương hiệu đã chọn sang kho mới bằng cặp dòng sổ "tồn đầu kỳ"
 *    (ra ở kho cũ, vào ở kho mới, cùng một mã chứng từ) – không dùng phiếu điều chuyển để Sale-in CHT không tính hàng này là hàng nhận;
 *  - đổi tên kho cũ, giữ tên Sapo cũ cho cả hai kho (Sapo vẫn dùng chung một kho);
 *  - gán quầy đã chọn sang kho mới, chép quyền bán theo chức vụ.
 * Chỉ Manager bấm; xem trước và thực hiện dùng cùng một bản tính, lệch bản xem trước thì từ chối.
 */
export interface SplitInput{sourceId:string;brand:string;registerId:string;newName:string;sourceName:string}
const fold=(v:string)=>v.normalize('NFC').trim().toLocaleLowerCase('vi');
const cleanName=(v:unknown,label:string)=>{const s=typeof v==='string'?v.replace(/\s+/g,' ').trim():'';if(s.length<2||s.length>120)throw new AppError(400,`${label} dài 2–120 ký tự.`);return s;};
export function splitInput(raw:Record<string,unknown>):SplitInput{
 const str=(k:string)=>typeof raw[k]==='string'?(raw[k] as string).trim():'';
 const input={sourceId:str('sourceId'),brand:str('brand'),registerId:str('registerId'),newName:cleanName(raw.newName,'Tên kho mới'),sourceName:cleanName(raw.sourceName,'Tên kho hiện tại')};
 if(!input.sourceId||!input.brand||!input.registerId)throw new AppError(400,'Chọn kho cần tách, thương hiệu và quầy chuyển sang kho mới.');
 if(fold(input.newName)===fold(input.sourceName))throw new AppError(400,'Tên hai kho phải khác nhau.');
 return input;
}
export async function previewWarehouseSplit(db:AnyDb,input:SplitInput){
 const blockers:string[]=[],warnings:string[]=[];
 const [source]=await db.select().from(warehouses).where(eq(warehouses.id,input.sourceId));
 if(!source||source.kind!=='stock'||!source.active)throw new AppError(404,'Không tìm thấy kho thật đang hoạt động.');
 const [opened]=await db.select({id:stockMoves.id}).from(stockMoves).where(and(eq(stockMoves.warehouseId,source.id),eq(stockMoves.refType,'opening'))).limit(1);
 if(!opened)blockers.push('Kho chưa chốt tồn đầu kỳ.');
 const taken=await db.select({id:warehouses.id,name:warehouses.name}).from(warehouses).where(and(ne(warehouses.id,source.id),or(sql`lower(trim(${warehouses.name}))=${input.newName.toLowerCase()}`,sql`lower(trim(${warehouses.name}))=${input.sourceName.toLowerCase()}`)));
 for(const t of taken)blockers.push(`Đã có kho tên "${t.name}".`);
 const regs=await db.select({id:posRegisters.id,name:posRegisters.name,warehouseId:posRegisters.warehouseId}).from(posRegisters).where(eq(posRegisters.warehouseId,source.id));
 const register=regs.find(r=>r.id===input.registerId);
 if(!register)blockers.push('Quầy đã chọn không dùng kho này.');
 const open=register?await db.select({id:posShifts.id}).from(posShifts).where(and(eq(posShifts.registerId,register.id),isNull(posShifts.closedAt))).limit(1):[];
 if(open.length)blockers.push(`Quầy "${register!.name}" đang mở ca: đóng ca trước khi tách kho.`);
 const transfers=await db.select({no:stockTransfers.transferNo}).from(stockTransfers).where(and(inArray(stockTransfers.status,['pending','approved','shipped']),or(eq(stockTransfers.fromWarehouseId,source.id),eq(stockTransfers.toWarehouseId,source.id))));
 // Phiếu điều chuyển đang treo không chặn tách: phiếu giữ nguyên trạng thái và vẫn gắn kho cũ (nhận/xuất ở kho cũ).
 if(transfers.length)warnings.push(`${transfers.length} phiếu điều chuyển chưa xong vẫn giữ nguyên trạng thái và gắn với kho "${input.sourceName}" (${transfers.slice(0,10).map(t=>t.no).join(', ')}${transfers.length>10?', …':''}): hàng ${input.brand} nhận về sau sẽ vào kho "${input.sourceName}", cần điều chuyển tiếp sang "${input.newName}".`);
 const drafts=await db.select({refNo:inventoryAdjustments.refNo}).from(inventoryAdjustments).where(and(eq(inventoryAdjustments.warehouseId,source.id),eq(inventoryAdjustments.status,'pending')));
 if(drafts.length)blockers.push(`Còn ${drafts.length} phiếu kiểm/điều chỉnh tạm của kho này (${drafts.slice(0,10).map(d=>d.refNo).join(', ')}): cân bằng hoặc huỷ trước.`);
 const pos=await db.select({no:incomingShipments.ticketNumber}).from(incomingShipments).where(and(eq(incomingShipments.receivingWarehouseId,source.id),isNull(incomingShipments.cancelledAt),eq(incomingShipments.approvalStatus,'approved')));
 if(pos.length)warnings.push(`${pos.length} đơn mua NCC đang chọn nhận vào kho này; đơn hàng ${input.brand} chưa nhận hết cần đổi kho nhận sang kho mới sau khi tách.`);
 const rows=await db.select({sku:stockBalances.sku,qty:stockBalances.qty,name:products.name,brand:products.brand}).from(stockBalances).innerJoin(products,eq(products.sku,stockBalances.sku))
  .where(and(eq(stockBalances.warehouseId,source.id),ne(stockBalances.qty,0)));
 const mine=rows.filter(r=>fold(r.brand??'')===fold(input.brand)).sort((a,b)=>a.sku.localeCompare(b.sku));
 const lines=mine.filter(r=>r.qty>0.0005).map(r=>({sku:r.sku,name:r.name,qty:Math.round(r.qty*1000)/1000}));
 const negative=mine.filter(r=>r.qty<-0.0005).map(r=>({sku:r.sku,name:r.name,qty:r.qty}));
 if(negative.length)warnings.push(`${negative.length} mã ${input.brand} đang tồn âm, không chuyển: xử lý ở kho "${input.sourceName}" sau khi tách.`);
 if(!lines.length)blockers.push(`Kho không có tồn dương của thương hiệu "${input.brand}".`);
 const sellers=await db.select({positionId:warehouseSellers.positionId}).from(warehouseSellers).where(eq(warehouseSellers.warehouseId,source.id));
 const others=regs.filter(r=>r.id!==input.registerId).map(r=>r.name);
 const summary={source:{id:source.id,name:source.name,sapoLocation:source.sapoLocation.trim()||source.name},register:register?{id:register.id,name:register.name}:null,stayingRegisters:others,
  brand:input.brand,newName:input.newName,sourceName:input.sourceName,skuCount:lines.length,quantity:Math.round(lines.reduce((n,l)=>n+l.qty,0)*1000)/1000,lines,negative,sellerPositions:sellers.map(s=>s.positionId),blockers,warnings};
 return {...summary,hash:sha256Hex(JSON.stringify({input,source:summary.source,register:summary.register,lines,blockers}))};
}
export async function brandsInWarehouse(db:AnyDb,warehouseId:string){
 return (await db.select({brand:sql<string>`coalesce(nullif(trim(${products.brand}),''),'')`,skus:sql<number>`count(*)`.mapWith(Number)}).from(stockBalances).innerJoin(products,eq(products.sku,stockBalances.sku))
  .where(and(eq(stockBalances.warehouseId,warehouseId),gt(stockBalances.qty,0))).groupBy(sql`1`).orderBy(sql`2 desc`)).filter(b=>b.brand);
}
const manager=(c:{state:{session?:unknown}})=>{const m=(c.state.session as SessionState).member;if(m.role!=='manager')throw new AppError(403,'Chỉ Manager được tách kho.');return m;};
export function registerWarehouseSplit(router:Router<StaffEnv>){
 router.get('/inventory/warehouse-split/options',async c=>{manager(c);
  const whs=await c.env.db.select({id:warehouses.id,name:warehouses.name}).from(warehouses).where(and(eq(warehouses.kind,'stock'),eq(warehouses.active,true)));
  const regs=await c.env.db.select({id:posRegisters.id,name:posRegisters.name,warehouseId:posRegisters.warehouseId}).from(posRegisters).where(eq(posRegisters.active,true));
  const id=c.url.searchParams.get('sourceId')||'';
  return json({warehouses:whs,registers:regs,brands:id?await brandsInWarehouse(c.env.db,id):[]});
 },'admin');
 router.post('/inventory/warehouse-split/preview',async c=>{manager(c);return json(await previewWarehouseSplit(c.env.db,splitInput(await readJson(c.req,4000))));},'admin');
 router.post('/inventory/warehouse-split',async c=>{
  const me=manager(c),body=await readJson<Record<string,unknown>>(c.req,4000),input=splitInput(body);
  return c.env.db.transaction(async tx=>{const db=tx as unknown as AnyDb;await lockLedger(tx);
   const p=await previewWarehouseSplit(db,input);
   if(p.hash!==body.expected)throw new AppError(409,'Tồn kho hoặc điều kiện đã thay đổi. Xem trước lại rồi xác nhận.','SPLIT_CHANGED');
   if(p.blockers.length)throw new AppError(409,p.blockers.join(' '),'SPLIT_BLOCKED');
   const now=new Date().toISOString(),splitId=crypto.randomUUID(),newId='wh-'+splitId.slice(0,8),refNo='TACHKHO-'+now.slice(0,10).replaceAll('-','');
   const [src]=await tx.select().from(warehouses).where(eq(warehouses.id,input.sourceId));
   await tx.insert(warehouses).values({id:newId,name:input.newName,kind:'stock',sortOrder:src!.sortOrder+1,active:true,stockPrivate:src!.stockPrivate,sapoLocation:p.source.sapoLocation});
   await tx.update(warehouses).set({name:input.sourceName,sapoLocation:p.source.sapoLocation}).where(eq(warehouses.id,src!.id));
   const note=`Tách kho: hàng ${input.brand} từ "${input.sourceName}" sang "${input.newName}"`;
   await postMoves(tx,me.id,p.lines.flatMap(l=>[
    {sku:l.sku,warehouseId:src!.id,qty:-l.qty,kind:'opening' as const,refType:'opening' as const,refId:'warehouse-split:'+splitId,refNo,note},
    {sku:l.sku,warehouseId:newId,qty:l.qty,kind:'opening' as const,refType:'opening' as const,refId:'warehouse-split:'+splitId,refNo,note}]),now);
   await tx.update(posRegisters).set({warehouseId:newId,updatedAt:now,updatedBy:me.id}).where(eq(posRegisters.id,input.registerId));
   if(p.sellerPositions.length)await tx.insert(warehouseSellers).values(p.sellerPositions.map(positionId=>({warehouseId:newId,positionId}))).onConflictDoNothing();
   const result={splitId,newWarehouseId:newId,refNo,skuCount:p.skuCount,quantity:p.quantity,register:p.register,source:{id:src!.id,from:src!.name,to:input.sourceName},sapoLocation:p.source.sapoLocation};
   await tx.insert(auditLogs).values({id:crypto.randomUUID(),actorId:me.id,module:'inventory',action:'warehouse-split',entityType:'warehouse',entityId:src!.id,data:JSON.stringify({...result,brand:input.brand,newName:input.newName,lines:p.lines.map(l=>[l.sku,l.qty]),negative:p.negative.map(l=>[l.sku,l.qty]),warnings:p.warnings}),createdAt:now});
   return json({ok:true,...result,warnings:p.warnings});
  });
 },'admin');
}
