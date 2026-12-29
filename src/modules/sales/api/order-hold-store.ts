import {lockSaleCatalog} from './sale-inventory.ts';
import type {LineHold} from './packing-commitments.ts';
import {lineDemand} from './line-demand.ts';
import { and, asc, eq, gt, inArray, lte, ne, sql } from 'drizzle-orm';
import { AppError } from '../../../core/errors.ts';
import { auditLogs } from '../../../core/db/schema.ts';
import { readCatalogStock } from '../../catalog/api/stock-source.ts';
import { productStock, warehouses } from '../../catalog/schema.ts';
import { orderStockHolds, salesContracts, salesOrderLines, salesOrders } from '../schema.ts';
import { crmStockFulfilment } from './crm-stock-lifecycle.ts';
import { plannedBudget, type PosDb } from './pos-store.ts';

/**
 * GIỮ HÀNG THEO ĐƠN HÀNG / HĐKT CRM (docs/SO-KHO.md › Giữ hàng theo đơn; anh chốt lại 25/12/2026: giữ tới khi giao / huỷ).
 *  - Mỗi lần giữ tối đa = CÓ THỂ BÁN tại kho bán = tồn sổ kho − hàng đang giữ cho đơn / báo giá khác (reservedBySku, như POS).
 *  - Tự động lúc duyệt (có hay không ngày giao), "Giữ hàng / Giữ thêm", hàng về theo nguồn đã phân bổ, hàng về bù phần thiếu:
 *    đều KHÔNG hết hạn (`OPEN_ENDED_HOLD`) cho tới khi xuất kho / giao xong / huỷ giữ / huỷ đơn.
 *  - Dòng giữ cũ còn hạn của đơn đã duyệt: tới hạn thì chuyển sang giữ tới khi giao (không nhả) – xem expireOrderHolds.
 *  - Chấm dứt: xuất kho (tiêu hao đúng lượng xuất), giao xong, bấm huỷ giữ, huỷ đơn.
 * Lượng giữ hiệu lực = min(tổng dòng giữ còn hạn, phần chưa giao / chưa xuất của đơn). Gọi trong giao dịch, sau khoá `stock_holds`.
 */
export const AUTO_HOLD_GRACE_DAYS = 3;
export const MANUAL_HOLD_DAYS = 5;
const DAY = 864e5;
const round = (n: number) => Math.round(n * 1000) / 1000;

/** Hết ngày (giờ Việt Nam) của ngày giao + 3 ngày. */
export function autoHoldExpiry(deliveryDate: string) {
  return new Date(Date.parse(deliveryDate + 'T23:59:59+07:00') + AUTO_HOLD_GRACE_DAYS * DAY).toISOString();
}
export const manualHoldExpiry = (now = Date.now()) => new Date(now + MANUAL_HOLD_DAYS * DAY).toISOString();
/** Giữ của đơn / HĐKT đã duyệt: không hết hạn, chấm dứt theo vòng đời đơn. */
export const OPEN_ENDED_HOLD = '9999-12-31T23:59:59.999Z';
export const isOpenEndedHold = (expiresAt: string) => expiresAt >= '9999-01-01';
const HOLDING_STATUSES = ['draft', 'confirmed', 'delivering'] as const;

export const lockHolds = (db: PosDb) => db.execute(sql`select pg_advisory_xact_lock(hashtext('stock_holds'))`);
const live = (now: string) => and(eq(orderStockHolds.status, 'active'), gt(orderStockHolds.expiresAt, now));

type Order = typeof salesOrders.$inferSelect;
export interface HoldLine { lineId: string; sku: string; name: string; remaining: number; held: number; want: number; qty: number }

/** Phần chưa giao / chưa xuất của từng dòng có mã + lượng đang giữ còn hạn. */
export async function orderHoldLines(db: PosDb, order: Pick<Order, 'id'>, now = new Date().toISOString()) {
  const [lines,demand]=await Promise.all([
    db.select().from(salesOrderLines).where(eq(salesOrderLines.orderId, order.id)).orderBy(asc(salesOrderLines.lineNo)),
    lineDemand(db,order.id,now)
  ]);
  return lines.filter(l=>(!l.inventoryPolicy||l.inventoryPolicy==="managed")&&l.sku.trim()&&l.qty>0).map(l=>{
    const {need,held,toHold}=demand.forLine(l);
    return {lineId:l.id,sku:l.sku,name:l.name,remaining:need,held:Math.min(need,held),toHold};
  });
}

