import {lockSaleCatalog} from '../../sales/api/sale-inventory.ts';
import { purchaseUsage } from './packing-early-budget.ts';
import { and, asc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { AppError } from '../../../core/errors.ts';
import { auditLogs } from '../../../core/db/schema.ts';
import { json, readJson, type Router, type RouteContext } from '../../../core/http/router.ts';
import type { StaffEnv, SessionState } from '../../staff/api/auth-routes.ts';
import { salesOrders, salesOrderLines, orderStockHolds } from '../../sales/schema.ts';
import { orderScopeFor } from '../../sales/api/routes.ts';
import { lineDemand } from '../../sales/api/line-demand.ts';
import { arrivalHoldKey, lockHolds, OPEN_ENDED_HOLD, topUpWaitingOrders } from '../../sales/api/order-hold-store.ts';
import { stockTransfers, stockTransferLines } from '../../inventory/schema.ts';
import { supplierOrderSources, supplierReceipts, supplierReceiptLines, incomingShipments, incomingShipmentLines } from '../schema.ts';
import { warehouses } from '../../catalog/schema.ts';
import { readCatalogStock } from '../../catalog/api/stock-source.ts';
import { hiddenWarehouseIds } from '../../inventory/api/warehouse-access.ts';
import { canPurchaseProjection } from './purchase-projection.ts';
import { orderLineSources } from '../source-allocation-schema.ts';
import { lineCoverage, purchaseState, transferState, validQty, type CoverageAllocation } from '../domain/source-coverage.ts';

type Ctx = RouteContext<StaffEnv>;
type Db = StaffEnv['db'];
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type AnyDb = Db | Tx;
type Kind = 'purchase' | 'transfer';
const who = (c: Ctx) => (c.state.session as SessionState).member;
const nowIso = () => new Date().toISOString();
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const OPEN = ['active', 'fulfilled'] as const;

interface SourceLine { purchaseId?: string; id: string; kind: Kind; sku: string; capacity: number; exists: true; toWarehouseId: string | null; label: string;
  purchase?: { cancelled: boolean; approved: boolean; submitted: boolean; supplierConfirmed: boolean; arrivalDate: string | null }; transferStatus?: string }

/** Dòng nguồn + sức chứa. Đơn mua: quantity − credited (0 nếu huỷ). Điều chuyển: qty, hoặc lượng thực nhận khi đã nhận; huỷ / từ chối = 0. */
async function sourceLines(db: AnyDb, kind: Kind, ids: readonly string[]): Promise<Map<string, SourceLine>> {
  const out = new Map<string, SourceLine>();
  if (!ids.length) return out;
  if (kind === 'purchase') {
    const rows = await db.select({ id: incomingShipmentLines.id, sku: incomingShipmentLines.sku, quantity: incomingShipmentLines.quantity, credited: incomingShipmentLines.creditedQty,
      cancelledAt: incomingShipments.cancelledAt, approval: incomingShipments.approvalStatus, submittedAt: incomingShipments.submittedAt, supplierStatus: incomingShipments.supplierStatus,
      arrivalDate: incomingShipments.arrivalDate, receivingWarehouseId: incomingShipments.receivingWarehouseId, ticket: incomingShipments.ticketNumber, purchaseId: incomingShipments.id })
      .from(incomingShipmentLines).innerJoin(incomingShipments, eq(incomingShipments.id, incomingShipmentLines.shipmentId)).where(inArray(incomingShipmentLines.id, [...ids]));
    for (const r of rows) out.set(r.id, { id: r.id, kind, sku: r.sku, exists: true, toWarehouseId: r.receivingWarehouseId, purchaseId: r.purchaseId, label: r.ticket || 'Đơn mua NCC',
      capacity: r.cancelledAt ? 0 : r3(Math.max(0, r.quantity - r.credited)),
      purchase: { cancelled: !!r.cancelledAt, approved: r.approval === 'approved', submitted: !!r.submittedAt || r.approval === 'approved', supplierConfirmed: r.supplierStatus === 'confirmed', arrivalDate: r.arrivalDate } });
  } else {
    const rows = await db.select({ id: stockTransferLines.id, sku: stockTransferLines.sku, qty: stockTransferLines.qty, received: stockTransferLines.receivedQty,
      status: stockTransfers.status, to: stockTransfers.toWarehouseId, no: stockTransfers.transferNo })
      .from(stockTransferLines).innerJoin(stockTransfers, eq(stockTransfers.id, stockTransferLines.transferId)).where(inArray(stockTransferLines.id, [...ids]));
    for (const r of rows) out.set(r.id, { id: r.id, kind, sku: r.sku, exists: true, toWarehouseId: r.to, label: r.no, transferStatus: r.status,
      capacity: ['rejected', 'cancelled'].includes(r.status) ? 0 : r.status === 'done' ? r3(r.received ?? r.qty) : r.qty });
  }
  return out;
}

/** Tổng đã phân bổ (đang mở + đã về) vào từng dòng nguồn, gộp mọi đơn. */
async function allocatedBySource(db: AnyDb, kind: Kind, ids: readonly string[], exceptId?: string) {
  if (!ids.length) return new Map<string, number>();
  if(kind==='purchase' && !exceptId)return purchaseUsage(db,ids,true);
  const rows = await db.select({ id: orderLineSources.sourceLineId, qty: sql<number>`sum(${orderLineSources.qty})`.mapWith(Number) }).from(orderLineSources)
    .where(and(eq(orderLineSources.kind, kind), inArray(orderLineSources.sourceLineId, [...ids]), inArray(orderLineSources.status, [...OPEN]), exceptId ? ne(orderLineSources.id, exceptId) : undefined))
    .groupBy(orderLineSources.sourceLineId);
  return new Map(rows.map(r => [r.id, r3(r.qty)]));
}

const sourceLock = (tx: Tx, kind: Kind, id: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'source-line:' + kind + ':' + id}))`);

async function audit(tx: AnyDb, actorId: string | null, action: string, entityId: string, data: unknown) {
  await tx.insert(auditLogs).values({ id: crypto.randomUUID(), actorId, module: 'suppliers', action, entityType: 'order_line_sources', entityId, data: JSON.stringify(data), createdAt: nowIso() });
}

// ───────────────────────── Vòng đời (gọi trong transaction của chứng từ gốc) ─────────────────────────

/** Huỷ đơn / HĐKT: trả lại mọi phân bổ đang mở. */
export async function releaseOrderSources(tx: AnyDb, orderId: string, by: string | null, reason: string) {
  const at = nowIso();
  const done = await tx.update(orderLineSources).set({ status: 'released', releasedAt: at, releasedBy: by, releasedReason: reason.slice(0, 500) })
    .where(and(eq(orderLineSources.orderId, orderId), eq(orderLineSources.status, 'active'))).returning({ id: orderLineSources.id });
  if (done.length) await audit(tx, by, 'source-release-order', orderId, { reason, ids: done.map(d => d.id) });
  return done.length;
}

/** Nguồn bị huỷ (đơn mua huỷ, điều chuyển huỷ / từ chối / sửa): trả lại phân bổ đang mở. Không đụng phần đã về (fulfilled). */
export async function releaseSourceLines(tx: AnyDb, kind: Kind, sourceLineIds: readonly string[], by: string | null, reason: string) {
  if (!sourceLineIds.length) return 0;
  const at = nowIso();
  const done = await tx.update(orderLineSources).set({ status: 'released', releasedAt: at, releasedBy: by, releasedReason: reason.slice(0, 500) })
    .where(and(eq(orderLineSources.kind, kind), inArray(orderLineSources.sourceLineId, [...sourceLineIds]), eq(orderLineSources.status, 'active'))).returning({ id: orderLineSources.id, orderId: orderLineSources.orderId });
  if (done.length) await audit(tx, by, 'source-release-source', kind + ':' + sourceLineIds[0], { reason, ids: done.map(d => d.id) });
  return done.length;
}

/** Phân bổ đang mở theo dòng đơn: chặn sửa đơn giảm dưới lượng đã phân bổ / xoá dòng đã phân bổ. */
export async function openSourcesByLine(db: AnyDb, lineIds: readonly string[]) {
  if (!lineIds.length) return new Map<string, number>();
  const rows = await db.select({ id: orderLineSources.orderLineId, qty: sql<number>`sum(${orderLineSources.qty}-${orderLineSources.fulfilledQty})`.mapWith(Number) }).from(orderLineSources)
    .where(and(inArray(orderLineSources.orderLineId, [...lineIds]), eq(orderLineSources.status, 'active'))).groupBy(orderLineSources.orderLineId);
  return new Map(rows.map(r => [r.id, r3(r.qty)]));
}

/** Gọi TRƯỚC lockLedger khi sắp nhận hàng: khoá giữ hàng trước sổ kho (cùng thứ tự với xác nhận xuất kho) – hàng về có thể giữ cho đơn theo nguồn hoặc bù phần thiếu. */
export async function prepareSourceReceipt(tx: Tx, _kind: Kind, sourceLineIds: readonly string[]) {
  if (sourceLineIds.length) await lockHolds(tx);
}

/**
 * Hàng về kho: tự giữ hàng cho đúng dòng đơn đã phân bổ (anh Thái chốt 23/12/2026), lần lượt theo thứ tự phân bổ, tối đa lượng thực nhận.
 * Chỉ khi kho nhận = kho bán của đơn, đơn còn hiệu lực (kể cả nháp – nguồn chọn lúc sinh đơn được khoanh luôn, anh chốt 25/12/2026), quản lý tồn.
 * Giữ tới khi giao / huỷ. Phần về chưa gắn dòng đơn nào: bù cho đơn đã duyệt còn thiếu, đơn duyệt sớm trước (topUpWaitingOrders). `ref` gắn vào client_key của giữ hàng để huỷ phiếu nhận hoàn lại được.
 * Caller đã gọi prepareSourceReceipt (khoá giữ hàng) trước lockLedger.
 */
export async function fulfilSourceReceipt(tx: Tx, kind: Kind, received: readonly { sourceLineId: string; qty: number; sku?: string }[], warehouseId: string, ref: string, by: string) {
  const at = nowIso();
  let held = 0;
  const unassigned = new Map<string, number>();
  const priority:{orderId:string;sku:string;qty:number;rank:number}[]=[];
  for (const { sourceLineId, qty, sku } of received) {
    let left = r3(qty);
    if (!(left > 0)) continue;
    const rows = await tx.select({ a: orderLineSources, o: salesOrders }).from(orderLineSources).innerJoin(salesOrders, eq(salesOrders.id, orderLineSources.orderId))
      .where(and(eq(orderLineSources.kind, kind), eq(orderLineSources.sourceLineId, sourceLineId), eq(orderLineSources.status, 'active')))
      .orderBy(asc(orderLineSources.createdAt), asc(orderLineSources.id)).for('update');
    for (const { a, o } of rows) {
      if (left <= 0.0005) break;
      if (o.warehouseId !== warehouseId || o.channel !== 'crm' || o.stockMode !== 'managed' || o.holdMode !== 'capped' || !['draft', 'confirmed', 'delivering'].includes(o.status)) continue;
      if(o.lineInventory){
        await lockSaleCatalog(tx,o);
        const [target]=await tx.select({id:salesOrderLines.id}).from(salesOrderLines).where(and(eq(salesOrderLines.id,a.orderLineId),eq(salesOrderLines.orderId,o.id),eq(salesOrderLines.sku,a.sku),eq(salesOrderLines.inventoryPolicy,'managed')));
        if(!target)throw new AppError(409,'Kiểm tra dòng nhận nguồn trước khi giữ hàng.');
      }
      const take = r3(Math.min(left, a.qty - a.fulfilledQty));
      if (!(take > 0)) continue;
      await tx.insert(orderStockHolds).values({ id: crypto.randomUUID(), orderId: o.id, orderLineId: a.orderLineId, sku: a.sku, warehouseId, qty: take, source: 'auto', status: 'active',
        expiresAt: OPEN_ENDED_HOLD, clientKey: `src:${a.id}:${ref}`, createdBy: by, createdAt: at });
      const filled = r3(a.fulfilledQty + take);
      await tx.update(orderLineSources).set({ fulfilledQty: filled, ...(filled >= a.qty - 0.0005 ? { status: 'fulfilled' as const, fulfilledAt: at } : {}) }).where(eq(orderLineSources.id, a.id));
      left = r3(left - take); held = r3(held + take);
    }
    // Older purchases may name a document but not an immutable sales line.
    // Only prioritize a unique match, never choose among duplicate lines.
    if(kind==='purchase' && sku && left>0.0005){
      const links=await tx.select().from(supplierOrderSources).where(and(
        eq(supplierOrderSources.lineId,sourceLineId),eq(supplierOrderSources.sku,sku),
        inArray(supplierOrderSources.sourceType,['order','quote'])))
        .orderBy(asc(supplierOrderSources.sourceType),asc(supplierOrderSources.createdAt),asc(supplierOrderSources.id));
      if(links.length){
        const [net]=await tx.select({qty:sql<number>`sum(${supplierReceiptLines.goodQty}-${supplierReceiptLines.returnedGoodQty})`.mapWith(Number)})
          .from(supplierReceiptLines).innerJoin(supplierReceipts,eq(supplierReceipts.id,supplierReceiptLines.receiptId))
          .where(and(eq(supplierReceiptLines.lineId,sourceLineId),isNull(supplierReceipts.cancelledAt)));
        let skip=Math.max(0,r3((net?.qty??0)-left)),room=left;
        for(const link of links){
          const requested=r3(link.quantity-link.cancelledQuantity);
          const amount=Math.min(room,Math.max(0,r3(requested-skip)));
          skip=Math.max(0,r3(skip-requested));
          if(!link.sourceId||amount<=0)continue;
          const owners=await tx.select({id:salesOrders.id}).from(salesOrders)
            .innerJoin(salesOrderLines,eq(salesOrderLines.orderId,salesOrders.id))
            .where(and(eq(link.sourceType==='order'?salesOrders.id:salesOrders.quoteId,link.sourceId),
              eq(salesOrders.channel,'crm'),ne(salesOrders.status,'cancelled'),eq(salesOrderLines.sku,sku))).limit(2);
          if(owners.length>1)throw new AppError(409,'Nguồn có nhiều dòng cùng mã. Gắn đúng dòng đơn trước khi nhận.','ARRIVAL_AMBIGUOUS');
          if(owners.length)priority.push({orderId:owners[0]!.id,sku,qty:amount,rank:link.sourceType==='order'?0:1});
          room=r3(room-amount);
        }
      }
    }
    if (sku && left > 0.0005) unassigned.set(sku, r3((unassigned.get(sku) ?? 0) + left));
  }
  if (held > 0) await audit(tx, by, 'source-fulfil', ref, { kind, warehouseId, held });
  // Phần về không gắn dòng đơn nào: giữ bù cho đơn / HĐKT đã duyệt đang thiếu hàng ở kho này.
  const toppedUp = await topUpWaitingOrders(tx, warehouseId, unassigned, by, ref, priority);
  return r3(held + toppedUp.reduce((n, o) => n + o.lines.reduce((m, l) => m + l.qty, 0), 0));
}

// Destination and order are locked by assertEarlyDestination before lockHolds/lockLedger.
// Never offer the excess to FIFO. The original line may already hold stock or have a slip.
export async function holdEarlyReceipt(tx:Tx,owner:{orderId:string;lineId:string},sku:string,good:number,warehouseId:string,ref:string,by:string){
  const [row]=await tx.select({line:salesOrderLines,order:salesOrders}).from(salesOrderLines)
    .innerJoin(salesOrders,eq(salesOrders.id,salesOrderLines.orderId))
    .where(and(eq(salesOrderLines.id,owner.lineId),eq(salesOrders.id,owner.orderId),eq(salesOrderLines.sku,sku)));
  if(!row || (row.order.warehouseId && row.order.warehouseId!==warehouseId))
    throw new AppError(409,'Kiểm tra lại dòng đơn và kho nhận.','EARLY_RECEIPT_SCOPE');
  if(row.order.holdMode!=='capped'||!row.order.warehouseId)return;
  if(row.order.lineInventory)await lockSaleCatalog(tx,row.order);
  const at=nowIso();
  const qty=r3(Math.min(good,(await lineDemand(tx,owner.orderId,at)).forLine(row.line).toHold));
  if(qty<=0)return;
  await tx.insert(orderStockHolds).values({id:crypto.randomUUID(),orderId:owner.orderId,orderLineId:owner.lineId,
    sku,warehouseId,qty,source:'auto',status:'active',expiresAt:OPEN_ENDED_HOLD,
    clientKey:arrivalHoldKey(ref,true),createdBy:by,createdAt:at});
}

/** Huỷ phiếu nhận: huỷ phần giữ hàng còn hiệu lực đã tạo từ phiếu, đưa lại phân bổ về đang mở đúng lượng đó. */
export async function revertSourceReceipt(tx: Tx, ref: string, by: string) {
  // Phần giữ bù cho đơn đang thiếu từ chính chứng từ này: nhả theo (hàng không còn về).
  const arrival = await tx.update(orderStockHolds).set({ status: 'released', closedAt: nowIso(), closedBy: by })
    .where(and(inArray(orderStockHolds.clientKey, [arrivalHoldKey(ref),arrivalHoldKey(ref,true)]), eq(orderStockHolds.status, 'active'))).returning({ id: orderStockHolds.id });
  if (arrival.length) await audit(tx, by, 'source-revert-arrival-holds', ref, { holds: arrival.map(h => h.id) });
  const holds = await tx.select().from(orderStockHolds).where(and(sql`${orderStockHolds.clientKey} like ${'src:%:' + ref}`, eq(orderStockHolds.status, 'active'))).for('update');
  // Receipt cancellation already holds the supplier and stock gates. Never wait
  // behind a writer taking these in another order. Roll the whole reversal back.
  const ids=[...new Set(holds.map(h=>h.orderId))].sort();
  if(ids.length){
    const locked=await tx.select({id:salesOrders.id}).from(salesOrders)
      .where(inArray(salesOrders.id,ids)).orderBy(asc(salesOrders.id)).for('update',{skipLocked:true});
    if(locked.length!==ids.length)throw new AppError(409,'Đơn đang thay đổi. Tải lại trước khi huỷ nhận.');
  }
  const at = nowIso();
  for (const h of holds) {
    const allocationId = h.clientKey!.split(':')[1]!;
    await tx.update(orderStockHolds).set({ status: 'released', closedAt: at, closedBy: by }).where(eq(orderStockHolds.id, h.id));
    await tx.update(orderLineSources).set({ fulfilledQty: sql`greatest(0, ${orderLineSources.fulfilledQty} - ${h.qty})`, status: 'active', fulfilledAt: null })
      .where(and(eq(orderLineSources.id, allocationId), ne(orderLineSources.status, 'released')));
  }
  // An expired hold may already have been replaced. A regular packing slip
  // may also depend on the receipt. Neither can coexist with a reopened source.
  for(const id of ids){
    const demand=await lineDemand(tx,id,at);
    const lines=await tx.select().from(salesOrderLines).where(eq(salesOrderLines.orderId,id));
    for(const line of lines){
      if(!holds.some(h=>h.orderLineId===line.id))continue;
      const b=demand.forLine(line);
      if(b.open+b.early+Math.max(b.regular,b.held)>b.need+.0005)
        throw new AppError(409,'Huỷ nhận sẽ làm trùng nguồn. Kiểm tra giữ hàng, phiếu đóng gói và phân bổ của dòng đơn.','SOURCE_OVER_NEED');
    }
  }
  if (holds.length) await audit(tx, by, 'source-revert-receipt', ref, { holds: holds.map(h => h.id) });
}

/** Điều chuyển đổi trạng thái (hook inventory, trong transaction): huỷ / từ chối → trả phân bổ; đã nhận → giữ hàng tại kho đến. */
export async function onTransferStatus(tx: Tx, transferId: string, status: string, by: string) {
  const lines = await tx.select().from(stockTransferLines).where(eq(stockTransferLines.transferId, transferId));
  if (['rejected', 'cancelled', 'edited'].includes(status))
    return void await releaseSourceLines(tx, 'transfer', lines.map(l => l.id), by, status === 'edited' ? 'Sửa phiếu điều chuyển' : status === 'rejected' ? 'Điều chuyển bị từ chối' : 'Huỷ điều chuyển');
  if (status === 'done') {
    const [t] = await tx.select({ to: stockTransfers.toWarehouseId, no: stockTransfers.transferNo }).from(stockTransfers).where(eq(stockTransfers.id, transferId));
    await fulfilSourceReceipt(tx, 'transfer', lines.map(l => ({ sourceLineId: l.id, qty: l.receivedQty ?? 0, sku: l.sku })), t!.to, 'transfer:' + transferId, by);
  }
}

/** Trước khi điều chuyển ghi sổ kho (đã nhận) hoặc bị sửa: khoá giữ hàng nếu có phân bổ. */
export async function prepareTransfer(tx: Tx, transferId: string) {
  const lines = await tx.select({ id: stockTransferLines.id }).from(stockTransferLines).where(eq(stockTransferLines.transferId, transferId));
  await prepareSourceReceipt(tx, 'transfer', lines.map(l => l.id));
}

/** Một lệnh phân bổ (route riêng, hoặc kèm lúc lập đơn mua / phiếu điều chuyển từ hồ sơ – cùng transaction với chứng từ nguồn). */
export async function allocateInTx(tx: Tx, m: Parameters<typeof orderScopeFor>[0],
  input: { orderId: string; orderLineId: unknown; kind: unknown; sourceLineId: unknown; qty: unknown; clientKey: unknown; expectedRevision?: unknown }) {
  const clientKey = typeof input.clientKey === 'string' ? input.clientKey.trim() : '', kind = input.kind as Kind;
  const sourceLineId = typeof input.sourceLineId === 'string' ? input.sourceLineId : '', orderLineId = typeof input.orderLineId === 'string' ? input.orderLineId : '', qty = input.qty;
  if (clientKey.length < 8 || clientKey.length > 200) throw new AppError(400, 'Thiếu mã chống gửi lặp.');
  if (!['purchase', 'transfer'].includes(kind) || !sourceLineId || !orderLineId || !validQty(qty)) throw new AppError(400, 'Nguồn, dòng đơn hoặc số lượng không hợp lệ.');
  // Take the source gate before the sales order. Otherwise an allocation can
  // hold the order waiting for a PO line, while receipt reversal waits for
  // stock holds and a warehouse issue holds those waiting for the order.
  // Independent allocations still run together; the sorted line lock decides capacity.
  if(kind==='purchase')await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtext('supplier_order_sources'))`);
  const [o] = await tx.select().from(salesOrders).where(and(eq(salesOrders.id, input.orderId), orderScopeFor(m))).for('update');
  if (!o) throw new AppError(404, 'Không tìm thấy đơn hàng / HĐKT.');
  const [prior] = await tx.select().from(orderLineSources).where(and(eq(orderLineSources.createdBy, m.id), eq(orderLineSources.clientKey, clientKey)));
  if (prior) {
    if (prior.orderId !== o.id || prior.orderLineId !== orderLineId || prior.sourceLineId !== sourceLineId || prior.kind !== kind || prior.qty !== qty) throw new AppError(409, 'Mã yêu cầu đã dùng cho nội dung khác.');
    return prior.id;
  }
  if (o.stockMode === 'untracked') throw new AppError(409, 'Đơn Sale không quản lý tồn, không phân bổ nguồn.', 'SOURCE_UNTRACKED_ORDER');
  if (o.channel !== 'crm' || !['draft', 'confirmed', 'delivering'].includes(o.status)) throw new AppError(409, 'Chỉ phân bổ nguồn cho đơn / HĐKT đang hiệu lực, chưa giao xong.', 'SOURCE_ORDER_STATUS');
  if (input.expectedRevision !== undefined && input.expectedRevision !== o.revision) throw new AppError(409, 'Đơn hàng / HĐKT vừa thay đổi. Tải lại trang.', 'ORDER_CHANGED');
  const [line] = await tx.select().from(salesOrderLines).where(and(eq(salesOrderLines.id, orderLineId), eq(salesOrderLines.orderId, o.id)));
  if (!line || (line.inventoryPolicy&&line.inventoryPolicy!=="managed") || !line.sku.trim()) throw new AppError(400, 'Dòng hàng không thuộc đơn này.');
  await sourceLock(tx, kind, sourceLineId);
  const src = (await sourceLines(tx, kind, [sourceLineId])).get(sourceLineId);
  if (!src) throw new AppError(404, 'Không tìm thấy dòng nguồn.');
  if (src.sku.trim().toLowerCase() !== line.sku.trim().toLowerCase()) throw new AppError(409, `Nguồn là mã ${src.sku}, không khớp dòng đơn ${line.sku}.`, 'SOURCE_SKU_MISMATCH');
  if (kind === 'transfer') {
    if (!o.warehouseId || src.toWarehouseId !== o.warehouseId) throw new AppError(409, 'Điều chuyển phải về đúng kho bán của đơn.', 'SOURCE_WAREHOUSE_MISMATCH');
    if (!['pending', 'approved', 'shipped'].includes(src.transferStatus ?? '')) throw new AppError(409, 'Phiếu điều chuyển đã xong hoặc đã huỷ.', 'SOURCE_CLOSED');
  } else {
    if (src.purchase!.cancelled) throw new AppError(409, 'Đơn mua NCC đã huỷ.', 'SOURCE_CLOSED');
    if (src.toWarehouseId && o.warehouseId && src.toWarehouseId !== o.warehouseId) throw new AppError(409, 'Đơn mua nhận về kho khác kho bán của đơn.', 'SOURCE_WAREHOUSE_MISMATCH');
  }
  const used = (await allocatedBySource(tx, kind, [sourceLineId])).get(sourceLineId) ?? 0;
  if (used + qty > src.capacity + 0.0005) throw new AppError(409, `Nguồn chỉ còn ${r3(Math.max(0, src.capacity - used))} ${line.unit}.`, 'SOURCE_OVER_CAPACITY');
  const {toAdd}= (await lineDemand(tx,o.id)).forLine(line);
  if (qty>toAdd+0.0005) throw new AppError(409, `"${line.name}" chỉ còn thiếu ${toAdd} ${line.unit} chưa có nguồn.`, 'SOURCE_OVER_NEED');
  const newId = crypto.randomUUID();
  await tx.insert(orderLineSources).values({ id: newId, orderId: o.id, orderLineId: line.id, sku: line.sku, kind, sourceLineId, qty, clientKey, createdBy: m.id, createdAt: nowIso() });
  await audit(tx, m.id, 'source-allocate', newId, { orderId: o.id, orderLineId: line.id, kind, sourceLineId, qty });
  return newId;
}

