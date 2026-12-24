import { AppError } from '../../../core/errors.ts';
import {receiptScope,destinationWarning,packingOwner,lockPackingSources,purchaseUsage} from './packing-early-budget.ts';
import {supplierOrderSources} from '../schema.ts';
import {sha256Hex} from '../../staff/domain/session.ts';
import { and, eq, inArray, isNull, ne } from 'drizzle-orm';
import { auditLogs } from '../../../core/db/schema.ts';
import { packingSlips, salesOrderLines, salesOrders } from '../../sales/schema.ts';
import { purchaseEarlyRequests as requests, purchaseEarlyRequestLines as lines, purchaseEarlyRequestAllocations as parts } from '../early-request-schema.ts';
import { incomingShipmentLines as poLines, incomingShipments as orders } from '../schema.ts';
import { orderLineSources } from '../source-allocation-schema.ts';
import { canUsePurchasing, canViewEarlyRequests, canSendEarlyRequest } from '../domain/purchasing.ts';
import { earlyPurchaseScope, purchaseScope, type Db, type Member } from './purchase-store.ts';
import { earlyReceiptAvailability } from './early-receiving.ts';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type EarlyChoice = { selectableTogether:boolean; id:string; ticket:string; purchase:string; pickupDate:string; sku:string; lineId:string; qty:number; fingerprint:string; binding:Record<string,unknown> };

// Follow server audit records, including children split before this release.
// A split is valid only if both sides agree. Never infer an owner from SKU.
type Origin={packingLineId?:string;packingOrderId?:string;packingEntity?:string;packingWarehouse?:string|null;lines?:{sku:string}[]};
type SplitPart={a:{supplierId:string;purchaseLineId:string;quantity:number};line:{sku:string};order:{id:string;supplierInternalOrderNumber?:string}};
async function packingOrigins(db:Db|Tx,ids:string[]){
 const creates=new Map<string,Origin>(), parents=new Map<string,{parentId:string;key:string}>(),
   splits=new Map<string,{childIds:string[];snapshot:{details:SplitPart[]}}>();
 const seen=new Set<string>();
 let batch=ids;
 while(batch.length){
   const logs=await db.select({id:auditLogs.entityId,action:auditLogs.action,data:auditLogs.data}).from(auditLogs)
     .where(and(eq(auditLogs.entityType,'purchase-early-requests'),inArray(auditLogs.action,
       ['early-request-draft-create','early-request-split-child','early-request-split']),inArray(auditLogs.entityId,batch)));
   batch.forEach(id=>seen.add(id));
   const next=new Set<string>();
   for(const log of logs){
     const data=JSON.parse(log.data);
     if(log.action==='early-request-draft-create')creates.set(log.id,data);
     else if(log.action==='early-request-split')splits.set(log.id,data);
     else {
       parents.set(log.id,data);
       if(data.parentId&&!seen.has(data.parentId))next.add(data.parentId);
     }
   }
   batch=[...next];
 }
 return (row:{requestId:string;clientKey:string;sku:string;supplier:string;poLine:string;quantity:number},po:string)=>{
   let id=row.requestId;
   const visited=new Set<string>();
   if(row.clientKey.startsWith('split_')&&!parents.has(id))return null;
   while(parents.has(id)){
     if(visited.has(id)||creates.has(id))return null;
     visited.add(id);
     const parent=parents.get(id)!, split=splits.get(parent.parentId);
     if(!split?.childIds.includes(id))return null;
     const proof=split.snapshot.details.filter(d=>{
       const ref=d.order.supplierInternalOrderNumber?.trim()||'';
       const key=JSON.stringify([d.a.supplierId,ref?'ncc':'crm',ref?ref.toLocaleLowerCase('vi'):d.order.id]);
       return key===parent.key&&d.a.supplierId===row.supplier&&d.line.sku===row.sku&&
         d.order.id===po&&d.a.purchaseLineId===row.poLine&&d.a.quantity===row.quantity;
     });
     if(proof.length!==1)return null;
     id=parent.parentId;
   }
   return creates.get(id)??(visited.size?null:{});
 };
}

