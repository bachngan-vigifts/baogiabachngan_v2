import {slipSources} from '../../sales/packing-links.ts';
import {earlyChildren} from '../early-request-schema.ts';
import {lineDemand, quickOffers, type QuickPickup} from '../../sales/api/line-demand.ts';
import {orderScopeFor} from "../../sales/api/routes.ts";
import { AppError } from '../../../core/errors.ts';
import {receiptScope,destinationWarning,packingOwner,lockPackingSources,purchaseUsage} from './packing-early-budget.ts';
import {supplierOrderSources} from '../schema.ts';
import {sha256Hex} from '../../staff/domain/session.ts';
import { and, eq, inArray, isNull, or, ne } from 'drizzle-orm';
import { auditLogs } from '../../../core/db/schema.ts';
import { packingSlips, salesOrderLines, salesOrders } from '../../sales/schema.ts';
import { purchaseEarlyRequests as requests, purchaseEarlyRequestLines as lines, purchaseEarlyRequestAllocations as parts } from '../early-request-schema.ts';
import { incomingShipmentLines as poLines, incomingShipments as orders } from '../schema.ts';
import { orderLineSources } from '../source-allocation-schema.ts';
import { canReceive, canUsePurchasing, canViewEarlyRequests, canSendEarlyRequest } from '../domain/purchasing.ts';
import { earlyPurchaseScope, purchaseScope, type Db, type Member } from './purchase-store.ts';
import { earlyReceiptAvailability } from './early-receiving.ts';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type EarlyChoice = { receivedQty:number; selectableTogether:boolean; id:string; ticket:string; purchase:string; pickupDate:string; sku:string; lineId:string; qty:number; fingerprint:string; binding:Record<string,unknown> };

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
     .where(and(eq(auditLogs.entityType,'purchase-early-requests'),eq(auditLogs.action,'early-request-draft-create'),inArray(auditLogs.entityId,batch)));
   for(const child of await db.select().from(earlyChildren).where(inArray(earlyChildren.childId,batch))){
     parents.set(child.childId,{parentId:child.parentId,key:child.groupKey});
     splits.set(child.parentId,JSON.parse(child.proof));
   }
   batch.forEach(id=>seen.add(id));
   const next=new Set<string>();
   for(const log of logs)creates.set(log.id,JSON.parse(log.data));
   for(const id of batch){const parent=parents.get(id);if(parent&&!seen.has(parent.parentId))next.add(parent.parentId);}
   batch=[...next];
 }
 return (row:{owner:typeof lines.$inferSelect.ownerSnapshot;bound:string|null;requestId:string;clientKey:string;sku:string;supplier:string;poLine:string;quantity:number},po:string)=>{
   if(row.bound && row.owner)return {packingOrderId:row.owner.orderId,packingLineId:row.bound,
     packingEntity:row.owner.entity,packingWarehouse:row.owner.warehouse,lines:[{sku:row.sku}]};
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
   supplier:parts.supplierId,warehouse:orders.receivingWarehouseId,poLine:poLines.id,owner:lines.ownerSnapshot,bound:lines.orderLineId,sku:lines.sku})
   .from(requests).innerJoin(lines,eq(lines.requestId,requests.id)).innerJoin(parts,eq(parts.requestLineId,lines.id))
   .innerJoin(poLines,eq(poLines.id,parts.purchaseLineId)).innerJoin(orders,eq(orders.id,poLines.shipmentId))
   .where(and(eq(requests.id,requestId),isNull(requests.deletedAt),eq(requests.status,'submitted'),
     eq(parts.status,'accepted'),eq(parts.supplierId,orders.supplierId),eq(orders.id,poId),
     eq(lines.sku,poLines.sku),inArray(poLines.id,lineIds))).orderBy(poLines.id).for('update',{skipLocked:true});
 const originFor=await packingOrigins(tx,[requestId]);
 const matches=await receiptScope(tx,lineIds);
 if(rows.length!==lineIds.length||new Set(rows.map(r=>r.poLine)).size!==lineIds.length)
   throw new AppError(409,'Nguồn đã đổi hoặc đang được cập nhật. Tải lại phiếu xin lấy trước.');
 const owners=new Map<string,{orderId:string;lineId:string}>();
 for(const row of rows){
   const origin=originFor(row,poId);
   if(!origin || (row.warehouse && row.warehouse!==warehouse) || !matches(requestId,row.poLine,row.sku,warehouse))
     throw new AppError(409,destinationWarning,'EARLY_RECEIPT_SCOPE');
   if(!origin.packingLineId && !origin.packingOrderId)continue;
   const [line]=await tx.select({orderId:salesOrders.id}).from(salesOrderLines)
     .innerJoin(salesOrders,eq(salesOrders.id,salesOrderLines.orderId))
     .where(and(eq(salesOrderLines.id,origin.packingLineId??''),eq(salesOrders.id,origin.packingOrderId??''),
       or(isNull(salesOrderLines.inventoryPolicy),eq(salesOrderLines.inventoryPolicy,'managed')),eq(salesOrderLines.sku,row.sku),eq(salesOrders.channel,'crm'),ne(salesOrders.stockMode,'untracked'),
       inArray(salesOrders.status,['confirmed','delivering']))).for('update',{skipLocked:true});
   if(!line)throw new AppError(409,'Dòng đơn đã đổi hoặc đang được cập nhật. Tải lại để kiểm tra nguồn.');
   owners.set(row.poLine,{orderId:line.orderId,lineId:origin.packingLineId!});
   const owner=await packingOwner(tx,line.orderId);
   if(origin.packingEntity!==owner.entity || origin.lines?.[0]?.sku!==row.sku ||
      origin.packingWarehouse!==owner.warehouse || (owner.warehouse && owner.warehouse!==warehouse))
     throw new AppError(409,destinationWarning,'EARLY_RECEIPT_SCOPE');
 }
 return owners;
}

