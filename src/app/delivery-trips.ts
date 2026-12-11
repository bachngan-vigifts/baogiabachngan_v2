import { and, asc, between, eq, inArray, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import type { AnyDb } from '../core/db/client.ts';
import { fold } from '../core/text/fold.ts';
import { resolveAreas } from '../modules/customers/api/address-areas.ts';
import { deliveries, packingSlips, salesOrders } from '../modules/sales/schema.ts';
import { deliveryTrips, deliveryTripStops } from '../modules/sales/trip-schema.ts';
import { isGhnTracked } from '../modules/sales/domain/ghn-status.ts';
import { addDays, splitTripCost, stopWindow, suggestTrips, type StopKind, type TripSuggestion } from '../modules/sales/domain/delivery-trips.ts';
import { latestBookings } from './delivery-trip-booking.ts';
import { incomingShipmentLines, incomingShipments, suppliers } from '../modules/suppliers/schema.ts';
import { warehouses } from '../modules/catalog/schema.ts';
import { purchaseEarlyRequestAllocations, purchaseEarlyRequestLines, purchaseEarlyRequests } from '../modules/suppliers/early-request-schema.ts';

/** Điểm dừng đọc từ chứng từ gốc. `date` = ngày hẹn gốc (với chuyến giao đã xếp: ngày hẹn trước khi xếp). */
export interface TripStop {
  kind: StopKind; refId: string; date: string; window: { from: string; to: string };
  docNo: string; title: string; address: string; phone: string; weight: number | null;
  orderId: string | null; orderNo: string; ownerId: string | null;
  /** Còn được xếp / sửa không (chuyến giao đã giao, đơn NCC đã nhận… → false). */
  open: boolean; currentDate: string; carrier: string; shippingFee: number;
  /** Lấy hàng NCC: hàng chở về đâu (kho nhận của đơn mua). Gửi xưởng in: lấy hàng ở đâu (kho / NCC / cửa hàng nguồn). Giao khách: rỗng. */
  route: string;
  area: { status: string; provinceName: string | null; wardName: string | null; area: string | null; key: string; label: string };
}
type Refs = Partial<Record<StopKind, string[]>>;
type Range = { from: string; to: string };

/** Minh Long: NCC gắn nhãn Sale Admin "minhlong" hoặc tên có "minh long". */
const isMinhLong = (s: { name: string; saleAdminBrand: string | null }) => s.saleAdminBrand === 'minhlong' || /\bminh\s*long\b/.test(fold(s.name));
/** Tên kho kèm địa chỉ (nếu đã nhập) – để tài xế biết chở về / lấy ở đâu. Kho không tồn tại → null. */
const whLabel = sql<string | null>`${warehouses.name} || case when ${warehouses.address} <> '' then ' – ' || ${warehouses.address} else '' end`;
const chunks = <T>(a: readonly T[], n = 500) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/**
 * Đọc điểm dừng. Có `range`: ứng viên còn mở có cửa sổ ngày chạm khoảng [from, to].
 * Có `refs`: đúng các chứng từ đó, kể cả đã đóng (để hiện trong chuyến cũ).
 */
export async function loadStops(db: AnyDb, q: { range?: Range; refs?: Refs }): Promise<TripStop[]> {
  const out: Omit<TripStop, 'area' | 'window'>[] = [];
  const want = (k: StopKind) => !q.refs || (q.refs[k]?.length ?? 0) > 0;
  const ids = (k: StopKind) => q.refs?.[k] ?? [];

  if (want('delivery')) {
    const cond = q.refs ? [inArray(deliveries.id, ids('delivery'))]
      : [eq(deliveries.status, 'planned'), between(deliveries.plannedDate, q.range!.from, addDays(q.range!.to, 2)), notInArray(salesOrders.status, ['cancelled', 'draft'])];
    const rows = await db.select({ d: deliveries, orderNo: salesOrders.orderNo, customer: salesOrders.customerName, ownerId: salesOrders.ownerId })
      .from(deliveries).innerJoin(salesOrders, eq(salesOrders.id, deliveries.orderId)).where(and(...cond)).orderBy(asc(deliveries.plannedDate));
    const orderIds = [...new Set(rows.map(r => r.d.orderId))], weight = new Map<string, number | null>();
    for (const part of chunks(orderIds)) for (const s of await db.select({ orderId: packingSlips.orderId, w: packingSlips.totalWeight }).from(packingSlips)
      .where(and(inArray(packingSlips.orderId, part), eq(packingSlips.shipTo, 'customer'), ne(packingSlips.status, 'cancelled')))) {
      const prev = weight.has(s.orderId) ? weight.get(s.orderId)! : 0;
      weight.set(s.orderId, prev === null || s.w === null ? null : prev + s.w);
    }
    for (const { d, orderNo, customer, ownerId } of rows) {
      if (!q.refs && isGhnTracked(d)) continue;
      out.push({ kind: 'delivery', refId: d.id, date: d.plannedDate, docNo: d.deliveryNo, title: d.receiverName || customer, address: d.address, phone: d.receiverPhone,
        weight: weight.get(d.orderId) ?? null, orderId: d.orderId, orderNo, ownerId, open: d.status === 'planned' && !isGhnTracked(d), currentDate: d.plannedDate, carrier: d.carrier, shippingFee: d.shippingFee, route: '' });
    }
  }
  if (want('workshop_slip')) {
    const date = sql<string>`coalesce(${salesOrders.expectedDeliveryDate}, ${packingSlips.plannedDeliveryDate}, '')`;
    const cond = q.refs ? [inArray(packingSlips.id, ids('workshop_slip'))]
      : [eq(packingSlips.shipTo, 'workshop'), ne(packingSlips.status, 'cancelled'), notInArray(salesOrders.status, ['cancelled', 'delivered', 'draft']), between(date, q.range!.from, addDays(q.range!.to, 2))];
    const SOURCE: Record<string, string> = { warehouse: 'Kho', store: 'Cửa hàng', supplier: 'NCC', agent: 'Đại lý', other: 'Nơi khác' };
    for (const r of await db.select({ s: packingSlips, orderNo: salesOrders.orderNo, ownerId: salesOrders.ownerId, orderStatus: salesOrders.status, date, wh: whLabel })
      .from(packingSlips).innerJoin(salesOrders, eq(salesOrders.id, packingSlips.orderId)).leftJoin(warehouses, eq(warehouses.id, packingSlips.stockWarehouseId)).where(and(...cond)))
      out.push({ kind: 'workshop_slip', refId: r.s.id, date: r.date, docNo: r.s.slipNo, title: r.s.shipName || 'Xưởng in', address: r.s.shipAddress, phone: r.s.shipPhone,
        weight: r.s.totalWeight, orderId: r.s.orderId, orderNo: r.orderNo, ownerId: r.ownerId, open: r.s.status !== 'cancelled' && !['cancelled', 'delivered'].includes(r.orderStatus), currentDate: r.date, carrier: r.s.carrierName, shippingFee: 0,
        route: 'Lấy tại: ' + ([SOURCE[r.s.source] ?? 'Kho', r.s.source === 'warehouse' ? r.wh : r.s.sourceNote].filter(Boolean).join(' – ') || 'Kho') });
  }
  if (want('supplier_order')) {
    const cond = q.refs ? [inArray(incomingShipments.id, ids('supplier_order'))]
      : [eq(incomingShipments.source, 'supplier-order'), eq(incomingShipments.approvalStatus, 'approved'), isNull(incomingShipments.cancelledAt), isNull(incomingShipments.receivedAt),
        between(incomingShipments.arrivalDate, addDays(q.range!.from, -1), addDays(q.range!.to, 1))];
    for (const r of await db.select({ s: incomingShipments, wh: whLabel, sup: { name: suppliers.name, saleAdminBrand: suppliers.saleAdminBrand, address: suppliers.address, phone: suppliers.phone } })
      .from(incomingShipments).innerJoin(suppliers, eq(suppliers.id, incomingShipments.supplierId)).leftJoin(warehouses, eq(warehouses.id, incomingShipments.receivingWarehouseId)).where(and(...cond))) {
      if (!q.refs && !isMinhLong(r.sup)) continue;
      out.push({ kind: 'supplier_order', refId: r.s.id, date: r.s.arrivalDate ?? '', docNo: r.s.ticketNumber, title: r.sup.name, address: r.sup.address, phone: r.sup.phone,
        weight: null, orderId: null, orderNo: '', ownerId: null, open: !r.s.cancelledAt && !r.s.receivedAt, currentDate: r.s.arrivalDate ?? '', carrier: '', shippingFee: 0,
        route: 'Chở về: ' + (r.wh || r.s.warehouse || 'chưa ghi kho nhận') });
    }
  }
  if (want('early_pickup')) {
    const cond = q.refs ? [inArray(purchaseEarlyRequests.id, ids('early_pickup'))]
      : [eq(purchaseEarlyRequests.status, 'submitted'), isNull(purchaseEarlyRequests.deletedAt), between(purchaseEarlyRequests.pickupDate, addDays(q.range!.from, -1), addDays(q.range!.to, 1))];
    const reqs = await db.select().from(purchaseEarlyRequests).where(and(...cond));
    const sup = new Map<string, { name: string; saleAdminBrand: string | null; address: string; phone: string }>();
    const dest = new Map<string, Set<string>>();
    for (const part of chunks(reqs.map(r => r.id))) for (const a of await db.selectDistinct({ requestId: purchaseEarlyRequestLines.requestId, name: suppliers.name, saleAdminBrand: suppliers.saleAdminBrand, address: suppliers.address, phone: suppliers.phone,
      wh: sql<string>`coalesce(${whLabel}, ${incomingShipments.warehouse}, '')` })
      .from(purchaseEarlyRequestAllocations).innerJoin(suppliers, eq(suppliers.id, purchaseEarlyRequestAllocations.supplierId))
      .innerJoin(purchaseEarlyRequestLines, eq(purchaseEarlyRequestLines.id, purchaseEarlyRequestAllocations.requestLineId))
      .leftJoin(incomingShipmentLines, eq(incomingShipmentLines.id, purchaseEarlyRequestAllocations.purchaseLineId))
      .leftJoin(incomingShipments, eq(incomingShipments.id, incomingShipmentLines.shipmentId))
      .leftJoin(warehouses, eq(warehouses.id, incomingShipments.receivingWarehouseId))
      .where(and(inArray(purchaseEarlyRequestLines.requestId, part), ne(purchaseEarlyRequestAllocations.status, 'rejected')))) {
      if (!isMinhLong(a)) continue;
      if (!sup.has(a.requestId)) sup.set(a.requestId, a);
      if (a.wh) (dest.get(a.requestId) ?? dest.set(a.requestId, new Set()).get(a.requestId)!).add(a.wh);
    }
    for (const r of reqs) {
      const s = sup.get(r.id);
      if (!s && !q.refs) continue;
      out.push({ kind: 'early_pickup', refId: r.id, date: r.pickupDate, docNo: r.ticketNumber || 'Lấy hàng trước', title: s?.name ?? 'Nhà cung cấp', address: s?.address ?? '', phone: s?.phone ?? '',
        weight: null, orderId: null, orderNo: '', ownerId: null, open: r.status === 'submitted' && !r.deletedAt, currentDate: r.pickupDate, carrier: '', shippingFee: 0,
        route: 'Chở về: ' + ([...(dest.get(r.id) ?? [])].join(', ') || 'chưa ghi kho nhận') });
    }
  }
  const areas = await resolveAreas(db, out.map(s => s.address));
  return out.map(s => {
    const a = areas.get(s.address), ward = a?.ward ?? null, area = ward?.area ?? null;
    const key = a?.provinceCode ? `${a.provinceCode}|${area ?? ''}` : '';
    return { ...s, window: stopWindow(s.kind, s.date), area: { status: a?.status ?? 'none', provinceName: a?.provinceName ?? null, wardName: ward?.name ?? null, area, key: area ? key : '', label: [area, a?.provinceName].filter(Boolean).join(', ') || 'Chưa rõ khu vực' } };
  });
}

/** Bảng xếp xe trong khoảng ngày: ứng viên chưa xếp, các chuyến (chưa huỷ) và gợi ý gom. */
/** Chỉ đưa lên bảng các chứng từ có lịch (ngày hẹn) trong ± TRIP_WINDOW_DAYS ngày quanh hôm nay. */
export const TRIP_WINDOW_DAYS = 7;
export async function tripBoard(db: AnyDb, range: Range, window?: Range) {
  const trips = await db.select().from(deliveryTrips).where(and(between(deliveryTrips.planDate, range.from, range.to), ne(deliveryTrips.status, 'cancelled'))).orderBy(asc(deliveryTrips.planDate), asc(deliveryTrips.tripNo));
  const tripStops = trips.length ? await db.select().from(deliveryTripStops).where(inArray(deliveryTripStops.tripId, trips.map(t => t.id))).orderBy(asc(deliveryTripStops.seq)) : [];
  const refs: Refs = {};
  for (const s of tripStops) (refs[s.kind] ??= []).push(s.refId);
  const inTrips = tripStops.length ? await loadStops(db, { refs }) : [];
  const byRef = new Map(inTrips.map(s => [`${s.kind}:${s.refId}`, s]));
  const candidates = await loadStops(db, { range });
  // Chứng từ đã nằm trong bất kỳ chuyến nào (kể cả chuyến ngoài khoảng đang xem) thì không còn là ứng viên.
  const taken = new Set<string>();
  for (const part of chunks(candidates)) for (const r of await db.select({ kind: deliveryTripStops.kind, refId: deliveryTripStops.refId }).from(deliveryTripStops)
    .where(or(...part.map(s => and(eq(deliveryTripStops.kind, s.kind), eq(deliveryTripStops.refId, s.refId)))))) taken.add(`${r.kind}:${r.refId}`);
  const free = candidates.filter(s => !taken.has(`${s.kind}:${s.refId}`) && (!window || (s.date >= window.from && s.date <= window.to)));
  const suggestions: TripSuggestion[] = suggestTrips(free.map(s => ({ kind: s.kind, refId: s.refId, date: s.date, areaKey: s.area.key, areaLabel: s.area.label })))
    .filter(g => g.date >= range.from && g.date <= range.to);
  const bookings = await latestBookings(db, trips.map(t => t.id));
  return {
    range,
    stops: free,
    trips: trips.map(t => {
      const booking = bookings.get(t.id) ?? null;
      const stops = tripStops.filter(s => s.tripId === t.id).map(s => {
        const doc = byRef.get(`${s.kind}:${s.refId}`), promised = s.promisedDate || doc?.date || '';
        return doc ? { ...doc, date: promised, window: stopWindow(s.kind, promised), seq: s.seq } : null;
      }).filter(s => s !== null);
      const shares = splitTripCost(t.cost, stops.map(s => s.weight));
      return { ...t, booking, stops: stops.map((s, i) => ({ ...s, costShare: shares[i], moved: s.kind === 'delivery' && s.open && s.currentDate !== t.planDate })) };
    }),
    suggestions,
  };
}
