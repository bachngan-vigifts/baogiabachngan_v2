import { and, asc, desc, eq, like } from 'drizzle-orm';
import { warehouses } from '../modules/catalog/schema.ts';
import type { AnyDb } from '../core/db/client.ts';
import { AppError } from '../core/errors.ts';
import { json, readJson, type Router } from '../core/http/router.ts';
import { writeAudit } from '../core/audit.ts';
import type { StaffEnv, SessionState } from '../modules/staff/api/auth-routes.ts';
import { notify } from '../modules/notifications/api/routes.ts';
import { deliveries } from '../modules/sales/schema.ts';
import { deliveryTrips, deliveryTripStops } from '../modules/sales/trip-schema.ts';
import { addDays, daysBetween, inWindow, isDate, splitTripCost, STOP_KINDS, stopWindow, type StopKind } from '../modules/sales/domain/delivery-trips.ts';
import { loadStops, TRIP_WINDOW_DAYS, tripBoard, type TripStop } from './delivery-trips.ts';
import { geocode, LALAMOVE_MAX_STOPS, lalamoveQuote, lalamoveServices, pickedPoint, suggestAddress, type LalamoveConfig, type LalamoveService } from '../modules/sales/api/lalamove.ts';

type Ctx = Parameters<Parameters<Router<StaffEnv>['get']>[1]>[0];
const me = (c: Ctx) => (c.state.session as SessionState).member;
const MAX_STOPS = 40;
const text = (v: unknown, max: number, label: string) => {
  const s = typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
  if (s.length > max) throw new AppError(400, `${label} tối đa ${max} ký tự.`);
  return s;
};
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

interface TripInput { planDate: string; partner: string; vehicle: string; driverName: string; driverPhone: string; cost: number; note: string; stops: { kind: StopKind; refId: string }[] }
function tripInput(b: Record<string, unknown>): TripInput {
  const planDate = String(b.planDate ?? '');
  if (!isDate(planDate)) throw new AppError(400, 'Ngày chạy chuyến không hợp lệ.');
  const partner = text(b.partner, 120, 'Đối tác xe');
  if (!partner) throw new AppError(400, 'Nhập đối tác xe thuê (Lalamove, xe tải thuê, chành…).');
  const cost = Number(b.cost ?? 0);
  if (!Number.isInteger(cost) || cost < 0 || cost > 1_000_000_000) throw new AppError(400, 'Tiền thuê xe phải là số đồng nguyên, không âm.');
  if (!Array.isArray(b.stops) || !b.stops.length) throw new AppError(400, 'Chuyến cần ít nhất một điểm dừng.');
  if (b.stops.length > MAX_STOPS) throw new AppError(400, `Một chuyến tối đa ${MAX_STOPS} điểm dừng.`);
  const seen = new Set<string>(), stops = b.stops.map((s: unknown) => {
    const o = (s ?? {}) as Record<string, unknown>, kind = String(o.kind ?? '') as StopKind, refId = String(o.refId ?? '');
    if (!STOP_KINDS.includes(kind) || !refId || refId.length > 100) throw new AppError(400, 'Điểm dừng không hợp lệ.');
    if (seen.has(`${kind}:${refId}`)) throw new AppError(400, 'Một chứng từ bị chọn hai lần trong chuyến.');
    seen.add(`${kind}:${refId}`);
    return { kind, refId };
  });
  return { planDate, partner, cost, stops, vehicle: text(b.vehicle, 120, 'Loại xe / biển số'), driverName: text(b.driverName, 120, 'Tên tài xế'), driverPhone: text(b.driverPhone, 30, 'SĐT tài xế'), note: text(b.note, 1000, 'Ghi chú') };
}

type Tx = Parameters<Parameters<AnyDb['transaction']>[0]>[0];
interface Moved { stop: TripStop; from: string; to: string }
/**
 * Ghi điểm dừng của chuyến (thay toàn bộ) và đồng bộ các chuyến giao khách:
 * ngày giao = ngày chuyến, bên chở = đối tác, phí = phần tiền chuyến chia cho điểm đó.
 * Điểm bị bỏ khỏi chuyến được trả lại ngày hẹn / bên chở / phí như trước khi xếp.
 */