// Planning only. A confirmed early pickup is neither a receipt nor a release of stock holds.
export async function packingEarlyChoices(db:Db|Tx, member:Member, skus:string[], orderId:string, lockIds?:string[],warnings?:Map<string,string>,progress?:Map<string,{ticket:string;qty:number;received:number}[]>,quick?:QuickPickup[]):Promise<EarlyChoice[]> {
  if (!skus.length || !canUsePurchasing(member) || !canViewEarlyRequests(member) || !canSendEarlyRequest(member)) return [];
  const owner=await packingOwner(db,orderId);
  const warehouse=owner.warehouse;
  if(lockIds){
    const sources=await db.select({id:parts.purchaseLineId}).from(parts).where(inArray(parts.id,lockIds));
    await lockPackingSources(db as Tx,sources.map(s=>s.id));
  }
  const query = db.select({ id:parts.id, clientKey:requests.clientKey, quantity:parts.quantity, requestId:requests.id, ticket:requests.ticketNumber, pickupDate:requests.pickupDate,
    supplier:parts.supplierId, warehouse:orders.receivingWarehouseId, poLine:poLines.id,owner:lines.ownerSnapshot,bound:lines.orderLineId, sku:lines.sku })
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
  const used = await db.select({id:slipSources.allocationId,orderId:packingSlips.orderId,status:packingSlips.status,data:slipSources.snapshot}).from(slipSources).innerJoin(packingSlips,eq(packingSlips.id,slipSources.slipId))
    .where(and(inArray(slipSources.allocationId,rows.map(r=>r.id)),ne(packingSlips.status,'cancelled')));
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
    const claims=used.filter(u=>u.id===r.id);
    if(claims.length && (!progress || claims.length!==1 || claims[0]!.orderId!==orderId))continue;
    const a=available.find(x=>x.allocationId===r.id);
    if (!a || (!claims.length && a.remaining<=0)) continue;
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
    // A saved packing plan owns only goods received AFTER that plan, never the whole PO.
    if(claims.length){
      const claim=claims[0]!;
      if(!progress || !['draft','sent'].includes(claim.status))continue;
      let saved;
      try{saved=JSON.parse(claim.data);}catch{continue;}
      if(!saved?.orderLineId || (lineId && saved.orderLineId!==lineId) || saved.orderId!==orderId ||
         saved.entity!==owner.entity || saved.warehouse!==warehouse || saved.request!==r.requestId ||
         saved.po!==a.orderId || saved.poLine!==r.poLine || saved.supplier!==r.supplier ||
         !Number.isFinite(saved.receivedBefore) || !(saved.qty>0))continue;
      const list=progress.get(saved.orderLineId)??[];
      list.push({ticket:r.ticket,qty:saved.qty,received:Math.max(0,Math.min(saved.qty,a.receivedQty-saved.receivedBefore))});
      progress.set(saved.orderLineId,list);
      continue;
    }
    const refs=links.filter(l=>l.lineId===r.poLine && l.quantity>l.cancelledQuantity && l.sourceType!=='manual');
    if(refs.some(l=>l.sku!==r.sku || l.shipmentId!==a.orderId ||
      !(l.sourceType==='order'&&l.sourceId===orderId || l.sourceType==='quote'&&owner.quoteId&&l.sourceId===owner.quoteId)))continue;
    // Receiving an already earmarked PO fulfils the existing allocation. It
    // must never appear as a second source. Do not guess FIFO across lines.
    if(quick && warehouse && canReceive(member)){
      const active=reserved.filter(s=>s.sourceLineId===r.poLine);
      const target=active[0]?.orderLineId||lineId;
      const compatible=active.every(s=>s.orderId===orderId && s.orderLineId===target && s.sku===r.sku);
      const left=active.reduce((n,s)=>n+s.qty-s.fulfilledQty,0);
      const qty=active.length?Math.min(left,a.remaining):a.remaining;
      if(compatible && (!lineId||target===lineId) && qty>0 && available.filter(x=>x.requestId===r.requestId && x.purchaseLineId===r.poLine).length===1){
        const fingerprint=sha256Hex(JSON.stringify([orderId,owner.entity,warehouse,r.id,r.requestId,a.orderId,r.poLine,r.supplier,r.sku,target,qty,a.receivedQty,a.remaining,active.map(s=>[s.id,s.qty,s.fulfilledQty]).sort()]));
        quick.push({requestId:r.requestId,po:a.orderId,poLine:r.poLine,ticket:r.ticket,purchase:a.ticketNumber,qty,received:a.receivedQty,sku:r.sku,lineId:target,fingerprint,allocated:!!active.length});
      }
    }
    // A plan must not reuse the same units already allocated to the order.
    if(reserved.some(s=>s.sourceLineId===r.poLine && s.orderId===orderId && (!lineId || s.orderLineId===lineId)))continue;
    const limit=refs.length?refs.reduce((sum,l)=>sum+l.quantity-l.cancelledQuantity,0):a.ordered;
    const free=Math.min(a.ordered-(usage.get(r.poLine)??0),limit);
    if(!(a.remaining<=free+0.0005))continue;
    const binding={entity:owner.entity,warehouse,request:r.requestId,po:a.orderId,poLine:r.poLine,supplier:r.supplier,receivedBefore:a.receivedQty};
    const fingerprint=sha256Hex(JSON.stringify({orderId,lineId,part:r.id,sku:r.sku,qty:a.remaining,date:r.pickupDate,...binding}));
    const item={receivedQty:a.receivedQty,id:r.id,ticket:r.ticket,pickupDate:r.pickupDate,purchase:a.ticketNumber,sku:r.sku,lineId,qty:a.remaining,binding,fingerprint,selectableTogether:true};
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

// Recheck the same scoped offer under the receipt transaction's source lock.
export async function checkQuickPickup(tx:Tx,m:Member,raw:unknown,requestId:string|undefined,po:string,wh:string,items:{lineId:string;goodQty:number;damagedQty:number}[]){
 const q=raw as {orderId:string;lineId:string;fingerprint:string};
 const changed=()=>new AppError(409,'Nguồn hàng đã thay đổi. Tải lại đơn và chọn đúng phiếu xin hàng trước.','QUICK_PICKUP_CHANGED');
 if(!requestId||items.length!==1||!q||typeof q.orderId!=='string'||typeof q.lineId!=='string'||typeof q.fingerprint!=='string')throw changed();
 const [line]=await tx.select({id:salesOrderLines.id,sku:salesOrderLines.sku,qty:salesOrderLines.qty,deliveredQty:salesOrderLines.deliveredQty,revision:salesOrders.revision}).from(salesOrderLines)
   .innerJoin(salesOrders,eq(salesOrders.id,salesOrderLines.orderId))
   .where(and(orderScopeFor(m),eq(salesOrderLines.id,q.lineId),eq(salesOrders.id,q.orderId),eq(salesOrders.warehouseId,wh),
    eq(salesOrders.channel,'crm'),eq(salesOrders.stockMode,'managed'),inArray(salesOrders.status,['confirmed','delivering'])))
   .for('update',{skipLocked:true});
 if(!line?.sku)throw changed();
 const list:QuickPickup[]=[];
 const sameSku=await tx.select({id:salesOrderLines.id}).from(salesOrderLines)
   .where(and(eq(salesOrderLines.orderId,q.orderId),eq(salesOrderLines.sku,line.sku))).limit(2);
 const budget=(await lineDemand(tx,q.orderId)).forLine(line);
 const choices=await packingEarlyChoices(tx,m,[line.sku],q.orderId,undefined,undefined,undefined,list);
 const offers=quickOffers(line,line.revision,sameSku.length===1,budget,choices,list);
 const l=items[0]!;
 if(!offers.some(x=>x.fingerprint===q.fingerprint && x.requestId===requestId && x.po===po && x.poLine===l.lineId &&
    (!x.lineId||x.lineId===q.lineId) && l.goodQty+l.damagedQty<=x.qty+0.0005))throw changed();
}
