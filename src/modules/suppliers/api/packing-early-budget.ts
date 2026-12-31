import {slipSources} from '../../sales/packing-links.ts';
import {stockMoves} from '../../inventory/schema.ts';
import {and,eq,inArray,isNull,ne,sql} from 'drizzle-orm';
import {AppError} from '../../../core/errors.ts';
import {packingSlips,packingSlipLines,salesContracts,salesOrders,salesOrderLines} from '../../sales/schema.ts';
import {purchaseEarlyRequestAllocations as parts,purchaseEarlyRequestLines as lines,purchaseEarlyRequests as requests} from '../early-request-schema.ts';
import {incomingShipmentLines,incomingShipments,supplierReceipts,supplierReceiptLines,supplierOrderEvents} from '../schema.ts';
import {orderLineSources} from '../source-allocation-schema.ts';
import type {Db} from './purchase-store.ts';

type Tx=Parameters<Parameters<Db['transaction']>[0]>[0];
type Reader=Db|Tx;
export async function packingOwner(db:Reader,orderId:string){
 const [o]=await db.select({id:salesOrders.id,warehouse:salesOrders.warehouseId,quoteId:salesOrders.quoteId,
   type:salesOrders.quoteType,legal:salesContracts.legalEntity})
   .from(salesOrders).leftJoin(salesContracts,eq(salesContracts.orderId,salesOrders.id)).where(eq(salesOrders.id,orderId));
 if(!o)throw new AppError(409,'Không còn đơn để lập phiếu.');
 return {...o,entity:o.legal||(o.type==='VIGIFTS'?'VG':'BN')};
}

