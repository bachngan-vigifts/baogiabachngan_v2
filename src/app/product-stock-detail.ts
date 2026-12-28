import { and, asc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import type { AnyDb } from '../core/db/client.ts';
import type { Router } from '../core/http/router.ts';
import { json } from '../core/http/router.ts';
import { AppError } from '../core/errors.ts';
import type { SessionState, StaffEnv } from '../modules/staff/api/auth-routes.ts';
import { products, warehouses } from '../modules/catalog/schema.ts';
import { hiddenStockWarehouses, readCatalogStock } from '../modules/catalog/api/stock-source.ts';
import { quotations } from '../modules/quotes/schema.ts';
import { salesOrders, stockHolds } from '../modules/sales/schema.ts';
import { orderHolds } from '../modules/sales/api/hold-routes.ts';
import { reservedBySku } from '../modules/sales/api/pos-store.ts';
import { packingCommitments, type LineHold } from '../modules/sales/api/packing-commitments.ts';
import { outstandingLines } from '../modules/suppliers/api/incoming-stock.ts';
import { canUsePurchasing } from '../modules/suppliers/domain/purchasing.ts';
import { stockTransferLines, stockTransfers } from '../modules/inventory/schema.ts';

/**
 * TỒN CHI TIẾT THEO KHO trên trang Sản phẩm (chỉ đọc):
 *  - Tồn kho: theo nguồn tồn chuẩn (readCatalogStock), chỉ kho thật được phép xem.
 *  - Hàng đang giao dịch: đúng lượng mọi chỗ bán đang trừ (reservedBySku – đơn / HĐKT giữ, POS, phần báo giá giữ chưa gắn kho dồn về kho này).
 *  - Hàng đang về: đơn mua NCC đã duyệt còn thiếu (kho nhận của đơn) + điều chuyển đang tới kho này.
 *  - Có thể bán = tồn − đang giao dịch (không âm). Hàng đang về không cộng vào có thể bán.
 * Bấm từng ô xem chứng từ liên quan. Chi tiết đơn mua / điều chuyển chỉ cho người dùng mua hàng; người khác thấy số lượng.
 */
type Member = SessionState['member'];
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export async function productStockDetail(db: AnyDb, sku: string, m: Member) {
  const [product] = await db.select({ sku: products.sku, unit: products.unit }).from(products).where(eq(products.sku, sku));
  if (!product) throw new AppError(404, 'Không tìm thấy sản phẩm.');
  const hidden = await hiddenStockWarehouses(db as never, m);
  const allWhs = await db.select({ id: warehouses.id, name: warehouses.name }).from(warehouses)
    .where(and(eq(warehouses.kind, 'stock'), eq(warehouses.active, true))).orderBy(asc(warehouses.sortOrder), asc(warehouses.name));
  const whs = allWhs.filter(w => !hidden.has(w.id)), visible = new Set(whs.map(w => w.id));
  const lineHolds: LineHold[] = [];
  const buyer = canUsePurchasing(m), now = new Date().toISOString();
  const [stock, holders, quoteHolds, purchases, transfers] = await Promise.all([
    readCatalogStock(db as never, [sku], m as never),
    orderHolds(db as never, [sku], undefined, undefined, true, lineHolds),
    db.select({ quoteId: stockHolds.quoteId, qty: sql<number>`sum(${stockHolds.qty})`.mapWith(Number), expiresAt: sql<string>`max(${stockHolds.expiresAt})`,
      quoteNo: quotations.quoteNo, customer: quotations.customer }).from(stockHolds).innerJoin(quotations, eq(quotations.id, stockHolds.quoteId))
      .where(and(eq(stockHolds.sku, sku), eq(stockHolds.status, 'active'), gt(stockHolds.expiresAt, now))).groupBy(stockHolds.quoteId, quotations.quoteNo, quotations.customer),
    outstandingLines(db as never, [sku]),
    db.select({ id: stockTransfers.id, no: stockTransfers.transferNo, status: stockTransfers.status, from: stockTransfers.fromWarehouseId, to: stockTransfers.toWarehouseId,
      qty: sql<number>`sum(coalesce(${stockTransferLines.shippedQty}, ${stockTransferLines.qty}))`.mapWith(Number) }).from(stockTransferLines)
      .innerJoin(stockTransfers, eq(stockTransfers.id, stockTransferLines.transferId))
      .where(and(eq(stockTransferLines.sku, sku), inArray(stockTransfers.status, ['approved', 'shipped']), isNull(stockTransferLines.receivedQty)))
      .groupBy(stockTransfers.id, stockTransfers.transferNo, stockTransfers.status, stockTransfers.fromWarehouseId, stockTransfers.toWarehouseId),
  ]);
  // Same uncovered packing commitments as the quote/order hold budget. Received early-pickup
  // stock is reserved for its original plan; incoming quantities are not available yet.
  const plans = await packingCommitments(db as never, [sku], holders, lineHolds);
  const reserved = new Map(await Promise.all(whs.map(async w => [w.id, (await reservedBySku(db as never, [sku], w.id, undefined, plans)).get(sku) ?? 0] as const)));
  const planOrderIds = [...new Set(plans.filter(p => p.extra > 0 && visible.has(p.warehouseId)).map(p => p.orderId))];
  const planOrders = new Map((planOrderIds.length ? await db.select({ id: salesOrders.id, no: salesOrders.orderNo, customer: salesOrders.customerName }).from(salesOrders).where(inArray(salesOrders.id, planOrderIds)) : []).map(o => [o.id, o]));
  const nameOf = new Map(whs.map(w => [w.id, w.name]));
  const docHref = (h: { orderId: string; contractNo: string | null }) => `#/${h.contractNo ? 'contracts' : 'orders'}/${encodeURIComponent(h.orderId)}`;
  const rows = whs.map(w => {
    const onHand = r3(stock.find(s => s.warehouseId === w.id)?.quantity ?? 0), held = r3(reserved.get(w.id) ?? 0);
    const heldDocs = holders.filter(h => h.warehouseId === w.id && h.qty > 0).map(h => ({ kind: h.contractNo ? 'contract' : 'order', no: h.contractNo || h.orderNo, customer: h.customer, qty: r3(h.qty), href: docHref(h) }));
    for (const p of plans.filter(p => p.warehouseId === w.id && p.extra > 0)) {
      const order = planOrders.get(p.orderId);
      if (order) heldDocs.push({ kind: 'packing', no: order.no, customer: order.customer, qty: r3(p.extra), href: `#/orders/${encodeURIComponent(p.orderId)}` });
    }
    const incomingDocs = [
      ...purchases.filter(p => p.receivingWarehouseId === w.id).map(p => ({ kind: 'purchase', no: p.ticketNumber, party: p.supplierName, qty: r3(p.left), date: p.promisedDate || p.arrivalDate || null, href: `#/purchases/${encodeURIComponent(p.orderId)}` })),
      ...transfers.filter(t => t.to === w.id).map(t => ({ kind: 'transfer', no: t.no, party: nameOf.get(t.from) ?? 'Kho khác', qty: r3(t.qty), date: null, status: t.status, href: `#/transfers/${encodeURIComponent(t.id)}` })),
    ];
    const incoming = r3(incomingDocs.reduce((n, d) => n + d.qty, 0));
    return { id: w.id, name: w.name, onHand, held, incoming, sellable: r3(Math.max(0, onHand - held)),
      heldDocs, incomingDocs: buyer ? incomingDocs : [] };
  });
  // Giữ / hàng về chưa gắn kho cụ thể: báo giá giữ (tính trên tổng tồn), đơn mua chưa chọn kho nhận.
  const unassigned = {
    heldDocs: [
      ...quoteHolds.map(q => ({ kind: 'quote', no: q.quoteNo, customer: q.customer, qty: r3(q.qty), expiresAt: q.expiresAt, href: `#/quotes/${encodeURIComponent(q.quoteId)}` })),
      ...holders.filter(h => h.unassigned && h.qty > 0).map(h => ({ kind: h.contractNo ? 'contract' : 'order', no: h.contractNo || h.orderNo, customer: h.customer, qty: r3(h.qty), href: docHref(h) })),
    ],
    incoming: r3(purchases.filter(p => !p.receivingWarehouseId).reduce((n, p) => n + p.left, 0)),
    incomingDocs: buyer ? purchases.filter(p => !p.receivingWarehouseId).map(p => ({ kind: 'purchase', no: p.ticketNumber, party: p.supplierName, qty: r3(p.left), date: p.promisedDate || p.arrivalDate || null, href: `#/purchases/${encodeURIComponent(p.orderId)}` })) : [],
  };
  // Local sellable answers 'if selling from this warehouse alone' and may share the same
  // coverage from other warehouses. It must never be summed to make a simultaneous promise.
  // Full scope matches the global quote hold budget: on-hand minus all active holds and
  // uncovered packing commitments, including holds with no warehouse.
  const sum = <T>(items: T[], amount: (item: T) => number) => items.reduce((n, item) => n + amount(item), 0);
  const onHand = sum(stock.filter(s => visible.has(s.warehouseId)), s => s.quantity);
  const held = visibleHeld(allWhs, visible, stock, quoteHolds, holders, plans);
  return { sku, unit: product.unit, canSeeIncomingDocs: buyer, warehouses: rows, unassigned,
    totals: { onHand: r3(onHand), held: r3(held), incoming: r3(sum(rows, w => w.incoming) + unassigned.incoming), sellable: r3(Math.max(0, onHand - held)) } };
}

export function registerProductStockDetail(router: Router<StaffEnv>) {
  router.get('/products/:sku/stock-detail', async c => json(await productStockDetail(c.env.db as AnyDb, c.params.sku!, (c.state.session as SessionState).member)), 'business');
}

/** Shared holds count once, including when several warehouses can cover them. */
export function visibleHeld(
  allWhs: {id:string}[], visible: Set<string>, stock: {warehouseId:string;quantity:number}[],
  quoteHolds: {qty:number}[], holders: {qty:number;warehouseId:string|null;unassigned:boolean}[],
  plans: {warehouseId:string;extra:number}[],
) {
  const sum = <T>(items: T[], amount: (item: T) => number) => items.reduce((n, item) => n + amount(item), 0);
  const shared = sum(quoteHolds, q => q.qty) + sum(holders.filter(h => h.unassigned), h => h.qty);
  const assigned = holders.filter(h => !h.unassigned);
  const committed = plans.filter(p => p.extra > 0);
  let held = shared + sum(assigned, h => h.qty) + sum(committed, p => p.extra);
  if (visible.size !== allWhs.length) {
    // For a restricted viewer, compute the capacity of the visible group, not company-wide totals.
    // The same rule as quoteHoldShare: other real warehouses can cover the shared commitment
    // only out of their positive stock after their own assigned holds/plans. No hidden row is returned.
    const outside = new Set(allWhs.filter(w => !visible.has(w.id)).map(w => w.id));
    const outsideFree = sum(stock.filter(s => outside.has(s.warehouseId)), s => Math.max(0, s.quantity))
      - sum(assigned.filter(h => !h.warehouseId || !visible.has(h.warehouseId)), h => h.qty)
      - sum(committed.filter(p => !visible.has(p.warehouseId)), p => p.extra);
    held = visible.size ? Math.max(0, shared - Math.max(0, outsideFree))
      + sum(assigned.filter(h => h.warehouseId && visible.has(h.warehouseId)), h => h.qty)
      + sum(committed.filter(p => visible.has(p.warehouseId)), p => p.extra) : 0;
  }
  return held;
}
