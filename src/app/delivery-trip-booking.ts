import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { AnyDb } from '../core/db/client.ts';
import { AppError } from '../core/errors.ts';
import { json, readJson, type Router } from '../core/http/router.ts';
import { writeAudit } from '../core/audit.ts';
import type { StaffEnv, SessionState } from '../modules/staff/api/auth-routes.ts';
import { deliveryTripBookings, deliveryTrips, deliveryTripStops } from '../modules/sales/trip-schema.ts';
import { isDate, STOP_KINDS, type StopKind } from '../modules/sales/domain/delivery-trips.ts';
import {
  geocode, intlPhone, LALAMOVE_MAX_STOPS, lalamoveAddTip, lalamoveCancel, lalamoveGetDriver, lalamoveGetOrder, lalamovePlaceOrder,
  lalamoveQuote, lalamoveServices, ORDER_STATUS, orderActive, pickedPoint, type LalamoveConfig, type LalamoveService,
} from '../modules/sales/api/lalamove.ts';
import { loadStops } from './delivery-trips.ts';

/**
 * ĐẶT XE LALAMOVE ngay trên trang Xếp xe (quyền `deliveries.plan`, kiểm theo đường dẫn /delivery-trips).
 *  - Báo giá: POST /delivery-trips/lalamove/quote (chuyến chưa lưu, gửi danh sách điểm).
 *  - Đặt xe: POST /delivery-trips/:id/lalamove/book – báo giá lại ngay rồi đặt; giá tăng so với giá người dùng đã xem → 409 để xác nhận lại.
 *  - Theo dõi: POST /delivery-trips/:id/lalamove/refresh (giao diện tự gọi mỗi 30 giây khi đang mở trang).
 *    Lalamove báo "Đã giao xong" → chuyến tự chuyển "Đã chạy xong". Từng điểm giao khách vẫn xác nhận "Đã giao" ở Lịch giao hàng (vì trừ kho).
 *  - Huỷ: POST /delivery-trips/:id/lalamove/cancel · Thêm tip: POST /delivery-trips/:id/lalamove/tip.
 * Không tự đổi tiền chuyến / phí giao của đơn: lệch giá thì giao diện nhắc, người dùng bấm Sửa để cập nhật.
 */
type Ctx = Parameters<Parameters<Router<StaffEnv>['get']>[1]>[0];
const me = (c: Ctx) => (c.state.session as SessionState).member;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v : v == null ? '' : String(v)).trim().slice(0, max);
const vnToday = (env: StaffEnv) => new Date(((env.nowSec?.() ?? Date.now() / 1000) + 7 * 3600) * 1000).toISOString().slice(0, 10);

let serviceCache: { env: string; at: number; list: LalamoveService[] } | null = null;
export async function servicesOf(cfg: LalamoveConfig) {
  if (!serviceCache || serviceCache.env !== cfg.env || serviceCache.at < Date.now() - 3_600_000) serviceCache = { env: cfg.env, at: Date.now(), list: await lalamoveServices(cfg) };
  return serviceCache.list;
}
export function lalamoveCfg(env: StaffEnv): LalamoveConfig {
  const cfg = env.lalamove;
  if (!cfg?.apiKey || !cfg.apiSecret) throw new AppError(409, 'Chưa cấu hình Lalamove (LALAMOVE_API_KEY / LALAMOVE_API_SECRET).');
  return cfg;
}

export interface Point { address: string; lat: string; lng: string; precision: 'exact' | 'street' | 'area'; name: string; phone: string; ref: string }