async function writeStops(tx: Tx, tripId: string, t: TripInput, old: (typeof deliveryTripStops.$inferSelect)[]): Promise<Moved[]> {
  const refs: Partial<Record<StopKind, string[]>> = {};
  for (const s of t.stops) (refs[s.kind] ??= []).push(s.refId);
  const docs = new Map((await loadStops(tx as unknown as AnyDb, { refs })).map(d => [`${d.kind}:${d.refId}`, d]));
  const oldBy = new Map(old.map(s => [`${s.kind}:${s.refId}`, s]));
  const list = t.stops.map(s => {
    const key = `${s.kind}:${s.refId}`, doc = docs.get(key), prev = oldBy.get(key);
    if (!doc) throw new AppError(404, 'Có chứng từ trong chuyến không còn tồn tại. Tải lại bảng.');
    if (!doc.open) throw new AppError(409, `${doc.docNo} đã giao / đã nhận / đã huỷ – không xếp vào chuyến được.`);
    const promised = prev?.promisedDate || doc.date;
    if (!promised) throw new AppError(400, `${doc.docNo} chưa có ngày hẹn.`);
    if (!inWindow(stopWindow(s.kind, promised), t.planDate)) {
      const late = t.planDate > promised;
      throw new AppError(400, late && (s.kind === 'delivery' || s.kind === 'workshop_slip')
        ? `${doc.docNo} hẹn ${ddmm(promised)}: không xếp chuyến trễ hơn ngày hẹn. Nhờ Sale đổi ngày hẹn với khách trước.`
        : `${doc.docNo} hẹn ${ddmm(promised)}: ngày chuyến ${ddmm(t.planDate)} lệch quá xa (giao được sớm tối đa 2 ngày, lấy hàng NCC ±1 ngày).`);
    }
    return { ...s, doc, prev, promised };
  });
  const keep = new Set(list.map(s => `${s.kind}:${s.refId}`));
  // Trả lại các chuyến giao bị bỏ khỏi chuyến (chỉ khi chưa giao).
  for (const s of old) if (!keep.has(`${s.kind}:${s.refId}`) && s.kind === 'delivery' && s.promisedDate)
    await tx.update(deliveries).set({ plannedDate: s.promisedDate, carrier: s.prevCarrier, shippingFee: s.prevFee, updatedAt: new Date().toISOString() })
      .where(and(eq(deliveries.id, s.refId), eq(deliveries.status, 'planned')));
  await tx.delete(deliveryTripStops).where(eq(deliveryTripStops.tripId, tripId));
  const shares = splitTripCost(t.cost, list.map(s => s.doc.weight)), moved: Moved[] = [], now = new Date().toISOString();
  for (const [i, s] of list.entries()) {
    try {
      await tx.insert(deliveryTripStops).values({ id: crypto.randomUUID(), tripId, seq: i + 1, kind: s.kind, refId: s.refId, promisedDate: s.promised,
        prevCarrier: s.prev ? s.prev.prevCarrier : s.doc.carrier, prevFee: s.prev ? s.prev.prevFee : s.doc.shippingFee });
    } catch { throw new AppError(409, `${s.doc.docNo} vừa được xếp vào chuyến khác. Tải lại bảng.`); }
    if (s.kind !== 'delivery') continue;
    const [row] = await tx.update(deliveries).set({ plannedDate: t.planDate, carrier: t.partner, shippingFee: shares[i] ?? 0, updatedAt: now })
      .where(and(eq(deliveries.id, s.refId), eq(deliveries.status, 'planned'))).returning({ id: deliveries.id });
    if (!row) throw new AppError(409, `${s.doc.docNo} vừa đổi trạng thái. Tải lại bảng.`);
    if (s.doc.currentDate !== t.planDate) moved.push({ stop: s.doc, from: s.doc.currentDate, to: t.planDate });
  }
  return moved;
}

/** Báo Sale phụ trách đơn khi chuyến giao của đơn bị dời ngày (không gửi email, chỉ thông báo trong app). */
async function tellOwners(c: Ctx, tripNo: string, moved: Moved[]) {
  for (const m of moved) if (m.stop.ownerId && m.stop.ownerId !== me(c).id)
    await notify(c.env, { eventType: 'delivery_trip_moved', targetMemberId: m.stop.ownerId, actorId: me(c).id, url: '#/deliveries', dedupeKey: `trip-move:${m.stop.refId}:${m.to}`,
      title: `${m.stop.docNo} (${m.stop.orderNo}) dời ngày giao ${ddmm(m.from)} → ${ddmm(m.to)}`,
      body: `Xếp vào chuyến ${tripNo}${daysBetween(m.to, m.from) > 0 ? ` – sớm hơn ${daysBetween(m.to, m.from)} ngày` : ''}. Báo khách nếu cần.`, data: { deliveryId: m.stop.refId, tripNo } });
}