// Called under the PO/source locks, even when no packing slip has been created yet.
export async function assertEarlyDestination(tx:Tx,requestId:string,poId:string,lineIds:string[],warehouse:string){
 const rows=await tx.select({requestId:requests.id,clientKey:requests.clientKey,quantity:parts.quantity,
   supplier:parts.supplierId,warehouse:orders.receivingWarehouseId,poLine:poLines.id,sku:lines.sku})
   .from(requests).innerJoin(lines,eq(lines.requestId,requests.id)).innerJoin(parts,eq(parts.requestLineId,lines.id))
   .innerJoin(poLines,eq(poLines.id,parts.purchaseLineId)).innerJoin(orders,eq(orders.id,poLines.shipmentId))
   .where(and(eq(requests.id,requestId),isNull(requests.deletedAt),eq(requests.status,'submitted'),
     eq(parts.status,'accepted'),eq(parts.supplierId,orders.supplierId),eq(orders.id,poId),
     eq(lines.sku,poLines.sku),inArray(poLines.id,lineIds))).orderBy(poLines.id).for('update',{skipLocked:true});
 const originFor=await packingOrigins(tx,[requestId]);
 const matches=await receiptScope(tx,lineIds);
 if(rows.length!==lineIds.length||new Set(rows.map(r=>r.poLine)).size!==lineIds.length)
   throw new AppError(409,'Nguồn đã đổi hoặc đang được cập nhật. Tải lại phiếu xin lấy trước.');
 for(const row of rows){
   const origin=originFor(row,poId);
   if(!origin || (row.warehouse && row.warehouse!==warehouse) || !matches(requestId,row.poLine,row.sku,warehouse))
     throw new AppError(409,destinationWarning,'EARLY_RECEIPT_SCOPE');
   if(!origin.packingLineId && !origin.packingOrderId)continue;
   const [line]=await tx.select({orderId:salesOrders.id}).from(salesOrderLines)
     .innerJoin(salesOrders,eq(salesOrders.id,salesOrderLines.orderId))
     .where(and(eq(salesOrderLines.id,origin.packingLineId??''),eq(salesOrders.id,origin.packingOrderId??''),
       eq(salesOrderLines.sku,row.sku),eq(salesOrders.channel,'crm'),ne(salesOrders.stockMode,'untracked'),
       inArray(salesOrders.status,['confirmed','delivering']))).for('update',{skipLocked:true});
   if(!line)throw new AppError(409,'Dòng đơn đã đổi hoặc đang được cập nhật. Tải lại để kiểm tra nguồn.');
   const owner=await packingOwner(tx,line.orderId);
   if(origin.packingEntity!==owner.entity || origin.lines?.[0]?.sku!==row.sku ||
      origin.packingWarehouse!==owner.warehouse || (owner.warehouse && owner.warehouse!==warehouse))
     throw new AppError(409,destinationWarning,'EARLY_RECEIPT_SCOPE');
 }
}