/**
 * Giữ phần còn thiếu của đơn, mỗi mã tối đa có thể bán tại kho bán. Trả lượng giữ được / còn thiếu từng dòng.
 * `clientKey`: bấm lặp / mạng gửi lại cùng mã không giữ thêm (trả lại kết quả cũ).
 */
export async function holdOrderStock(db: PosDb, order: Order, actorId: string, opts: { source: 'auto' | 'manual' | 'conversion'; expiresAt: string; clientKey?: string; now?: string; limit?: Map<string, number> }) {
  const now = opts.now ?? new Date().toISOString();
  if (order.stockMode === 'untracked') throw new AppError(409, 'Đơn Sale không quản lý tồn, không giữ hàng.', 'HOLD_UNTRACKED_ORDER');
  if (order.channel !== 'crm' || order.holdMode !== 'capped') throw new AppError(409, 'Đơn này giữ hàng theo cách cũ – chờ Manager áp dụng kế hoạch chuyển đổi.', 'HOLD_LEGACY_ORDER');
  if (!['confirmed', 'delivering'].includes(order.status)) throw new AppError(409, 'Chỉ giữ hàng cho đơn đã duyệt, chưa giao xong.', 'HOLD_ORDER_STATUS');
  if (!order.warehouseId) throw new AppError(409, 'Chọn kho bán cho đơn trước khi giữ hàng.', 'HOLD_NO_WAREHOUSE');
  await lockHolds(db);
  if (opts.clientKey) {
    const prior = await db.select({ lineId: orderStockHolds.orderLineId, qty: orderStockHolds.qty }).from(orderStockHolds)
      .where(and(eq(orderStockHolds.orderId, order.id), eq(orderStockHolds.clientKey, opts.clientKey)));
    if (prior.length) return { replayed: true, lines: (await orderHoldLines(db, order, now)).map(l => ({ ...l, want: 0, qty: prior.filter(p => p.lineId === l.lineId).reduce((n, p) => n + p.qty, 0) })) };
  }
  const lines = await orderHoldLines(db, order, now);
  const skus = [...new Set(lines.map(l => l.sku))].sort();
  // Tồn kho bán theo đúng nguồn chuẩn: kho đã chốt đầu kỳ = sổ kho, chưa chốt = tồn Sapo (như POS / báo giá giữ hàng).
  const [stock, budget] = skus.length ? await Promise.all([readCatalogStock(db, skus), plannedBudget(db, skus, order.warehouseId, order.id)]) : [[], {reserved:new Map<string, number>(),plans:[]}];
  const balances = stock.filter(r => r.warehouseId === order.warehouseId).map(r => ({ sku: r.sku, qty: r.quantity }));
  // Có thể bán cho đơn này = tồn − giữ của đơn / báo giá khác − phần đơn này đang giữ (đã nằm trong tồn).
  const free = new Map(skus.map(sku => [sku, Math.max(0, (balances.find(b => b.sku === sku)?.qty ?? 0) - (budget.reserved.get(sku) ?? 0) - (budget.plans.find(p=>p.orderId===order.id && p.sku===sku && p.warehouseId===order.warehouseId)?.pickup??0)
    - lines.filter(l => l.sku === sku).reduce((n, l) => n + l.held, 0))]));
  // Fill open warehouse plans on their exact lines first, then use uncommitted stock.
  const covered=new Map<string,number>();
  for(const l of lines){
    const own=budget.plans.find(p=>p.orderId===order.id&&p.warehouseId===order.warehouseId&&p.sku===l.sku);
    const unmet=Math.max(0,(own?.regular.get(l.lineId)??0)-l.held);
    const qty=Math.min(unmet,free.get(l.sku)??0);
    covered.set(l.lineId,qty);
    free.set(l.sku,round((free.get(l.sku)??0)-qty));
  }
  const out: HoldLine[] = [], rows: (typeof orderStockHolds.$inferInsert)[] = [];
  const cap = opts.limit ? new Map(opts.limit) : null;
  for (const l of lines) {
    const want = l.toHold, qty = round(Math.min(want, (free.get(l.sku)??0)+(covered.get(l.lineId)??0), cap ? cap.get(l.sku) ?? 0 : Infinity));
    free.set(l.sku,round((free.get(l.sku)??0)-Math.max(0,qty-(covered.get(l.lineId)??0))));
    if (cap) cap.set(l.sku, (cap.get(l.sku) ?? 0) - qty);
    out.push({ ...l, want, qty });
    if (qty > 0) rows.push({ id: crypto.randomUUID(), orderId: order.id, orderLineId: l.lineId, sku: l.sku, warehouseId: order.warehouseId, qty, source: opts.source,
      status: 'active', expiresAt: opts.expiresAt, clientKey: opts.clientKey ?? null, createdBy: actorId, createdAt: now });
  }
  if (rows.length) await lockSaleCatalog(db,order);
  if (rows.length) await db.insert(orderStockHolds).values(rows);
  return { replayed: false, lines: out };
}