/** Hook inventory: phiếu điều chuyển lập từ hồ sơ đơn – phân bổ ngay các dòng (cùng transaction). */
export async function allocateTransferLines(tx: Tx, m: Parameters<typeof orderScopeFor>[0], transferId: string, items: readonly { orderId: string; orderLineId: string; sku: string; qty: number }[]) {
  const lines = await tx.select().from(stockTransferLines).where(eq(stockTransferLines.transferId, transferId));
  for (const [i, it] of items.entries()) {
    const line = lines.find(l => l.sku.toLowerCase() === String(it.sku).toLowerCase());
    if (!line) throw new AppError(400, `Mã ${it.sku} không có trên phiếu điều chuyển.`);
    await allocateInTx(tx, m, { orderId: it.orderId, orderLineId: it.orderLineId, kind: 'transfer', sourceLineId: line.id, qty: it.qty, clientKey: `transfer:${transferId}:${i}` });
  }
}

// ───────────────────────── API ─────────────────────────

async function loadOrder(c: Ctx, db: AnyDb, id: string) {
  const [o] = await db.select().from(salesOrders).where(and(eq(salesOrders.id, id), orderScopeFor(who(c)))).limit(1);
  if (!o) throw new AppError(404, 'Không tìm thấy đơn hàng / HĐKT.');
  return o;
}