// Planning only. A confirmed early pickup is neither a receipt nor a release of stock holds.
export async function packingEarlyChoices(db:Db|Tx, member:Member, skus:string[], orderId:string, lockIds?:string[],warnings?:Map<string,string>):Promise<EarlyChoice[]> {
  if (!skus.length || !canUsePurchasing(member) || !canViewEarlyRequests(member) || !canSendEarlyRequest(member)) return [];
  const owner=await packingOwner(db,orderId);
  const warehouse=owner.warehouse;
  if(lockIds){
    const sources=await db.select({id:parts.purchaseLineId}).from(parts).where(inArray(parts.id,lockIds));
    await lockPackingSources(db as Tx,sources.map(s=>s.id));
  }
  const query = db.select({ id:parts.id, clientKey:requests.clientKey, quantity:parts.quantity, requestId:requests.id, ticket:requests.ticketNumber, pickupDate:requests.pickupDate,
    supplier:parts.supplierId, warehouse:orders.receivingWarehouseId, poLine:poLines.id, sku:lines.sku })
    .from(requests).innerJoin(lines,eq(lines.requestId,requests.id)).innerJoin(parts,eq(parts.requestLineId,lines.id))
    .innerJoin(poLines,eq(poLines.id,parts.purchaseLineId)).innerJoin(orders,eq(orders.id,poLines.shipmentId))
    .where(and(earlyPurchaseScope(member),purchaseScope(member),isNull(requests.deletedAt),eq(requests.status,'submitted'),
      ne(requests.ticketNumber,''),eq(parts.status,'accepted'),eq(parts.supplierId,orders.supplierId),
      eq(lines.sku,poLines.sku),inArray(lines.sku,skus),lockIds?inArray(parts.id,lockIds):undefined))
    .orderBy(orders.id,parts.id);
  const rows = await (lockIds ? query.for('update') : query);
  if (!rows.length) return [];
  const ids = [...new Set(rows.map(r=>r.requestId))];
  const available = await earlyReceiptAvailability(db,ids);
  const originFor=await packingOrigins(db,ids);
  const used = await db.select({id:auditLogs.entityId}).from(auditLogs).innerJoin(packingSlips,eq(packingSlips.id,auditLogs.id))
    .where(and(eq(auditLogs.action,'packing-early-plan'),inArray(auditLogs.entityId,rows.map(r=>r.id)),ne(packingSlips.status,'cancelled')));
  const reserved = await db.select().from(orderLineSources).where(and(eq(orderLineSources.kind,'purchase'),
    eq(orderLineSources.status,'active'),inArray(orderLineSources.sourceLineId,rows.map(r=>r.poLine))));
  const poIds=rows.map(r=>r.poLine);
  const matches=await receiptScope(db,poIds);
  const usage=await purchaseUsage(db,poIds);
  const links=await db.select().from(supplierOrderSources).where(inArray(supplierOrderSources.lineId,poIds));
  // A PO line is the actual capacity key, including across multiple requests
  // and split children. GET offers alternatives; POST validates the whole selection.
  const budgets=new Map<string,{free:number;total:number;items:EarlyChoice[]}>();
  const choices:EarlyChoice[]=[];
  for(const r of rows) {
    if (used.some(u=>u.id===r.id)) continue;
    const a=available.find(x=>x.allocationId===r.id);
    if (!a || a.remaining<=0) continue;
    const data=originFor(r,a.orderId);
    if(!data)continue;
    const lineId:string=data.packingLineId||'';
    if(lineId && (data.packingOrderId!==orderId || data.packingEntity!==owner.entity || data.lines?.[0]?.sku!==r.sku))continue;
    if((r.warehouse && r.warehouse!==warehouse) || (lineId && data.packingWarehouse!==warehouse) ||
       !matches(r.requestId,r.poLine,r.sku,warehouse,a.receivedQty)){
      if(lockIds)throw new AppError(409,destinationWarning,'EARLY_RECEIPT_SCOPE');
      if(lineId)warnings?.set(lineId,destinationWarning);
      continue;
    }
    const refs=links.filter(l=>l.lineId===r.poLine && l.quantity>l.cancelledQuantity && l.sourceType!=='manual');
    if(refs.some(l=>l.sku!==r.sku || l.shipmentId!==a.orderId ||
      !(l.sourceType==='order'&&l.sourceId===orderId || l.sourceType==='quote'&&owner.quoteId&&l.sourceId===owner.quoteId)))continue;
    // A plan must not reuse the same units already allocated to the order.
    if(reserved.some(s=>s.sourceLineId===r.poLine && s.orderId===orderId && (!lineId || s.orderLineId===lineId)))continue;
    const limit=refs.length?refs.reduce((sum,l)=>sum+l.quantity-l.cancelledQuantity,0):a.ordered;
    const free=Math.min(a.ordered-(usage.get(r.poLine)??0),limit);
    if(!(a.remaining<=free+0.0005))continue;
    const binding={entity:owner.entity,warehouse,request:r.requestId,po:a.orderId,poLine:r.poLine,supplier:r.supplier,receivedBefore:a.receivedQty};
    const fingerprint=sha256Hex(JSON.stringify({orderId,lineId,part:r.id,sku:r.sku,qty:a.remaining,date:r.pickupDate,...binding}));
    const item={id:r.id,ticket:r.ticket,pickupDate:r.pickupDate,purchase:a.ticketNumber,sku:r.sku,lineId,qty:a.remaining,binding,fingerprint,selectableTogether:true};
    choices.push(item);
    const budget=budgets.get(r.poLine)??{free,total:0,items:[] as EarlyChoice[]};
    budget.total+=item.qty;
    budget.items.push(item);
    budgets.set(r.poLine,budget);
  }
  for(const budget of budgets.values()){
    if(budget.total<=budget.free+0.0005)continue;
    if(lockIds)throw new AppError(409,'Các phiếu xin giao trước cùng dùng một dòng đơn mua. Tổng đã chọn vượt lượng còn lại. Tải lại và chọn lại nguồn.','SOURCE_OVER_CAPACITY');
    for(const item of budget.items)item.selectableTogether=false;
  }
  return choices;
}