/**
 * HÀNG VỀ KHO BÙ PHẦN THIẾU (anh chốt 25/12/2026): hàng nhận NCC / điều chuyển về kho bán, phần chưa gắn cho dòng đơn nào,
 * tự giữ cho đơn / HĐKT đã duyệt còn thiếu hàng – đơn duyệt sớm trước. Mỗi mã tối đa lượng vừa về (không quét tồn trống có sẵn).
 * Caller đã khoá `stock_holds` trước sổ kho. Đơn đang bị thao tác khác khoá thì bỏ qua (người phụ trách bấm "Giữ thêm" sau).
 */
/** Khoá giữ bù theo chứng từ hàng về: gửi lại không giữ hai lần; huỷ phiếu nhận thì nhả đúng phần này. */
export const arrivalHoldKey = (ref: string, preferred=false) => (preferred?'arr-priority:':'arr:') + ref;
export async function topUpWaitingOrders(db: PosDb, warehouseId: string, arrived: ReadonlyMap<string, number>, by: string, ref: string, priority:{orderId:string;sku:string;qty:number;rank:number}[]=[]) {
  const left = new Map([...arrived].filter(([, q]) => q > 0.0005));
  const out: { orderId: string; orderNo: string; ownerId: string; lines: { sku: string; qty: number }[] }[] = [];
  if (!left.size) return out;
  const waiting = await db.selectDistinct({ id: salesOrders.id, approvedAt: salesOrders.approvedAt, createdAt: salesOrders.createdAt }).from(salesOrders)
    .innerJoin(salesOrderLines, eq(salesOrderLines.orderId, salesOrders.id))
    .where(and(eq(salesOrders.channel, 'crm'), eq(salesOrders.holdMode, 'capped'), ne(salesOrders.stockMode, 'untracked'), inArray(salesOrders.status, ['confirmed', 'delivering']),
      eq(salesOrders.warehouseId, warehouseId), eq(salesOrders.holdsStock, true), inArray(salesOrderLines.sku, [...left.keys()]), sql`${salesOrderLines.qty} > ${salesOrderLines.deliveredQty}`))
    .orderBy(asc(salesOrders.approvedAt), asc(salesOrders.createdAt), asc(salesOrders.id)).limit(200);
  const preferred=new Map<string,Map<string,number>>();
  for(const link of priority.sort((a,b)=>a.rank-b.rank)){
    const caps=preferred.get(link.orderId)??new Map<string,number>();
    caps.set(link.sku,round((caps.get(link.sku)??0)+link.qty));
    preferred.set(link.orderId,caps);
  }
  const passes=[...[...preferred].map(([id,caps])=>({id,caps})),...waiting.map(w=>({id:w.id,caps:null}))];
  for (const w of passes) {
    if (![...left.values()].some(q => q > 0.0005)) break;
    const [o] = await db.select().from(salesOrders).where(eq(salesOrders.id, w.id)).for('update', { skipLocked: true });
    if (!o && w.caps)throw new AppError(409,'Đơn có nguồn đang cập nhật. Tải lại rồi nhận hàng.');
    if (!o||o.warehouseId!==warehouseId||!o.holdsStock||o.holdMode!=='capped'||o.stockMode==='untracked'||!['confirmed','delivering'].includes(o.status))continue;
    const limit=w.caps?new Map([...w.caps].map(([sku,n])=>[sku,Math.min(n,left.get(sku)??0)])):left;
    let r: Awaited<ReturnType<typeof holdOrderStock>>;
    try { r = await holdOrderStock(db, o, by, { source: 'auto', expiresAt: OPEN_ENDED_HOLD, limit, clientKey: arrivalHoldKey(ref,!!w.caps) }); }
    catch (e) { if (!w.caps && e instanceof AppError) continue; throw e; }
    if (r.replayed) continue;
    const got = r.lines.filter(l => l.qty > 0.0005);
    if (!got.length) continue;
    for (const l of got) left.set(l.sku, round((left.get(l.sku) ?? 0) - l.qty));
    const lines = [...got.reduce((m, l) => m.set(l.sku, round((m.get(l.sku) ?? 0) + l.qty)), new Map<string, number>())].map(([sku, qty]) => ({ sku, qty }));
    await db.insert(auditLogs).values({ id: crypto.randomUUID(), actorId: by, module: 'sales', action: 'order-hold-arrival', entityType: 'sales_orders', entityId: o.id,
      data: JSON.stringify({ ref, warehouseId, lines }), createdAt: new Date().toISOString() });
    out.push({ orderId: o.id, orderNo: o.orderNo, ownerId: o.ownerId, lines });
  }
  return out;
}

