import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { AppError } from '../../../core/errors.ts';
import { purchaseEarlyRequests as requests, purchaseEarlyRequestLines as lines, purchaseEarlyRequestAllocations as allocations } from '../early-request-schema.ts';
import { orderLineSources } from '../source-allocation-schema.ts';
import { incomingShipmentLines, supplierReceipts, supplierReceiptLines, supplierOrderEvents } from '../schema.ts';
import type { Db } from './purchase-store.ts';
type ReadDb = Db | Parameters<Parameters<Db['transaction']>[0]>[0];
const round = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Một dòng đơn mua chỉ có một lượng "còn về". Phiếu xin giao trước (PXH) khác và nguồn theo dòng đơn bán
 * (`order_line_sources` purchase) đã chiếm phần nào thì phần đó không còn cho phiếu mới.
 * Phần một PXH đã nhận bằng phiếu nhập của chính nó đã nằm trong "đã nhận" của dòng PO nên chỉ trừ phần CHƯA nhận.
 */
export type EarlyClaim = { requestId: string; ticketNumber: string; status: string; allocationStatus: string; open: number };
export async function openEarlyClaims(db: ReadDb, purchaseLineIds: readonly string[], options: { excludeRequestId?: string; submittedOnly?: boolean; acceptedOnly?: boolean } = {}) {
  const claims = new Map<string, EarlyClaim[]>(), sources = new Map<string, number>();
  const ids = [...new Set(purchaseLineIds)];
  if (!ids.length) return { claims, sources, total: (_: string) => 0 };
  const rows = await db.select({ requestId: requests.id, ticketNumber: requests.ticketNumber, status: requests.status, allocationStatus: allocations.status,
    quantity: allocations.quantity, lineId: allocations.purchaseLineId, shipmentId: incomingShipmentLines.shipmentId })
    .from(allocations).innerJoin(lines, eq(lines.id, allocations.requestLineId)).innerJoin(requests, eq(requests.id, lines.requestId))
    .innerJoin(incomingShipmentLines, eq(incomingShipmentLines.id, allocations.purchaseLineId))
    .where(and(inArray(allocations.purchaseLineId, ids), isNull(requests.deletedAt), ne(allocations.status, 'rejected'),
      options.excludeRequestId ? ne(requests.id, options.excludeRequestId) : undefined,
      options.submittedOnly || options.acceptedOnly ? eq(requests.status, 'submitted') : undefined,
      options.acceptedOnly ? eq(allocations.status, 'accepted') : undefined));
  // Phần mỗi PXH đã tự nhận (phiếu nhập ghi earlyRequestId của chính phiếu đó).
  const own = new Map<string, number>();
  const shipments = [...new Set(rows.map(r => r.shipmentId))];
  if (shipments.length) {
    const [events, received] = await Promise.all([
      db.select({ data: supplierOrderEvents.data }).from(supplierOrderEvents).where(and(inArray(supplierOrderEvents.shipmentId, shipments), eq(supplierOrderEvents.action, 'receive'))),
      db.select({ receiptId: supplierReceiptLines.receiptId, lineId: supplierReceiptLines.lineId, qty: sql<number>`${supplierReceiptLines.goodQty}-${supplierReceiptLines.returnedGoodQty}`.mapWith(Number) })
        .from(supplierReceiptLines).innerJoin(supplierReceipts, eq(supplierReceipts.id, supplierReceiptLines.receiptId))
        .where(and(inArray(supplierReceiptLines.lineId, ids), isNull(supplierReceipts.cancelledAt))),
    ]);
    const provenance = new Map<string, string>();
    for (const e of events) { try { const d = JSON.parse(e.data); if (typeof d.receiptId === 'string' && typeof d.earlyRequestId === 'string') provenance.set(d.receiptId, d.earlyRequestId); } catch { /* sự kiện cũ */ } }
    for (const r of received) { const req = provenance.get(r.receiptId); if (req) own.set(req + ':' + r.lineId, (own.get(req + ':' + r.lineId) ?? 0) + r.qty); }
  }
  for (const r of rows) {
    const open = round(Math.max(0, r.quantity - (own.get(r.requestId + ':' + r.lineId) ?? 0)));
    if (open <= 0.0005) continue;
    claims.set(r.lineId, [...(claims.get(r.lineId) ?? []), { requestId: r.requestId, ticketNumber: r.ticketNumber, status: r.status, allocationStatus: r.allocationStatus, open }]);
  }
  const ols = await db.select({ lineId: orderLineSources.sourceLineId, open: sql<number>`sum(${orderLineSources.qty}-${orderLineSources.fulfilledQty})`.mapWith(Number) })
    .from(orderLineSources).where(and(eq(orderLineSources.kind, 'purchase'), eq(orderLineSources.status, 'active'), inArray(orderLineSources.sourceLineId, ids)))
    .groupBy(orderLineSources.sourceLineId);
  for (const s of ols) if (s.open > 0.0005) sources.set(s.lineId, round(s.open));
  const total = (lineId: string) => round((claims.get(lineId) ?? []).reduce((n, c) => n + c.open, 0) + (sources.get(lineId) ?? 0));
  return { claims, sources, total };
}