export function registerSourceAllocationRoutes(router: Router<StaffEnv>) {
  router.get('/orders/:id/sourcing', async c => {
    const db = c.env.db, o = await loadOrder(c, db, c.params.id!), now = nowIso();
    if (o.stockMode === 'untracked') return json({ orderId: o.id, untracked: true, lines: [], allocations: [], candidates: [] });
    const lines = (await db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId, o.id)).orderBy(asc(salesOrderLines.lineNo))).filter(l => (!l.inventoryPolicy||l.inventoryPolicy==="managed") && l.sku.trim() && l.qty > 0);
    const {sources:all,forLine}=await lineDemand(db,o.id,now);
    all.sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
    const open = all.filter(a => a.status === 'active');
    const ids = (k: Kind) => [...new Set(open.filter(a => a.kind === k).map(a => a.sourceLineId))];
    const [purchases, transfers, pAlloc, tAlloc] = await Promise.all([sourceLines(db, 'purchase', ids('purchase')), sourceLines(db, 'transfer', ids('transfer')),
      allocatedBySource(db, 'purchase', ids('purchase')), allocatedBySource(db, 'transfer', ids('transfer'))]);
    const state = (a: typeof open[number]) => {
      const s = a.kind === 'purchase' ? purchases.get(a.sourceLineId) : transfers.get(a.sourceLineId);
      const over = !!s && (a.kind === 'purchase' ? pAlloc : tAlloc).get(a.sourceLineId)! > s.capacity + 0.0005;
      return a.kind === 'purchase'
        ? purchaseState({ exists: !!s, cancelled: !!s?.purchase?.cancelled, approved: !!s?.purchase?.approved, submitted: !!s?.purchase?.submitted, supplierConfirmed: !!s?.purchase?.supplierConfirmed, arrivalDate: s?.purchase?.arrivalDate ?? null, overAllocated: over }, o.expectedDeliveryDate)
        : transferState({ exists: !!s, status: s?.transferStatus ?? '', overAllocated: over });
    };
    const coverageInput: CoverageAllocation[] = open.map(a => ({ orderLineId: a.orderLineId, open: r3(a.qty - a.fulfilledQty), state: state(a) }));
    for(const line of lines){
      const {early}=forLine(line);
      if(early>0)coverageInput.push({orderLineId:line.id,open:early,state:'purchase_pending'});
    }
    // Nguồn còn chọn được: dòng đơn mua cùng SKU chưa huỷ, kho nhận trống hoặc = kho bán; điều chuyển về kho bán chưa xong.
    const skus = [...new Set(lines.map(l => l.sku))];
    const [pc, tc] = skus.length ? await Promise.all([
      db.select({ id: incomingShipmentLines.id }).from(incomingShipmentLines).innerJoin(incomingShipments, eq(incomingShipments.id, incomingShipmentLines.shipmentId))
        .where(and(inArray(incomingShipmentLines.sku, skus), isNull(incomingShipments.cancelledAt), isNull(incomingShipments.receivedAt), eq(incomingShipments.source, 'supplier-order'),
          o.warehouseId ? or(isNull(incomingShipments.receivingWarehouseId), eq(incomingShipments.receivingWarehouseId, o.warehouseId)) : undefined)).limit(200),
      o.warehouseId ? db.select({ id: stockTransferLines.id }).from(stockTransferLines).innerJoin(stockTransfers, eq(stockTransfers.id, stockTransferLines.transferId))
        .where(and(inArray(stockTransferLines.sku, skus), eq(stockTransfers.toWarehouseId, o.warehouseId), inArray(stockTransfers.status, ['pending', 'approved', 'shipped']))).limit(200) : Promise.resolve([]),
    ]) : [[], []];
    const [pInfo, tInfo, pUsed, tUsed] = await Promise.all([sourceLines(db, 'purchase', pc.map(x => x.id)), sourceLines(db, 'transfer', tc.map(x => x.id)),
      allocatedBySource(db, 'purchase', pc.map(x => x.id)), allocatedBySource(db, 'transfer', tc.map(x => x.id))]);
    const candidates = [...[...pInfo.values()].map(s => ({ s, used: pUsed.get(s.id) ?? 0 })), ...[...tInfo.values()].map(s => ({ s, used: tUsed.get(s.id) ?? 0 }))]
      .map(({ s, used }) => ({ kind: s.kind, sourceLineId: s.id, purchaseId: canPurchaseProjection(who(c)) ? s.purchaseId : undefined, sku: s.sku, label: s.label, free: r3(Math.max(0, s.capacity - used)), arrivalDate: s.purchase?.arrivalDate ?? null,
        state: s.kind === 'purchase' ? purchaseState({ exists: true, cancelled: false, approved: !!s.purchase?.approved, submitted: !!s.purchase?.submitted, supplierConfirmed: !!s.purchase?.supplierConfirmed, arrivalDate: s.purchase?.arrivalDate ?? null, overAllocated: false }, o.expectedDeliveryDate) : transferState({ exists: true, status: s.transferStatus ?? '', overAllocated: false }) }))
      .filter(x => x.free > 0);
    // Kho khác còn hàng (xin điều chuyển về kho bán) và quyền lập nháp đơn mua – để giao diện chỉ hiện thao tác người xem làm được.
    const hidden = await hiddenWarehouseIds(db, who(c));
    const stock = skus.length && o.warehouseId ? (await readCatalogStock(db, skus, who(c))).filter(r => r.warehouseId !== o.warehouseId && !hidden.has(r.warehouseId) && r.quantity > 0) : [];
    const whNames = new Map((stock.length ? await db.select({ id: warehouses.id, name: warehouses.name, kind: warehouses.kind, active: warehouses.active }).from(warehouses).where(inArray(warehouses.id, [...new Set(stock.map(r => r.warehouseId))])) : [])
      .filter(w => w.kind === 'stock' && w.active).map(w => [w.id, w.name]));
    const [own] = o.warehouseId ? await db.select({ name: warehouses.name }).from(warehouses).where(eq(warehouses.id, o.warehouseId)) : [];
    const transferFrom = [...whNames].map(([id, name]) => ({ warehouseId: id, name, stock: Object.fromEntries(stock.filter(r => r.warehouseId === id).map(r => [r.sku, r.quantity])) }));
    return json({ orderId: o.id, untracked: false, warehouseId: o.warehouseId, expectedDeliveryDate: o.expectedDeliveryDate, warehouseName: own?.name ?? '', orderNo: o.orderNo, canPurchase: canPurchaseProjection(who(c)), transferFrom,
      lines: lines.map(l => {
        const {issued,held,extraPlan,toAdd}=forLine(l);
        const coverage=lineCoverage({lineId:l.id,qty:l.qty,deliveredQty:l.deliveredQty,issued,held},coverageInput);
        // A regular packing plan reserves demand, not supplier stock or a confirmed hold.
        return {name:l.name,sku:l.sku,unit:l.unit,qty:l.qty,...coverage,plannedPacking:extraPlan,toAdd};
      }),
      allocations: all.map(a => ({ id: a.id, orderLineId: a.orderLineId, kind: a.kind, sourceLineId: a.sourceLineId, qty: a.qty, fulfilledQty: a.fulfilledQty, status: a.status,
        label: (a.kind === 'purchase' ? purchases : transfers).get(a.sourceLineId)?.label ?? '', state: a.status === 'active' ? state(a) : null, releasedReason: a.releasedReason,
        createdBy: a.createdBy, createdAt: a.createdAt, canRelease: a.status === 'active' && (a.createdBy === who(c).id || who(c).role === 'manager') })),
      candidates });
  }, 'business');

  router.post('/orders/:id/sourcing/allocations', async c => {
    const m = who(c), body = await readJson(c.req, 4000);
    const order = await loadOrder(c, c.env.db, c.params.id!);
    const id = await c.env.db.transaction(tx => allocateInTx(tx, m, { orderId: order.id, orderLineId: body.orderLineId, kind: body.kind, sourceLineId: body.sourceLineId, qty: body.qty, clientKey: body.clientKey, expectedRevision: body.expectedRevision }));
    return json({ ok: true, id }, 201);
  }, 'business');

  router.post('/orders/:id/sourcing/allocations/:allocationId/release', async c => {
    const m = who(c), body = await readJson(c.req, 2000), reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
    if (reason.length < 5) throw new AppError(400, 'Ghi lý do huỷ phân bổ (ít nhất 5 ký tự).');
    const order = await loadOrder(c, c.env.db, c.params.id!);
    await c.env.db.transaction(async tx => {
      await tx.select({ id: salesOrders.id }).from(salesOrders).where(eq(salesOrders.id, order.id)).for('update');
      const [a] = await tx.select().from(orderLineSources).where(and(eq(orderLineSources.id, c.params.allocationId!), eq(orderLineSources.orderId, order.id))).for('update');
      if (!a) throw new AppError(404, 'Không tìm thấy phân bổ.');
      if (a.status !== 'active') throw new AppError(409, 'Phân bổ đã huỷ hoặc hàng đã về.');
      if (a.createdBy !== m.id && m.role !== 'manager') throw new AppError(403, 'Chỉ người phân bổ hoặc Manager được huỷ phân bổ này.');
      await tx.update(orderLineSources).set({ status: 'released', releasedAt: nowIso(), releasedBy: m.id, releasedReason: reason }).where(eq(orderLineSources.id, a.id));
      await audit(tx, m.id, 'source-release', a.id, { orderId: order.id, reason });
    });
    return json({ ok: true });
  }, 'business');
}