/** Xuất kho theo phiếu: tiêu hao phần giữ đúng dòng đơn của phiếu, đúng lượng đã xuất (dòng giữ cũ trước). */
export async function consumeOrderHolds(db: PosDb, orderId: string, issued: readonly { orderLineId: string | null; qty: number }[], now:string,warehouseId:string) {
  for (const { orderLineId, qty } of issued) {
    let left = qty;
    if (!orderLineId || !(left > 0)) continue;
    const rows = await db.select().from(orderStockHolds).where(and(eq(orderStockHolds.orderId, orderId), eq(orderStockHolds.orderLineId, orderLineId),eq(orderStockHolds.warehouseId,warehouseId),live(now)))
      .orderBy(asc(orderStockHolds.createdAt), asc(orderStockHolds.id)).for('update');
    for (const r of rows) {
      if (left <= 0.0005) break;
      const take = Math.min(left, r.qty), rest = round(r.qty - take);
      left = round(left - take);
      await db.update(orderStockHolds).set(rest > 0.0005 ? { qty: rest } : { qty: 0, status: 'consumed', closedAt: now }).where(eq(orderStockHolds.id, r.id));
    }
  }
}

/** Huỷ giữ thủ công / huỷ đơn: đóng mọi dòng giữ còn hiệu lực của đơn. */
export async function releaseOrderHolds(db: PosDb, orderId: string, by: string | null, now = new Date().toISOString()) {
  return (await db.update(orderStockHolds).set({ status: 'released', closedAt: now, closedBy: by })
    .where(and(eq(orderStockHolds.orderId, orderId), eq(orderStockHolds.status, 'active'))).returning({ id: orderStockHolds.id })).length;
}

/** Đơn đã duyệt: mọi dòng giữ còn hiệu lực chuyển sang giữ tới khi giao / huỷ (dòng cũ có hạn theo ngày giao / 5 ngày). */
export async function openEndOrderHolds(db: PosDb, orderId: string) {
  await db.update(orderStockHolds).set({ expiresAt: OPEN_ENDED_HOLD })
    .where(and(eq(orderStockHolds.orderId, orderId), live(new Date().toISOString())));
}

/** Đánh dấu hết hạn (lượng hiệu lực đã tự loại theo hạn); trả các đơn vừa hết hạn để báo người phụ trách một lần. */
export async function expireOrderHolds(db: PosDb, now = new Date().toISOString()) {
  // Đơn / HĐKT còn hiệu lực: dòng giữ cũ tới hạn thì giữ tiếp tới khi giao / huỷ, không nhả cho đơn khác.
  await db.update(orderStockHolds).set({ expiresAt: OPEN_ENDED_HOLD })
    .where(and(eq(orderStockHolds.status, 'active'), lte(orderStockHolds.expiresAt, now), sql`exists (select 1 from ${salesOrders} o where o.id = ${orderStockHolds.orderId}
      and o.status in ('draft','confirmed','delivering') and o.channel = 'crm' and o.hold_mode = 'capped' and o.stock_mode <> 'untracked')`));
  const done = await db.update(orderStockHolds).set({ status: 'expired', closedAt: now, notifiedAt: now })
    .where(and(eq(orderStockHolds.status, 'active'), lte(orderStockHolds.expiresAt, now))).returning({ orderId: orderStockHolds.orderId, sku: orderStockHolds.sku });
  return [...new Set(done.map(d => d.orderId))];
}