/** Đọc yêu cầu báo giá / đặt xe: loại xe, dịch vụ thêm, giờ lấy hàng, các điểm (đã tìm toạ độ) theo đúng thứ tự chạy. */
export async function lalamoveRequest(env: StaffEnv, b: Record<string, unknown>, refs: { kind: StopKind; refId: string }[]) {
  const cfg = lalamoveCfg(env);
  const serviceType = str(b.serviceType, 40);
  if (!/^[A-Z0-9_]+$/.test(serviceType)) throw new AppError(400, 'Chọn loại xe Lalamove.');
  const service = (await servicesOf(cfg)).find(x => x.key === serviceType);
  if (!service) throw new AppError(400, 'Loại xe không có trong danh sách Lalamove. Tải lại trang.');
  const specialRequests = [...new Set((Array.isArray(b.specialRequests) ? b.specialRequests : []).map(String))].slice(0, 10);
  if (specialRequests.some(x => !service.specials.some(sp => sp.name === x))) throw new AppError(400, 'Dịch vụ thêm không hợp lệ cho loại xe này.');
  const start = str(b.start, 300), end = str(b.end, 300);
  if (typeof b.start === 'string' && b.start.trim().length > 300 || typeof b.end === 'string' && b.end.trim().length > 300) throw new AppError(400, 'Địa chỉ tối đa 300 ký tự.');
  if (!refs.length || refs.some(r => !STOP_KINDS.includes(r.kind) || !r.refId || r.refId.length > 100)) throw new AppError(400, 'Điểm dừng không hợp lệ.');
  if (refs.length + (start ? 1 : 0) + (end ? 1 : 0) > LALAMOVE_MAX_STOPS) throw new AppError(400, `Lalamove nhận tối đa ${LALAMOVE_MAX_STOPS} điểm một chuyến (tính cả điểm xuất phát / điểm về).`);
  const sender = b.sender && typeof b.sender === 'object' ? b.sender as Record<string, unknown> : {};
  const own = { name: str(sender.name, 100), phone: str(sender.phone, 30) };
  const byKind: Partial<Record<StopKind, string[]>> = {};
  for (const r of refs) (byKind[r.kind] ??= []).push(r.refId);
  const found = new Map((await loadStops(env.db, { refs: byKind })).map(s => [`${s.kind}:${s.refId}`, s]));
  const raw: { address: string; area?: { wardName?: string | null; provinceName?: string | null }; at?: { lat: string; lng: string } | null; name: string; phone: string; ref: string }[] = [];
  if (start) raw.push({ address: start, at: pickedPoint(b.startAt), ...own, ref: 'start' });
  for (const r of refs) {
    const s = found.get(`${r.kind}:${r.refId}`);
    if (!s) throw new AppError(404, 'Có chứng từ trong chuyến không còn tồn tại. Tải lại bảng.');
    if (!s.address.trim()) throw new AppError(400, `${s.docNo} chưa có địa chỉ.`);
    raw.push({ address: s.address, area: s.area, name: `${s.title} (${s.docNo})`.slice(0, 100), phone: s.phone, ref: `${r.kind}:${r.refId}` });
  }
  if (end) raw.push({ address: end, at: pickedPoint(b.endAt), ...own, ref: 'end' });
  const points: Point[] = [];
  for (const p of raw) {
    const g = p.at ? { ...p.at, precision: 'exact' as const } : await geocode(cfg, p.address, p.area);
    if (!g) throw new AppError(422, `Không tìm được vị trí trên bản đồ cho địa chỉ: ${p.address}. Sửa địa chỉ cho rõ (số nhà, đường, phường, tỉnh) hoặc chọn từ gợi ý rồi thử lại.`);
    points.push({ address: p.address, lat: g.lat, lng: g.lng, precision: g.precision, name: p.name, phone: p.phone, ref: p.ref });
  }
  // Giờ lấy hàng: người dùng chọn (giờ VN) hoặc 8:00 ngày chạy nếu là ngày sau; bỏ trống = lấy ngay.
  const pickupAt = str(b.pickupAt, 20), planDate = isDate(b.planDate) ? String(b.planDate) : '';
  let scheduleAt: string | undefined;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(pickupAt)) {
    const t = Date.parse(pickupAt + ':00+07:00'), now = (env.nowSec?.() ?? Date.now() / 1000) * 1000;
    if (!Number.isFinite(t) || t > now + 30 * 86_400_000) throw new AppError(400, 'Giờ lấy hàng không hợp lệ (tối đa 30 ngày tới).');
    if (t > now + 5 * 60_000) scheduleAt = new Date(t).toISOString();
  } else if (planDate && planDate > vnToday(env)) scheduleAt = new Date(planDate + 'T08:00:00+07:00').toISOString();
  const vehicleLabel = [service.name, ...specialRequests.map(n => service.specials.find(x => x.name === n)?.label || n)].join(' + ').slice(0, 120);
  return { cfg, service, serviceType, specialRequests, points, scheduleAt, optimize: b.optimize === true, vehicleLabel };
}