async function nextTripNo(db: AnyDb, date: string) {
  const prefix = `XE-${date.replaceAll('-', '')}-`;
  const [last] = await db.select({ no: deliveryTrips.tripNo }).from(deliveryTrips).where(like(deliveryTrips.tripNo, `${prefix}%`)).orderBy(desc(deliveryTrips.tripNo)).limit(1);
  return prefix + String((last ? Number(last.no.slice(prefix.length)) || 0 : 0) + 1).padStart(2, '0');
}

let serviceCache: { env: string; at: number; list: LalamoveService[] } | null = null;
async function servicesOf(cfg: LalamoveConfig) {
  if (!serviceCache || serviceCache.env !== cfg.env || serviceCache.at < Date.now() - 3_600_000) serviceCache = { env: cfg.env, at: Date.now(), list: await lalamoveServices(cfg) };
  return serviceCache.list;
}
const vnToday = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

/** Xếp xe thuê đối tác (quyền `deliveries.plan`, kiểm ở auth-routes theo đường dẫn). */
export function registerDeliveryTripRoutes(router: Router<StaffEnv>) {
  router.get('/delivery-trips', async c => {
    const today = new Date(((c.env.nowSec?.() ?? Date.now() / 1000) + 7 * 3600) * 1000).toISOString().slice(0, 10);
    const window = { from: addDays(today, -TRIP_WINDOW_DAYS), to: addDays(today, TRIP_WINDOW_DAYS) };
    let from = c.url.searchParams.get('from') || window.from, to = c.url.searchParams.get('to') || window.to;
    if (!isDate(from) || !isDate(to) || to < from) throw new AppError(400, 'Khoảng ngày không hợp lệ.');
    // Bảng chỉ xem trong ± 7 ngày quanh hôm nay: khoảng ngoài được kéo về trong giới hạn.
    if (from < window.from) from = window.from;
    if (to > window.to) to = window.to;
    if (to < from) throw new AppError(400, `Chỉ xem được lịch từ ${window.from} đến ${window.to} (± ${TRIP_WINDOW_DAYS} ngày quanh hôm nay).`);
    return json({ ...await tripBoard(c.env.db, { from, to }, window), window });
  }, 'business');

  /** Địa chỉ các kho (đang dùng) để chọn nhanh điểm xuất phát / điểm về. */
  router.get('/delivery-trips/places', async c => {
    const rows = await c.env.db.select({ id: warehouses.id, name: warehouses.name, address: warehouses.address }).from(warehouses)
      .where(and(eq(warehouses.active, true), eq(warehouses.kind, 'stock'))).orderBy(asc(warehouses.sortOrder), asc(warehouses.name));
    return json({ places: rows });
  }, 'business');

  /** Nhập / sửa địa chỉ kho: `{ places: [{ id, address }] }`. Chỉ đổi cột địa chỉ, có ghi nhật ký. */
  router.put('/delivery-trips/places', async c => {
    const b = await readJson(c.req, 40_000), m = me(c);
    const list = (Array.isArray(b.places) ? b.places as Record<string, unknown>[] : []).slice(0, 100);
    const ok = new Map((await c.env.db.select({ id: warehouses.id, address: warehouses.address }).from(warehouses)
      .where(and(eq(warehouses.active, true), eq(warehouses.kind, 'stock')))).map(w => [w.id, w.address]));
    const changes: { id: string; from: string; to: string }[] = [];
    for (const p of list) {
      const id = String(p.id ?? ''), address = text(p.address, 300, 'Địa chỉ kho').replace(/\s+/g, ' ');
      if (!ok.has(id)) throw new AppError(400, 'Kho không hợp lệ.');
      if (ok.get(id) !== address) changes.push({ id, from: ok.get(id)!, to: address });
    }
    if (changes.length) {
      await c.env.db.transaction(async tx => { for (const x of changes) await tx.update(warehouses).set({ address: x.to }).where(eq(warehouses.id, x.id)); });
      await writeAudit(c.env.db, { actorId: m.id, module: 'sales', action: 'warehouse.address', entityType: 'warehouse', entityId: changes.map(x => x.id).join(',').slice(0, 200), data: { changes } });
    }
    return json({ changed: changes.length });
  }, 'business');

  /** Lalamove: đã cấu hình chưa + loại xe (đệm 1 giờ). Không bao giờ trả key ra ngoài. */
  router.get('/delivery-trips/lalamove', async c => {
    const cfg = c.env.lalamove;
    if (!cfg?.apiKey || !cfg.apiSecret) return json({ enabled: false, env: '', services: [] });
    return json({ enabled: true, env: cfg.env, services: await servicesOf(cfg) });
  }, 'business');

  /** Gợi ý địa chỉ khi gõ ở ô điểm xuất phát / điểm về (kèm toạ độ). */
  router.get('/delivery-trips/address-suggest', async c => {
    const q = (c.url.searchParams.get('q') || '').slice(0, 200);
    return json({ suggestions: await suggestAddress(c.env.lalamove ?? {}, q) });
  }, 'business');

  /** Báo giá Lalamove cho danh sách điểm theo thứ tự chạy (chưa đặt xe). `start` / `end`: điểm xuất phát / điểm về (vd kho), tuỳ chọn. */
  router.post('/delivery-trips/lalamove/quote', async c => {
    const cfg = c.env.lalamove;
    if (!cfg?.apiKey || !cfg.apiSecret) throw new AppError(409, 'Chưa cấu hình Lalamove (LALAMOVE_API_KEY / LALAMOVE_API_SECRET).');
    const b = await readJson(c.req, 20_000);
    const serviceType = text(b.serviceType, 40, 'Loại xe'), start = text(b.start, 300, 'Điểm xuất phát'), end = text(b.end, 300, 'Điểm về');
    if (!/^[A-Z0-9_]+$/.test(serviceType)) throw new AppError(400, 'Chọn loại xe Lalamove.');
    const service = (await servicesOf(cfg)).find(x => x.key === serviceType);
    if (!service) throw new AppError(400, 'Loại xe không có trong danh sách Lalamove. Tải lại trang.');
    const specialRequests = [...new Set((Array.isArray(b.specialRequests) ? b.specialRequests : []).map(String))].slice(0, 10);
    if (specialRequests.some(x => !service.specials.some(sp => sp.name === x))) throw new AppError(400, 'Dịch vụ thêm không hợp lệ cho loại xe này.');
    const refs = Array.isArray(b.stops) ? b.stops.map((x: Record<string, unknown>) => ({ kind: String(x?.kind) as StopKind, refId: String(x?.refId ?? '') })) : [];
    if (!refs.length || refs.some((r: { kind: StopKind; refId: string }) => !STOP_KINDS.includes(r.kind) || !r.refId || r.refId.length > 100)) throw new AppError(400, 'Điểm dừng không hợp lệ.');
    if (refs.length + (start ? 1 : 0) + (end ? 1 : 0) > LALAMOVE_MAX_STOPS) throw new AppError(400, `Lalamove nhận tối đa ${LALAMOVE_MAX_STOPS} điểm một chuyến (tính cả điểm xuất phát / điểm về).`);
    const byKind: Partial<Record<StopKind, string[]>> = {};
    for (const r of refs) (byKind[r.kind] ??= []).push(r.refId);
    const found = new Map((await loadStops(c.env.db, { refs: byKind })).map(s => [`${s.kind}:${s.refId}`, s]));
    const points: { address: string; area?: TripStop['area']; at?: { lat: string; lng: string } | null }[] = [];
    if (start) points.push({ address: start, at: pickedPoint(b.startAt) });
    for (const r of refs) {
      const s = found.get(`${r.kind}:${r.refId}`);
      if (!s) throw new AppError(404, 'Có chứng từ trong chuyến không còn tồn tại. Tải lại bảng.');
      if (!s.address.trim()) throw new AppError(400, `${s.docNo} chưa có địa chỉ.`);
      points.push({ address: s.address, area: s.area });
    }
    if (end) points.push({ address: end, at: pickedPoint(b.endAt) });
    const stops = [];
    for (const p of points) {
      const g = p.at ? { ...p.at, precision: 'exact' as const } : await geocode(cfg, p.address, p.area);
      if (!g) throw new AppError(422, `Không tìm được vị trí trên bản đồ cho địa chỉ: ${p.address}. Sửa địa chỉ cho rõ (số nhà, đường, phường, tỉnh) rồi thử lại.`);
      stops.push({ address: p.address, lat: g.lat, lng: g.lng, precision: g.precision });
    }
    const planDate = isDate(b.planDate) ? String(b.planDate) : '';
    const scheduleAt = planDate && planDate > vnToday() ? new Date(planDate + 'T08:00:00+07:00').toISOString() : undefined;
    return json(await lalamoveQuote(cfg, { serviceType, specialRequests, scheduleAt, stops }));
  }, 'business');

  router.post('/delivery-trips', async c => {
    const t = tripInput(await readJson(c.req, 40_000)), m = me(c), id = crypto.randomUUID(), now = new Date().toISOString();
    let tripNo = '', moved: Moved[] = [];
    for (let attempt = 0; ; attempt++) {
      tripNo = await nextTripNo(c.env.db, t.planDate);
      try {
        moved = await c.env.db.transaction(async tx => {
          await tx.insert(deliveryTrips).values({ id, tripNo, planDate: t.planDate, partner: t.partner, vehicle: t.vehicle, driverName: t.driverName, driverPhone: t.driverPhone, cost: t.cost, note: t.note, createdBy: m.id, createdAt: now, updatedBy: m.id, updatedAt: now });
          return writeStops(tx, id, t, []);
        });
        break;
      } catch (e) {
        if (e instanceof AppError || attempt >= 3) throw e;
      }
    }
    await writeAudit(c.env.db, { actorId: m.id, module: 'sales', action: 'delivery_trip.create', entityType: 'delivery_trip', entityId: id, data: { tripNo, ...t } });
    await tellOwners(c, tripNo, moved);
    return json({ id, tripNo }, 201);
  }, 'business');

  router.put('/delivery-trips/:id', async c => {
    const b = await readJson(c.req, 40_000), t = tripInput(b), m = me(c), id = String(c.params.id), revision = Number(b.revision);
    const out = await c.env.db.transaction(async tx => {
      const [trip] = await tx.select().from(deliveryTrips).where(eq(deliveryTrips.id, id)).for('update');
      if (!trip) throw new AppError(404, 'Không tìm thấy chuyến.');
      if (trip.status !== 'planned') throw new AppError(409, 'Chuyến đã xong hoặc đã huỷ – không sửa được.');
      if (trip.revision !== revision) throw new AppError(409, 'Chuyến vừa được người khác sửa. Tải lại bảng.');
      const old = await tx.select().from(deliveryTripStops).where(eq(deliveryTripStops.tripId, id));
      await tx.update(deliveryTrips).set({ planDate: t.planDate, partner: t.partner, vehicle: t.vehicle, driverName: t.driverName, driverPhone: t.driverPhone, cost: t.cost, note: t.note, updatedBy: m.id, updatedAt: new Date().toISOString(), revision: trip.revision + 1 }).where(eq(deliveryTrips.id, id));
      return { tripNo: trip.tripNo, moved: await writeStops(tx, id, t, old) };
    });
    await writeAudit(c.env.db, { actorId: m.id, module: 'sales', action: 'delivery_trip.update', entityType: 'delivery_trip', entityId: id, data: { tripNo: out.tripNo, ...t } });
    await tellOwners(c, out.tripNo, out.moved);
    return json({ id, tripNo: out.tripNo });
  }, 'business');

  /** Đánh dấu chạy xong hoặc huỷ chuyến. Huỷ: trả lại ngày hẹn / bên chở / phí cho chuyến giao chưa giao và gỡ điểm dừng để xếp lại. */
  router.post('/delivery-trips/:id/status', async c => {
    const b = await readJson(c.req, 4_000), status = String(b.status ?? ''), id = String(c.params.id), m = me(c);
    if (status !== 'done' && status !== 'cancelled') throw new AppError(400, 'Trạng thái không hợp lệ.');
    const reason = text(b.reason, 500, 'Lý do');
    if (status === 'cancelled' && !reason) throw new AppError(400, 'Nhập lý do huỷ chuyến.');
    const tripNo = await c.env.db.transaction(async tx => {
      const [trip] = await tx.select().from(deliveryTrips).where(eq(deliveryTrips.id, id)).for('update');
      if (!trip) throw new AppError(404, 'Không tìm thấy chuyến.');
      if (trip.status !== 'planned') throw new AppError(409, 'Chuyến đã xong hoặc đã huỷ.');
      if (status === 'cancelled') {
        const old = await tx.select().from(deliveryTripStops).where(eq(deliveryTripStops.tripId, id));
        const now = new Date().toISOString();
        for (const s of old) if (s.kind === 'delivery' && s.promisedDate)
          await tx.update(deliveries).set({ plannedDate: s.promisedDate, carrier: s.prevCarrier, shippingFee: s.prevFee, updatedAt: now }).where(and(eq(deliveries.id, s.refId), eq(deliveries.status, 'planned')));
        await tx.delete(deliveryTripStops).where(eq(deliveryTripStops.tripId, id));
      }
      await tx.update(deliveryTrips).set({ status: status as 'done' | 'cancelled', note: reason ? [trip.note, `Huỷ: ${reason}`].filter(Boolean).join('\n').slice(0, 2000) : trip.note, updatedBy: m.id, updatedAt: new Date().toISOString(), revision: trip.revision + 1 }).where(eq(deliveryTrips.id, id));
      return trip.tripNo;
    });
    await writeAudit(c.env.db, { actorId: m.id, module: 'sales', action: `delivery_trip.${status}`, entityType: 'delivery_trip', entityId: id, data: { tripNo, reason } });
    return json({ id, status });
  }, 'business');
}