/** Lượng giữ hiệu lực của các đơn CRM giữ theo bảng (dùng trong orderHolds). */
export async function cappedOrderHolds(db: PosDb, skus: readonly string[] | undefined, warehouseId: string | undefined, now = new Date().toISOString(), complete = false, details?:LineHold[]) {
  if (skus && !skus.length) return [];
  const rows = await db.select({ orderId: orderStockHolds.orderId, lineId: orderStockHolds.orderLineId, sku: orderStockHolds.sku, warehouseId: orderStockHolds.warehouseId,
    qty: sql<number>`sum(${orderStockHolds.qty})`.mapWith(Number) }).from(orderStockHolds)
    .innerJoin(salesOrders, eq(salesOrders.id, orderStockHolds.orderId))
    .where(and(live(now), eq(salesOrders.channel, 'crm'), eq(salesOrders.holdMode, 'capped'), inArray(salesOrders.status, [...HOLDING_STATUSES]), eq(salesOrders.holdsStock, true),
      // Đã đẩy Sapo và tồn Sapo của mã cập nhật sau lúc đẩy: tồn nguồn đã trừ đơn – thôi giữ (như đơn kiểu cũ, hold-routes.ts › orderHolds).
      sql`NOT (${salesOrders.sapoOrderId} IS NOT NULL AND (${salesOrders.sapoPushedAt} IS NULL OR EXISTS (SELECT 1 FROM ${productStock} ps JOIN ${warehouses} w ON w.id = ps.warehouse_id
        WHERE ps.sku = ${orderStockHolds.sku} AND w.kind = 'stock' AND ps.updated_at > ${salesOrders.sapoPushedAt})))`,
      skus ? inArray(orderStockHolds.sku, [...skus]) : undefined, warehouseId ? eq(orderStockHolds.warehouseId, warehouseId) : undefined))
    .groupBy(orderStockHolds.orderId, orderStockHolds.orderLineId, orderStockHolds.sku, orderStockHolds.warehouseId).limit(complete ? 2147483647 : 20000);
  if (!rows.length) return [];
  const ids = [...new Set(rows.map(r => r.orderId))];
  const [orders, lines, state] = await Promise.all([
    db.select({ id: salesOrders.id, orderNo: salesOrders.orderNo, quoteId: salesOrders.quoteId, customer: salesOrders.customerName, contractNo: salesContracts.contractNo }).from(salesOrders)
      .leftJoin(salesContracts, and(eq(salesContracts.orderId, salesOrders.id), ne(salesContracts.status, 'cancelled'))).where(inArray(salesOrders.id, ids)),
    db.select({ id: salesOrderLines.id, qty: salesOrderLines.qty, delivered: salesOrderLines.deliveredQty }).from(salesOrderLines).where(inArray(salesOrderLines.orderId, ids)),
    crmStockFulfilment(db, ids),
  ]);
  const bySku = new Map<string, { sku: string; orderId: string; warehouseId: string; qty: number }>();
  for (const r of rows) {
    const line = lines.find(l => l.id === r.lineId), issued = state.get(r.orderId)?.lines.find(l => l.lineId === r.lineId)?.issued ?? 0;
    const remaining = line ? Math.max(0, line.qty - Math.max(line.delivered, issued)) : 0, qty = Math.min(r.qty, remaining);
    if (qty <= 0.0005) continue;
    if(r.lineId)details?.push({orderId:r.orderId,warehouseId:r.warehouseId,sku:r.sku,lineId:r.lineId,qty});
    const k = r.orderId + '\u0000' + r.sku + '\u0000' + r.warehouseId, cur = bySku.get(k);
    bySku.set(k, { sku: r.sku, orderId: r.orderId, warehouseId: r.warehouseId, qty: round((cur?.qty ?? 0) + qty) });
  }
  return [...bySku.values()].map(v => { const o = orders.find(x => x.id === v.orderId)!;
    return { sku: v.sku, qty: v.qty, warehouseId: v.warehouseId, orderId: v.orderId, orderNo: o.orderNo, quoteId: o.quoteId, customer: o.customer, contractNo: o.contractNo ?? null, unassigned: false }; });
}

// Snapshot before marking a slip packed. A warehouse issue consumes only its own
// live line holds. An early pickup uses its linked receipt, never a regular hold.
export async function protectedLineHolds(db:PosDb,orderId:string,warehouseId:string,
    lines:readonly {orderLineId:string|null;sku:string;qty:number}[],pickup=false){
  const held:LineHold[]=[];
  await cappedOrderHolds(db,[...new Set(lines.map(l=>l.sku))],warehouseId,new Date().toISOString(),true,held);
  const protectedQty=new Map<string,number>();
  for(const h of held)if(h.orderId===orderId){
    const used=pickup?0:lines.filter(l=>l.orderLineId===h.lineId&&l.sku===h.sku).reduce((sum,l)=>sum+l.qty,0);
    protectedQty.set(h.sku,round((protectedQty.get(h.sku)??0)+Math.max(0,h.qty-Math.max(0,used))));
  }
  return protectedQty;
}
