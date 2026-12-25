import { and, asc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import type { AnyDb } from '../core/db/client.ts';
import type { Router } from '../core/http/router.ts';
import { json } from '../core/http/router.ts';
import { AppError } from '../core/errors.ts';
import type { SessionState, StaffEnv } from '../modules/staff/api/auth-routes.ts';
import { products, warehouses } from '../modules/catalog/schema.ts';
import { hiddenStockWarehouses, readCatalogStock } from '../modules/catalog/api/stock-source.ts';
import { quotations } from '../modules/quotes/schema.ts';
import { stockHolds } from '../modules/sales/schema.ts';
import { orderHolds } from '../modules/sales/api/hold-routes.ts';
import { reservedBySku } from '../modules/sales/api/pos-store.ts';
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
  const whs = (await db.select({ id: warehouses.id, name: warehouses.name }).from(warehouses)
    .where(and(eq(warehouses.kind, 'stock'), eq(warehouses.active, true))).orderBy(asc(warehouses.sortOrder), asc(warehouses.name))).filter(w => !hidden.has(w.id));
  const buyer = canUsePurchasing(m), now = new Date().toISOString();
  const [stock, holders, quoteHolds, purchases, transfers] = await Promise.all([
    readCatalogStock(db as never, [sku], m as never),
    orderHolds(db as never, [sku], undefined, undefined, true),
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
  const reserved = new Map(await Promise.all(whs.map(async w => [w.id, (await reservedBySku(db as never, [sku], w.id)).get(sku) ?? 0] as const)));
  const nameOf = new Map(whs.map(w => [w.id, w.name]));
  const docHref = (h: { orderId: string; contractNo: string | null }) => `#/${h.contractNo ? 'contracts' : 'orders'}/${encodeURIComponent(h.orderId)}`;
  const rows = whs.map(w => {
    const onHand = r3(stock.find(s => s.warehouseId === w.id)?.quantity ?? 0), held = r3(reserved.get(w.id) ?? 0);
    const heldDocs = holders.filter(h => h.warehouseId === w.id && h.qty > 0).map(h => ({ kind: h.contractNo ? 'contract' : 'order', no: h.contractNo || h.orderNo, customer: h.customer, qty: r3(h.qty), href: docHref(h) }));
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
  const total = (k: 'onHand' | 'held' | 'incoming' | 'sellable') => r3(rows.reduce((n, w) => n + w[k], 0));
  return { sku, unit: product.unit, canSeeIncomingDocs: buyer, warehouses: rows, unassigned,
    totals: { onHand: total('onHand'), held: total('held'), incoming: r3(total('incoming') + unassigned.incoming), sellable: total('sellable') } };
}

export function registerProductStockDetail(router: Router<StaffEnv>) {
  router.get('/products/:sku/stock-detail', async c => json(await productStockDetail(c.env.db as AnyDb, c.params.sku!, (c.state.session as SessionState).member)), 'business');
}