/** Mô tả ngắn các phiếu đang chiếm một dòng PO để người dùng biết cần xoá / sửa phiếu nào. */
export function describeClaims(claimed: Awaited<ReturnType<typeof openEarlyClaims>>, lineId: string) {
  const parts = (claimed.claims.get(lineId) ?? []).map(c => `${c.ticketNumber || 'PXH chưa số'} ${c.status === 'draft' ? 'nháp' : c.allocationStatus === 'accepted' ? 'đã chấp nhận' : 'chờ NCC'} ${c.open}`);
  const s = claimed.sources.get(lineId);
  if (s) parts.push(`đơn bán đã gắn nguồn ${s}`);
  return parts.join(', ');
}

/** Khoá cùng thứ tự với phân bổ nguồn / đóng gói giao trước trước khi đọc lượng còn. */
export async function lockPurchaseLines(tx: Parameters<Parameters<Db['transaction']>[0]>[0], ids: readonly string[]) {
  for (const id of [...new Set(ids)].sort()) await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'source-line:purchase:' + id}))`);
}

/**
 * Chấp nhận (NCC hoặc Manager thay) chỉ khi tổng phần ĐÃ CHẤP NHẬN còn mở + nguồn đơn bán + phần sắp chấp nhận
 * không vượt "SL đặt − đã nhận" của dòng PO. Phiếu cũ đã xin vượt bị chặn tại đây, không tự sửa dữ liệu.
 */
export async function assertAcceptCapacity(tx: Parameters<Parameters<Db['transaction']>[0]>[0], accepting: readonly { id: string; purchaseLineId: string; quantity: number; requestId: string }[]) {
  if (!accepting.length) return;
  const ids = [...new Set(accepting.map(a => a.purchaseLineId))];
  await lockPurchaseLines(tx, ids);
  const po = await tx.select({ id: incomingShipmentLines.id, sku: incomingShipmentLines.sku, ordered: sql<number>`${incomingShipmentLines.quantity}-${incomingShipmentLines.creditedQty}`.mapWith(Number) })
    .from(incomingShipmentLines).where(inArray(incomingShipmentLines.id, ids));
  const received = await tx.select({ lineId: supplierReceiptLines.lineId, qty: sql<number>`sum(${supplierReceiptLines.goodQty}-${supplierReceiptLines.returnedGoodQty})`.mapWith(Number) })
    .from(supplierReceiptLines).innerJoin(supplierReceipts, eq(supplierReceipts.id, supplierReceiptLines.receiptId))
    .where(and(inArray(supplierReceiptLines.lineId, ids), isNull(supplierReceipts.cancelledAt))).groupBy(supplierReceiptLines.lineId);
  const accepted = await openEarlyClaims(tx, ids, { acceptedOnly: true });
  for (const line of po) {
    const left = round(line.ordered - (received.find(r => r.lineId === line.id)?.qty ?? 0));
    const mine = accepting.filter(a => a.purchaseLineId === line.id);
    // Phần sắp chấp nhận của chính các phiếu này: trừ phần chúng đã tự nhận (nếu có) bằng cách đọc như một claim.
    const own = await openEarlyClaims(tx, [line.id], {});
    const want = round(mine.reduce((n, a) => n + ((own.claims.get(line.id) ?? []).find(c => c.requestId === a.requestId)?.open ?? 0), 0));
    const busy = accepted.total(line.id);
    if (busy + want > left + 0.0005)
      throw new AppError(409, `${line.sku}: đơn mua chỉ còn ${Math.max(0, round(left - busy))} chưa được giữ cho phiếu khác, phiếu này cần ${want}. Đang giữ: ${describeClaims(accepted, line.id) || 'không'}. Kiểm tra và huỷ / sửa phiếu xin trùng trước khi chấp nhận.`, 'EARLY_CAPACITY_EXCEEDED');
  }
}