/** Ghép điểm trả về từ báo giá (có thể đã đổi thứ tự khi tối ưu tuyến) với điểm của mình theo toạ độ + địa chỉ. */
function matchStops(points: Point[], quoteStops: { stopId: string; lat: string; lng: string; address: string }[]) {
  const pool = [...points];
  return quoteStops.map((q, i) => {
    let k = pool.findIndex(p => p.lat === q.lat && p.lng === q.lng && p.address.slice(0, 500) === q.address);
    if (k < 0) k = pool.findIndex(p => Number(p.lat) === Number(q.lat) && Number(p.lng) === Number(q.lng));
    if (k < 0 && quoteStops.length === points.length) k = pool.indexOf(points[i]!);
    if (k < 0) throw new AppError(502, 'Không ghép được điểm dừng từ báo giá Lalamove. Thử lại.', 'LALAMOVE_FAILED');
    const [p] = pool.splice(k, 1);
    return { ...p!, stopId: q.stopId };
  });
}

const view = (b: typeof deliveryTripBookings.$inferSelect) => ({
  id: b.id, env: b.env, orderId: b.orderId, status: b.status, statusLabel: ORDER_STATUS[b.status]?.label ?? b.status, active: b.active,
  total: b.total, priorityFee: b.priorityFee, distanceKm: b.distanceM ? Math.round(b.distanceM / 100) / 10 : null, shareLink: b.shareLink,
  driver: b.driverName || b.driverPhone || b.driverPlate ? { name: b.driverName, phone: b.driverPhone, plate: b.driverPlate } : null,
  vehicle: b.vehicleLabel, scheduleAt: b.scheduleAt, stops: JSON.parse(b.stops || '[]'), createdAt: b.createdAt, refreshedAt: b.refreshedAt, cancelReason: b.cancelReason,
});
export type BookingView = ReturnType<typeof view>;

/** Đơn đặt xe mới nhất của từng chuyến (cho bảng xếp xe). */
export async function latestBookings(db: AnyDb, tripIds: string[]): Promise<Map<string, BookingView>> {
  const out = new Map<string, BookingView>();
  if (!tripIds.length) return out;
  for (const r of await db.select().from(deliveryTripBookings).where(inArray(deliveryTripBookings.tripId, tripIds)).orderBy(desc(deliveryTripBookings.createdAt)))
    if (!out.has(r.tripId)) out.set(r.tripId, view(r));
  return out;
}
export async function hasActiveBooking(db: AnyDb, tripId: string) {
  const [r] = await db.select({ id: deliveryTripBookings.id }).from(deliveryTripBookings).where(and(eq(deliveryTripBookings.tripId, tripId), eq(deliveryTripBookings.active, true))).limit(1);
  return !!r;
}

/** Hỏi Lalamove trạng thái mới nhất (và tài xế) rồi lưu. Đơn xong → chuyến tự "Đã chạy xong". */
async function refreshBooking(env: StaffEnv, b: typeof deliveryTripBookings.$inferSelect, actorId: string) {
  const cfg = lalamoveCfg(env);
  if (b.env !== cfg.env) return b;
  const o = await lalamoveGetOrder(cfg, b.orderId);
  let driver = { name: b.driverName, phone: b.driverPhone, plate: b.driverPlate };
  if (o.driverId && (o.driverId !== b.driverId || !b.driverName)) {
    try { driver = await lalamoveGetDriver(cfg, b.orderId, o.driverId); } catch { /* chưa có thông tin tài xế: lần sau lấy lại */ }
  }
  const now = new Date().toISOString(), status = o.status || b.status, active = orderActive(status);
  const [row] = await env.db.update(deliveryTripBookings).set({
    status, active, shareLink: o.shareLink || b.shareLink, driverId: o.driverId || b.driverId, driverName: driver.name, driverPhone: driver.phone, driverPlate: driver.plate,
    total: o.total || b.total, priorityFee: o.priorityFee || b.priorityFee, distanceM: o.distanceM ?? b.distanceM, refreshedAt: now, updatedAt: status !== b.status ? now : b.updatedAt,
  }).where(eq(deliveryTripBookings.id, b.id)).returning();
  if (status === 'COMPLETED' && b.status !== 'COMPLETED') {
    const done = await env.db.update(deliveryTrips).set({ status: 'done', updatedBy: actorId, updatedAt: now }).where(and(eq(deliveryTrips.id, b.tripId), eq(deliveryTrips.status, 'planned'))).returning({ id: deliveryTrips.id });
    if (done.length) await writeAudit(env.db, { actorId, module: 'sales', action: 'delivery_trip.done_by_lalamove', entityType: 'delivery_trip', entityId: b.tripId, data: { orderId: b.orderId } });
  }
  if (driver.plate && driver.plate !== b.driverPlate) await env.db.update(deliveryTrips).set({ driverName: driver.name.slice(0, 120), driverPhone: driver.phone.slice(0, 30) }).where(and(eq(deliveryTrips.id, b.tripId), eq(deliveryTrips.status, 'planned')));
  return row ?? b;
}