// Use the same line lock as sourcing/allocations. Never rely on the dialog's snapshot.
export async function lockPackingSources(tx:Tx,ids:string[]){
 for(const id of [...new Set(ids)].sort())
   await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'source-line:purchase:'+id}))`);
}

export async function packingClaims(db:Reader,ids:readonly string[]){
 if(!ids.length)return [];
 return db.select({poLine:parts.purchaseLineId,requestId:lines.requestId,qty:packingSlips.totalQty,
    orderId:packingSlips.orderId,part:parts.id,slip:packingSlips.id,data:slipSources.snapshot})
  .from(slipSources).innerJoin(packingSlips,eq(packingSlips.id,slipSources.slipId))
  .innerJoin(salesOrders,eq(salesOrders.id,packingSlips.orderId))
  .innerJoin(parts,eq(parts.id,slipSources.allocationId)).innerJoin(lines,eq(lines.id,parts.requestLineId))
  .where(and(ne(packingSlips.status,'cancelled'),
    ne(salesOrders.status,'cancelled'),inArray(parts.purchaseLineId,[...ids])));
}

// One receipt line counts once, even on event replay. Ordinary receipts never prove early pickup.
export async function receipts(db:Reader,ids:readonly string[]){
 const items=await db.select({line:supplierReceiptLines.lineId,
   id:supplierReceipts.id,po:supplierReceipts.shipmentId,sku:supplierReceiptLines.sku,
   qty:sql<number>`${supplierReceiptLines.goodQty}-${supplierReceiptLines.returnedGoodQty}`.mapWith(Number)})
   .from(supplierReceiptLines).innerJoin(supplierReceipts,eq(supplierReceipts.id,supplierReceiptLines.receiptId))
   .where(and(inArray(supplierReceiptLines.lineId,[...ids]),isNull(supplierReceipts.cancelledAt)));
 const moves=items.length?await db.select({id:stockMoves.refId,sku:stockMoves.sku,warehouse:stockMoves.warehouseId,qty:stockMoves.qty})
   .from(stockMoves).where(and(eq(stockMoves.kind,'receipt'),eq(stockMoves.refType,'supplier_receipt'),
     inArray(stockMoves.refId,[...new Set(items.map(i=>i.id))]))):[];
 const events=items.length?await db.select({po:supplierOrderEvents.shipmentId,data:supplierOrderEvents.data})
   .from(supplierOrderEvents).where(and(eq(supplierOrderEvents.action,'receive'),inArray(supplierOrderEvents.shipmentId,[...new Set(items.map(i=>i.po))]))):[];
 const proof=new Map<string,Set<string>>();
 for(const event of events){
   let data;try{data=JSON.parse(event.data);}catch{continue;}
   if(!data?.receiptId)continue;
   const key=event.po+':'+data.receiptId, set=proof.get(key)??new Set<string>();
   set.add(data.earlyRequestId||'');proof.set(key,set);
 }
 return items.map(i=>{
   const ids=proof.get(i.po+':'+i.id);
   const booked=moves.filter(m=>m.id===i.id && m.sku===i.sku);
   const warehouse=booked.length===1 && booked[0]!.qty>=i.qty?booked[0]!.warehouse:null;
   return {...i,warehouse,request:ids?.size===1?[...ids][0]:null};
 });
}

export const destinationWarning='Kho nhận không khớp nguồn đóng gói. Chọn đúng kho của đơn. Nếu ghi nhầm, nhờ Manager đối chiếu và hủy phiếu nhận sai trước khi nhận lại. Nếu hàng thực ở kho khác, lập phiếu điều chuyển về kho đích và đối chiếu chứng từ với kho trước khi lập lại kế hoạch. Không nhập lại hàng đã nhận.';

// Only net posted receipts for this request and PO line establish the physical destination.
// With no warehouse on the order, the first verified receipt fixes the destination.
function consistentDestination(goods:Awaited<ReturnType<typeof receipts>>,request:string,line:string,sku:string,warehouse:string|null,received?:number){
 const rows=goods.filter(g=>g.request===request&&g.line===line&&g.qty>0);
 const target=warehouse??rows[0]?.warehouse;
 return rows.every(g=>g.sku===sku&&!!g.warehouse&&g.warehouse===target) &&
   (received===undefined || Math.abs(rows.reduce((n,r)=>n+r.qty,0)-received)<0.0005);
}
export async function receiptScope(db:Reader,ids:string[]){
 const goods=await receipts(db,ids);
 return (request:string,line:string,sku:string,warehouse:string|null,received?:number)=>
   consistentDestination(goods,request,line,sku,warehouse,received);
}

type Claim = Awaited<ReturnType<typeof packingClaims>>[number];
type Arrival = Awaited<ReturnType<typeof receipts>>[number];

// Only the receipt's explicit request + PO line can discharge a packing claim.
// A reversal of goods already received before planning must also leave room
// to restore those goods before the planned quantity can be issued.
function outstanding(p:Claim,goods:Arrival[]){
 const saved=JSON.parse(p.data);
 const before=Number(saved.receivedBefore??0);
 const own=goods.filter(g=>g.line===p.poLine && g.request===p.requestId && g.po===saved.po)
   .reduce((n,g)=>n+g.qty,0);
 return Math.max(0,before+p.qty-own);
}

// Called with supplier_order_sources and PO line locks, after replay validation.
// Incoming quantities are good units only. Damaged units are still owed.
export async function checkReceiptCapacity(tx:Tx,linesIn:readonly {lineId:string;goodQty:number}[],
  progress:readonly {lineId:string;missing:number;sku:string}[],request:string|undefined,warehouse:string){
 const ids=linesIn.map(l=>l.lineId);
 const plans=await packingClaims(tx,ids);
 const accepted=ids.length?await tx.select({line:parts.purchaseLineId,request:lines.requestId,qty:parts.quantity})
   .from(parts).innerJoin(lines,eq(parts.requestLineId,lines.id))
   .innerJoin(requests,eq(requests.id,lines.requestId))
   .where(and(inArray(parts.purchaseLineId,ids),eq(parts.status,'accepted'),
     eq(requests.status,'submitted'),isNull(requests.deletedAt))):[];
 if(!plans.length&&!accepted.length)return [];
 const goods=await receipts(tx,ids);
 for(const line of progress){
   const row=linesIn.find(l=>l.lineId===line.lineId);
   if(!row?.goodQty)continue;
   const reservations=new Map<string,number>();
   for(const a of accepted.filter(a=>a.line===line.lineId&&a.request!==request))
     reservations.set(a.request,(reservations.get(a.request)??0)+a.qty);
   for(const [key,qty] of reservations){
     const got=goods.filter(g=>g.line===line.lineId&&g.request===key).reduce((n,g)=>n+g.qty,0);
     reservations.set(key,Math.max(0,qty-got));
   }
   const planned=new Map<string,number>();
   for(const p of plans.filter(p=>p.poLine===line.lineId)){
     if(p.requestId!==request){planned.set(p.requestId,(planned.get(p.requestId)??0)+outstanding(p,goods));continue;}
     const saved=JSON.parse(p.data);
     const owner=await packingOwner(tx,p.orderId);
     const [po]=await tx.select({warehouse:incomingShipments.receivingWarehouseId,supplier:incomingShipments.supplierId})
       .from(incomingShipments).where(eq(incomingShipments.id,saved.po));
     if(!po || po.supplier!==saved.supplier || saved.entity!==owner.entity || saved.warehouse!==owner.warehouse ||
        (po.warehouse && po.warehouse!==warehouse) || (owner.warehouse && owner.warehouse!==warehouse) ||
        goods.some(g=>g.line===line.lineId && g.request===request && g.qty>0 && g.warehouse!==warehouse))
       throw new AppError(409,'Kho hoặc nguồn hàng khác phiếu đóng gói. Kiểm tra lại phiếu xin lấy trước.','EARLY_RECEIPT_SCOPE');
   }
   for(const [key,qty] of planned)reservations.set(key,Math.max(qty,reservations.get(key)??0));
   const reserved=[...reservations.values()].reduce((n,q)=>n+q,0);
   const room=Math.max(0,Math.round((line.missing-reserved)*1000)/1000);
   if(row.goodQty>room+0.0005)throw new AppError(409,
     `${line.sku}: chỉ được nhận ${room} hàng đạt trên phiếu này. Còn ${Math.round(reserved*1000)/1000} dành cho phiếu xin trước hoặc đóng gói. Mở đúng phiếu xin lấy trước để nhận phần đã dành.`,
     'EARLY_RECEIPT_RESERVED');
 }
 return plans.map(p=>({...p,unreceived:outstanding(p,goods)}));
}

// Recheck the resulting net quantities in the same transaction, including
// other allocations that could not be fulfilled at this warehouse.
export async function assertPackingCapacity(tx:Tx,ids:string[]){
 const claimed=[...new Set((await packingClaims(tx,ids)).map(p=>p.poLine))];
 if(!claimed.length)return;
 const used=await purchaseUsage(tx,claimed);
 const rows=await tx.select().from(incomingShipmentLines).where(inArray(incomingShipmentLines.id,claimed));
 if(rows.length!==claimed.length || rows.some(l=>(used.get(l.id)??0)>l.quantity-l.creditedQty+0.0005))
   throw new AppError(409,'Không đủ hàng cho các nguồn đã phân bổ. Kiểm tra phiếu đóng gói và phân bổ trước khi tiếp tục.','EARLY_RECEIPT_RESERVED');
}

// Already received goods consume PO capacity. Do not count them twice as both
// a fulfilled allocation and a receipt. Pending packing plans consume the balance.
// Packing claims overlap the same request's allocation. Ordinary receipts
// consume PO capacity but never discharge an unrelated request.
export async function earlyCapacity(db:Reader,ids:readonly string[],exclude?:string,includeRequests=true){
 const result=new Map<string,{available:number;limit:number;used:number;tickets:string[]}>();
 const keys=[...new Set(ids)];
 if(!keys.length)return result;
 const sources=await db.select({id:incomingShipmentLines.id,qty:incomingShipmentLines.quantity,
   credit:incomingShipmentLines.creditedQty,closed:incomingShipments.remainderClosedAt,
   cancelled:incomingShipments.cancelledAt,approval:incomingShipments.approvalStatus})
   .from(incomingShipmentLines).innerJoin(incomingShipments,eq(incomingShipments.id,incomingShipmentLines.shipmentId))
   .where(inArray(incomingShipmentLines.id,keys));
 const allocations=!includeRequests?[]:await db.select({line:parts.purchaseLineId,request:lines.requestId,
   ticket:requests.ticketNumber,qty:parts.quantity}).from(parts)
   .innerJoin(lines,eq(parts.requestLineId,lines.id)).innerJoin(requests,eq(requests.id,lines.requestId))
   .where(and(inArray(parts.purchaseLineId,keys),ne(parts.status,'rejected'),isNull(requests.deletedAt),
     exclude?ne(requests.id,exclude):undefined));
 const orders=await db.select().from(orderLineSources).where(and(eq(orderLineSources.kind,'purchase'),
   inArray(orderLineSources.sourceLineId,[...ids]),inArray(orderLineSources.status,['active','fulfilled'])));
 const plans=await packingClaims(db,ids), goods=await receipts(db,ids);
 for(const source of sources){
   const id=source.id,arrived=goods.filter(g=>g.line===id);
   const rows=orders.filter(o=>o.sourceLineId===id);
   const open=rows.reduce((n,o)=>n+Math.max(0,o.qty-o.fulfilledQty),0);
   const fulfilled=rows.reduce((n,o)=>n+o.fulfilledQty,0);
   const pending=new Map<string,number>();
   let matched=0;
   for(const plan of plans.filter(p=>p.poLine===id)){
     const left=outstanding(plan,arrived);
     pending.set(plan.requestId,(pending.get(plan.requestId)??0)+left);
     matched+=Math.max(0,plan.qty-left);
   }
   const tickets:string[]=[];
   const requested=new Map<string,number>();
   for(const a of allocations.filter(a=>a.line===id)){
     requested.set(a.request,(requested.get(a.request)??0)+a.qty);
   }
   for(const [request,qty] of requested){
     const received=arrived.filter(g=>g.request===request).reduce((n,g)=>n+g.qty,0);
     const left=Math.max(0,qty-received);
     if(left)tickets.push(allocations.find(a=>a.request===request)!.ticket);
     pending.set(request,Math.max(pending.get(request)??0,left));
   }
   const used=open+[...pending.values()].reduce((n,v)=>n+v,0)
     +Math.max(fulfilled+matched,arrived.reduce((n,g)=>n+g.qty,0));
   const limit=source.closed||source.cancelled||source.approval!=='approved'?0:source.qty-source.credit;
   result.set(id,{limit,used,tickets,available:Math.max(0,Math.round((limit-used)*1000)/1000)});
 }
 return result;
}

export async function purchaseUsage(db:Reader,ids:readonly string[],includeRequests=false){
 if(includeRequests)return new Map([...(await earlyCapacity(db,ids))].map(([id,b])=>[id,b.used]));
 return new Map([...(await earlyCapacity(db,ids,undefined,false))].map(([id,b])=>[id,b.used]));
}

export async function checkEarlyIssue(tx:Tx,slipId:string,orderId:string,warehouse:string|null){
 const [proof]=await tx.select().from(slipSources).where(eq(slipSources.slipId,slipId));
 if(!proof){
   // Only the quote planner stamps the selling warehouse before issue. PXH slips
   // have no preselected stock warehouse. A note alone cannot establish origin.
   const result=await tx.execute(sql`SELECT 1 FROM packing_slips s JOIN sales_orders o ON o.id=s.order_id
     WHERE s.id=${slipId} AND o.id=${orderId} AND s.stock_warehouse_id=${warehouse}
     AND s.source='warehouse' AND s.plan_source='incoming' AND s.status='sent'
     AND o.channel='crm' AND o.quote_id IS NOT NULL AND s.created_by=o.created_by
     AND s.stock_warehouse_id=o.warehouse_id
     AND s.note='Kế hoạch từ báo giá: duyệt trước, xuất từng phần khi hàng thực có tại kho bán.'
     AND (s.source_note='Hàng đang chờ về' OR s.source_note LIKE 'Hàng đang chờ về · %')
     AND NOT EXISTS (SELECT FROM audit_logs WHERE id=s.id AND action='packing-early-plan')`);
   // postgres.js returns a row array, PGlite wraps it in a QueryResult.
   const [plan]=Array.isArray(result)?result:(result as {rows:unknown[]}).rows;
   if(plan)return undefined; // normal stock, holds and issue checks in packing-routes
   throw new AppError(409,'Phiếu hàng đang về chưa có liên kết. Đối chiếu dòng nguồn trước khi xuất.','EARLY_SOURCE_REQUIRED');
 }
 const saved=JSON.parse(proof.snapshot), owner=await packingOwner(tx,orderId);
 const [row]=await tx.select({sku:lines.sku,request:requests.id,po:incomingShipments.id,poLine:parts.purchaseLineId,
   supplier:parts.supplierId,warehouse:incomingShipments.receivingWarehouseId,qty:parts.quantity})
   .from(parts).innerJoin(lines,eq(lines.id,parts.requestLineId)).innerJoin(requests,eq(requests.id,lines.requestId))
   .innerJoin(incomingShipmentLines,eq(incomingShipmentLines.id,parts.purchaseLineId))
   .innerJoin(incomingShipments,eq(incomingShipments.id,incomingShipmentLines.shipmentId))
   .where(and(eq(parts.id,proof.allocationId),eq(parts.status,'accepted'),eq(requests.status,'submitted'),isNull(requests.deletedAt),
     eq(incomingShipmentLines.sku,lines.sku),eq(incomingShipments.supplierId,parts.supplierId),eq(incomingShipments.approvalStatus,'approved'),isNull(incomingShipments.cancelledAt)));
 const packed=await tx.select({qty:packingSlipLines.qty,line:salesOrderLines.id,sku:salesOrderLines.sku})
   .from(packingSlipLines).innerJoin(salesOrderLines,eq(salesOrderLines.id,packingSlipLines.orderLineId))
   .where(and(eq(packingSlipLines.slipId,slipId),eq(salesOrderLines.orderId,orderId),eq(salesOrderLines.sku,packingSlipLines.sku)));
 if(!row || !warehouse || saved.orderId!==orderId || saved.entity!==owner.entity || saved.warehouse!==owner.warehouse ||
   (owner.warehouse && owner.warehouse!==warehouse) || (row.warehouse && row.warehouse!==warehouse) ||
   saved.request!==row.request || saved.po!==row.po || saved.poLine!==row.poLine || saved.supplier!==row.supplier ||
   packed.length!==1 || packed[0]?.line!==saved.orderLineId || packed[0]?.sku!==row.sku || packed[0]?.qty!==saved.qty ||
   row.qty<saved.receivedBefore+saved.qty) throw new AppError(409,'Nguồn giao trước không còn khớp đơn hoặc kho. Kiểm tra lại trước khi xuất.');
 const goods=await receipts(tx,[row.poLine]);
 if(!consistentDestination(goods,row.request,row.poLine,row.sku,warehouse))
   throw new AppError(409,destinationWarning,'EARLY_RECEIPT_SCOPE');
 const matched=goods.filter(r=>r.po===row.po&&r.request===row.request&&r.sku===row.sku&&r.warehouse===warehouse&&r.qty>0);
 const net=matched.reduce((sum,r)=>sum+r.qty,0);
 if(!(net>=saved.receivedBefore+saved.qty)) throw new AppError(409,'Chưa nhận đủ hàng theo phiếu xin giao trước tại kho xuất. Chưa thể xác nhận đóng hàng.','EARLY_RECEIPT_REQUIRED');
 return matched.map(m=>m.id);
}

// Only goods actually booked after a plan consume the shared physical budget.
export async function plannedReceipts(db:Reader,plans:{warehouseId:string;id:string;sku:string;qty:number;data:string|null}[]){
 const saved=plans.flatMap(p=>{
   let a;try{a=JSON.parse(p.data??'');}catch{return [];}
   if(!a?.poLine || !a.request || !Number.isFinite(a.receivedBefore) || a.receivedBefore<0)return [];
   return [{...p,line:String(a.poLine),request:String(a.request),before:Number(a.receivedBefore)}];
 });
 const goods=saved.length?await receipts(db,[...new Set(saved.map(p=>p.line))]):[];
 return new Map(saved.map(p=>{
   const received=goods.filter(r=>r.warehouse===p.warehouseId&&r.line===p.line&&r.request===p.request&&r.sku===p.sku)
     .reduce((sum,r)=>sum+r.qty,0);
   return [p.id,Math.min(p.qty,Math.max(0,received-p.before))];
 }));
}