async function activeOf(db: AnyDb, tripId: string) {
  const [b] = await db.select().from(deliveryTripBookings).where(and(eq(deliveryTripBookings.tripId, tripId), eq(deliveryTripBookings.active, true))).limit(1);
  if (!b) throw new AppError(404, 'Chuyến này chưa có đơn Lalamove đang chạy.');
  return b;
}

export function registerTripBookingRoutes(router: Router<StaffEnv>) {
  router.post('/delivery-trips/:id/lalamove/book', async c => {
    const b = await readJson(c.req, 20_000), id = String(c.params.id), m = me(c), db = c.env.db;
    const [trip] = await db.select().from(deliveryTrips).where(eq(deliveryTrips.id, id)).limit(1);
    if (!trip) throw new AppError(404, 'Không tìm thấy chuyến.');
    if (trip.status !== 'planned') throw new AppError(409, 'Chuyến đã xong hoặc đã huỷ.');
    if (await hasActiveBooking(db, id)) throw new AppError(409, 'Chuyến đã có đơn Lalamove đang chạy. Huỷ đơn đó trước nếu muốn đặt lại.');
    const tripStops = await db.select().from(deliveryTripStops).where(eq(deliveryTripStops.tripId, id)).orderBy(asc(deliveryTripStops.seq));
    const req = await lalamoveRequest(c.env, { ...b, planDate: trip.planDate }, tripStops.map(s => ({ kind: s.kind as StopKind, refId: s.refId })));
    const missing = req.points.filter(p => !p.name || !intlPhone(p.phone));
    if (missing.length) throw new AppError(400, 'Thiếu tên / số điện thoại hợp lệ ở: ' + missing.map(p => p.ref === 'start' || p.ref === 'end' ? 'người gửi (điểm xuất phát / điểm về)' : p.name).join('; ') + '. Lalamove cần SĐT từng điểm.');
    const quote = await lalamoveQuote(req.cfg, { serviceType: req.serviceType, specialRequests: req.specialRequests, scheduleAt: req.scheduleAt, optimize: req.optimize, stops: req.points });
    const expected = Number(b.expectedTotal);
    if (!Number.isFinite(expected) || quote.total > expected) {
      throw new AppError(409, `Giá Lalamove vừa đổi: ${quote.total.toLocaleString('vi-VN')} đ${Number.isFinite(expected) ? ` (lúc xem ${expected.toLocaleString('vi-VN')} đ)` : ''}. Xem lại rồi bấm đặt lần nữa.`, 'LALAMOVE_PRICE_CHANGED');
    }
    if (!quote.quotationId) throw new AppError(502, 'Lalamove không trả mã báo giá.', 'LALAMOVE_FAILED');
    const ordered = matchStops(req.points, quote.quoteStops);
    const note = str(b.note, 300);
    const [first, ...rest] = ordered;
    const order = await lalamovePlaceOrder(req.cfg, {
      quotationId: quote.quotationId, sender: { stopId: first!.stopId, name: first!.name, phone: intlPhone(first!.phone) },
      recipients: rest.map(p => ({ stopId: p.stopId, name: p.name, phone: intlPhone(p.phone), remarks: [note, p.ref.includes(':') ? '' : 'Điểm về'].filter(Boolean).join(' · ').slice(0, 300) })),
      pod: b.pod !== false, sms: b.sms === true, metadata: { tripNo: trip.tripNo },
    });
    const now = new Date().toISOString(), bookingId = crypto.randomUUID();
    await db.insert(deliveryTripBookings).values({
      id: bookingId, tripId: id, env: req.cfg.env, orderId: order.orderId, quotationId: quote.quotationId, serviceType: req.serviceType, vehicleLabel: req.vehicleLabel,
      specialRequests: JSON.stringify(req.specialRequests), status: order.status || 'ASSIGNING_DRIVER', active: orderActive(order.status || 'ASSIGNING_DRIVER'),
      total: order.total || quote.total, currency: quote.currency, distanceM: order.distanceM ?? (quote.distanceKm ? Math.round(quote.distanceKm * 1000) : null), shareLink: order.shareLink,
      driverId: order.driverId, scheduleAt: req.scheduleAt ?? '', stops: JSON.stringify(ordered.map(p => ({ address: p.address, name: p.name, ref: p.ref }))),
      createdBy: m.id, createdAt: now, updatedAt: now, refreshedAt: now,
    });
    await db.update(deliveryTrips).set({ partner: 'Lalamove', vehicle: req.vehicleLabel, updatedBy: m.id, updatedAt: now, revision: trip.revision + 1 }).where(eq(deliveryTrips.id, id));
    await writeAudit(db, { actorId: m.id, module: 'sales', action: 'delivery_trip.lalamove_book', entityType: 'delivery_trip', entityId: id, data: { tripNo: trip.tripNo, env: req.cfg.env, orderId: order.orderId, total: order.total || quote.total, serviceType: req.serviceType, specialRequests: req.specialRequests } });
    const [row] = await db.select().from(deliveryTripBookings).where(eq(deliveryTripBookings.id, bookingId));
    return json({ booking: view(row!), tripCost: trip.cost }, 201);
  }, 'business');

  router.post('/delivery-trips/:id/lalamove/refresh', async c => {
    const db = c.env.db, id = String(c.params.id);
    const [b] = await db.select().from(deliveryTripBookings).where(eq(deliveryTripBookings.tripId, id)).orderBy(desc(deliveryTripBookings.createdAt)).limit(1);
    if (!b) throw new AppError(404, 'Chuyến này chưa đặt Lalamove.');
    // Đơn đã kết thúc hoặc vừa cập nhật < 15 giây: trả luôn, không hỏi Lalamove.
    if (!b.active || (b.refreshedAt && Date.parse(b.refreshedAt) > Date.now() - 15_000)) return json({ booking: view(b) });
    return json({ booking: view(await refreshBooking(c.env, b, me(c).id)) });
  }, 'business');

  router.post('/delivery-trips/:id/lalamove/cancel', async c => {
    const b = await readJson(c.req, 4_000), m = me(c), id = String(c.params.id), reason = str(b.reason, 300);
    if (!reason) throw new AppError(400, 'Nhập lý do huỷ đơn Lalamove.');
    const cfg = lalamoveCfg(c.env), bk = await activeOf(c.env.db, id);
    if (bk.env !== cfg.env) throw new AppError(409, 'Đơn này đặt bằng môi trường Lalamove khác – huỷ trên trang Lalamove.');
    await lalamoveCancel(cfg, bk.orderId);
    const now = new Date().toISOString();
    await c.env.db.update(deliveryTripBookings).set({ status: 'CANCELED', active: false, cancelledBy: m.id, cancelReason: reason, updatedAt: now, refreshedAt: now }).where(eq(deliveryTripBookings.id, bk.id));
    await writeAudit(c.env.db, { actorId: m.id, module: 'sales', action: 'delivery_trip.lalamove_cancel', entityType: 'delivery_trip', entityId: id, data: { orderId: bk.orderId, reason } });
    return json({ ok: true });
  }, 'business');

  router.post('/delivery-trips/:id/lalamove/tip', async c => {
    const b = await readJson(c.req, 2_000), m = me(c), id = String(c.params.id), amount = Number(b.amount);
    if (!Number.isInteger(amount) || amount < 1_000 || amount > 500_000) throw new AppError(400, 'Tiền tip từ 1.000 đ đến 500.000 đ.');
    const cfg = lalamoveCfg(c.env), bk = await activeOf(c.env.db, id);
    if (bk.status !== 'ASSIGNING_DRIVER') throw new AppError(409, 'Chỉ thêm tip khi đang tìm tài xế.');
    await lalamoveAddTip(cfg, bk.orderId, amount);
    await c.env.db.update(deliveryTripBookings).set({ priorityFee: bk.priorityFee + amount, updatedAt: new Date().toISOString(), refreshedAt: '' }).where(eq(deliveryTripBookings.id, bk.id));
    await writeAudit(c.env.db, { actorId: m.id, module: 'sales', action: 'delivery_trip.lalamove_tip', entityType: 'delivery_trip', entityId: id, data: { orderId: bk.orderId, amount } });
    return json({ ok: true });
  }, 'business');
}
