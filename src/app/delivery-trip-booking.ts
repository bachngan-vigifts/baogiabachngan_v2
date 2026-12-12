import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { AnyDb } from '../core/db/client.ts';
import { AppError } from '../core/errors.ts';
import { json, readJson, type Router } from '../core/http/router.ts';
import { writeAudit } from '../core/audit.ts';
import type { StaffEnv, SessionState } from '../modules/staff/api/auth-routes.ts';
import { deliveryTripBookings, deliveryTrips, deliveryTripStops } from '../modules/sales/trip-schema.ts';
import { isDate, STOP_KINDS, type StopKind } from '../modules/sales/domain/delivery-trips.ts';
import {
  geocode, intlPhone, type GeoConfig, LALAMOVE_MAX_STOPS, lalamoveCancel, lalamoveGetDriver, lalamoveGetOrder, lalamovePlaceOrder,
  lalamoveQuote, lalamoveServices, ORDER_STATUS, orderActive, pickedPoint, type LalamoveConfig, type LalamoveService,
} from '../modules/sales/api/lalamove.ts';
import { registerTripBookingIntentRoutes } from './delivery-trip-booking-intents.ts';
import { lockTripPlanning } from './delivery-trips-routes.ts';
import { loadStops } from './delivery-trips.ts';

/**
 * ĐẶT XE LALAMOVE ngay trên trang Xếp xe (quyền `deliveries.plan`, kiểm theo đường dẫn /delivery-trips).
 *  - Báo giá: POST /delivery-trips/lalamove/quote (chuyến chưa lưu, gửi danh sách điểm).
 *  - Đặt xe: POST /delivery-trips/:id/lalamove/book – báo giá lại ngay rồi đặt; giá tăng so với giá người dùng đã xem → 409 để xác nhận lại.
 *  - Theo dõi: POST /delivery-trips/:id/lalamove/refresh (giao diện tự gọi mỗi 30 giây khi đang mở trang).
 *    Lalamove báo "Đã giao xong" → chuyến tự chuyển "Đã chạy xong". Từng điểm giao khách vẫn xác nhận "Đã giao" ở Lịch giao hàng (vì trừ kho).
 *  - Huỷ: POST /delivery-trips/:id/lalamove/cancel · Tip tạm khóa tại API để tránh gửi lặp.
 * Không tự đổi tiền chuyến / phí giao của đơn: lệch giá thì giao diện nhắc, người dùng bấm Sửa để cập nhật.
 */
type Ctx = Parameters<Parameters<Router<StaffEnv>['get']>[1]>[0];
const me = (c: Ctx) => (c.state.session as SessionState).member;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v : v == null ? '' : String(v)).trim().slice(0, max);
const vnToday = (env: StaffEnv) => new Date(((env.nowSec?.() ?? Date.now() / 1000) + 7 * 3600) * 1000).toISOString().slice(0, 10);

let serviceCache: { env: string; key: string; fetch?: typeof fetch; at: number; list: LalamoveService[] } | null = null;
export async function servicesOf(cfg: LalamoveConfig) {
  if (!serviceCache || serviceCache.env !== cfg.env || serviceCache.key !== cfg.apiKey || serviceCache.fetch !== cfg.fetch || serviceCache.at < Date.now() - 3_600_000)
    serviceCache = { env: cfg.env, key: cfg.apiKey, fetch: cfg.fetch, at: Date.now(), list: await lalamoveServices(cfg) };
  return serviceCache.list;
}
export function lalamoveCfg(env: StaffEnv): LalamoveConfig {
  const cfg = env.lalamove;
  if (!cfg?.apiKey || !cfg.apiSecret) throw new AppError(409, 'Chưa cấu hình Lalamove (LALAMOVE_API_KEY / LALAMOVE_API_SECRET).');
  return cfg;
}

export interface Point { address: string; lat: string; lng: string; precision: 'exact' | 'street' | 'area'; name: string; phone: string; ref: string }
export interface Located { address: string; lat: string; lng: string; precision: Point['precision'] | 'none'; name: string; phone: string; ref: string; docAddress: string }

/** Cấu hình bản đồ: Goong nếu có key, không thì OpenStreetMap. */
export const geoOf = (env: StaffEnv): GeoConfig => ({ goongKey: env.goongKey, geoFetch: env.geoFetch ?? env.lalamove?.geoFetch, sleep: env.lalamove?.sleep });

/**
 * Lộ trình theo đúng thứ tự chạy: điểm xuất phát (tuỳ chọn) → các chứng từ → điểm về (tuỳ chọn), kèm toạ độ.
 * `b.points[ref]` (ref = 'start' | 'end' | 'kind:refId'): người dùng sửa địa chỉ gửi tài xế / chọn từ gợi ý (lat, lng) / sửa tên, SĐT liên hệ.
 * Không sửa địa chỉ trên chứng từ. Điểm không tìm được vị trí: precision 'none' (giao diện tô đỏ để sửa).
 */
export async function routePoints(env: StaffEnv, b: Record<string, unknown>, refs: { kind: StopKind; refId: string }[]): Promise<Located[]> {
  const start = str(b.start, 300), end = str(b.end, 300);
  if (typeof b.start === 'string' && b.start.trim().length > 300 || typeof b.end === 'string' && b.end.trim().length > 300) throw new AppError(400, 'Địa chỉ tối đa 300 ký tự.');
  if (!refs.length || refs.some(r => !STOP_KINDS.includes(r.kind) || !r.refId || r.refId.length > 100)) throw new AppError(400, 'Điểm dừng không hợp lệ.');
  if (refs.length + (start ? 1 : 0) + (end ? 1 : 0) > LALAMOVE_MAX_STOPS) throw new AppError(400, `Lalamove nhận tối đa ${LALAMOVE_MAX_STOPS} điểm một chuyến (tính cả điểm xuất phát / điểm về).`);
  const over = b.points && typeof b.points === 'object' && !Array.isArray(b.points) ? b.points as Record<string, unknown> : {};
  if (Object.keys(over).length > LALAMOVE_MAX_STOPS + 2) throw new AppError(400, 'Quá nhiều điểm.');
  const ov = (ref: string) => { const o = over[ref]; return o && typeof o === 'object' ? o as Record<string, unknown> : {}; };
  const sender = b.sender && typeof b.sender === 'object' ? b.sender as Record<string, unknown> : {};
  const own = { name: str(sender.name, 100), phone: str(sender.phone, 30) };
  const byKind: Partial<Record<StopKind, string[]>> = {};
  for (const r of refs) (byKind[r.kind] ??= []).push(r.refId);
  const found = new Map((await loadStops(env.db, { refs: byKind })).map(s => [`${s.kind}:${s.refId}`, s]));
  const raw: { address: string; docAddress: string; area?: { wardName?: string | null; provinceName?: string | null }; at: { lat: string; lng: string } | null; name: string; phone: string; ref: string }[] = [];
  const legacy = (ref: string) => ref === 'start' ? b.startAt : ref === 'end' ? b.endAt : undefined;
  if (start) raw.push({ address: start, docAddress: start, at: pickedPoint(ov('start').lat !== undefined ? ov('start') : legacy('start')), ...own, ref: 'start' });
  for (const r of refs) {
    const ref = `${r.kind}:${r.refId}`, s = found.get(ref), o = ov(ref);
    if (!s) throw new AppError(404, 'Có chứng từ trong chuyến không còn tồn tại. Tải lại bảng.');
    const address = str(o.address, 300) || s.address.trim();
    if (!address) throw new AppError(400, `${s.docNo} chưa có địa chỉ – nhập địa chỉ ở lộ trình.`);
    raw.push({ address, docAddress: s.address, area: address === s.address.trim() ? s.area : undefined, at: pickedPoint(o),
      name: str(o.name, 100) || `${s.title} (${s.docNo})`.slice(0, 100), phone: str(o.phone, 30) || s.phone, ref });
  }
  if (end) raw.push({ address: end, docAddress: end, at: pickedPoint(ov('end').lat !== undefined ? ov('end') : legacy('end')), ...own, ref: 'end' });
  const geo = geoOf(env), out: Located[] = [];
  for (const p of raw) {
    const g = p.at ? { ...p.at, precision: 'exact' as const } : await geocode(geo, p.address, p.area);
    out.push({ address: p.address, docAddress: p.docAddress, lat: g?.lat ?? '', lng: g?.lng ?? '', precision: g?.precision ?? 'none', name: p.name, phone: p.phone, ref: p.ref });
  }
  return out;
}

/** Giờ lấy hàng: người dùng chọn (giờ VN) hoặc 8:00 ngày chạy nếu là ngày sau; bỏ trống = lấy ngay. */
function scheduleOf(env: StaffEnv, b: Record<string, unknown>) {
  const pickupAt = str(b.pickupAt, 20), planDate = isDate(b.planDate) ? String(b.planDate) : '';
  if (b.pickupNow === true) return undefined;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(pickupAt)) {
    const t = Date.parse(pickupAt + ':00+07:00'), now = (env.nowSec?.() ?? Date.now() / 1000) * 1000;
    if (!Number.isFinite(t) || t > now + 30 * 86_400_000) throw new AppError(400, 'Giờ lấy hàng không hợp lệ (tối đa 30 ngày tới).');
    if (t <= now + 5 * 60_000) throw new AppError(400, 'Giờ đặt lịch phải sau hiện tại ít nhất 5 phút.');
    return new Date(t).toISOString();
  }
  if (b.pickupNow === false || pickupAt) throw new AppError(400, 'Nhập giờ lấy hàng hợp lệ.');
  return planDate && planDate > vnToday(env) ? new Date(planDate + 'T08:00:00+07:00').toISOString() : undefined;
}

/** Lộ trình đủ toạ độ để báo giá; điểm nào chưa định vị → 422 nêu rõ điểm đó. */
export async function quotablePoints(env: StaffEnv, b: Record<string, unknown>, refs: { kind: StopKind; refId: string }[]): Promise<Point[]> {
  const pts = await routePoints(env, b, refs), bad = pts.filter(p => p.precision === 'none');
  if (bad.length) throw new AppError(422, `Chưa tìm được vị trí: ${bad.map(p => p.address).join('; ')}. Sửa địa chỉ ở lộ trình hoặc chọn từ gợi ý rồi thử lại.`, 'GEO_NOT_FOUND');
  if (pts.length < 2) throw new AppError(400, 'Cần ít nhất 2 điểm: nhập điểm lấy hàng (kho) hoặc thêm điểm giao.');
  return pts.map(({ docAddress: _d, precision, ...p }) => ({ ...p, precision: precision as Point['precision'] }));
}

/** Đọc yêu cầu báo giá / đặt xe: loại xe, dịch vụ thêm, giờ lấy hàng, các điểm (đã tìm toạ độ) theo đúng thứ tự chạy. */
export async function lalamoveRequest(env: StaffEnv, b: Record<string, unknown>, refs: { kind: StopKind; refId: string }[]) {
  const cfg = lalamoveCfg(env);
  const serviceType = str(b.serviceType, 40);
  if (!/^[A-Z0-9_]+$/.test(serviceType)) throw new AppError(400, 'Chọn loại xe Lalamove.');
  const service = (await servicesOf(cfg)).find(x => x.key === serviceType);
  if (!service) throw new AppError(400, 'Loại xe không có trong danh sách Lalamove. Tải lại trang.');
  const specialRequests = [...new Set((Array.isArray(b.specialRequests) ? b.specialRequests : []).map(String))].slice(0, 10);
  if (specialRequests.some(x => !service.specials.some(sp => sp.name === x))) throw new AppError(400, 'Dịch vụ thêm không hợp lệ cho loại xe này.');
  const points = await quotablePoints(env, b, refs);
  const scheduleAt = scheduleOf(env, b);
  const vehicleLabel = [service.name, ...specialRequests.map(n => service.specials.find(x => x.name === n)?.label || n)].join(' + ').slice(0, 120);
  return { cfg, service, serviceType, specialRequests, points, scheduleAt, optimize: b.optimize === true, vehicleLabel };
}

/** Giá từng loại xe cho cùng lộ trình (như màn chọn xe của Lalamove). Lỗi một loại không làm hỏng loại khác. */
export async function allPrices(env: StaffEnv, b: Record<string, unknown>, refs: { kind: StopKind; refId: string }[]) {
  const cfg = lalamoveCfg(env), services = await servicesOf(cfg), points = await quotablePoints(env, b, refs), scheduleAt = scheduleOf(env, b);
  const prices: { serviceType: string; total: number | null; distanceKm: number | null; error: string }[] = [];
  const queue = [...services];
  await Promise.all(Array.from({ length: Math.min(3, queue.length) }, async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      try { const q = await lalamoveQuote(cfg, { serviceType: s.key, scheduleAt, optimize: b.optimize === true, stops: points }); prices.push({ serviceType: s.key, total: q.total, distanceKm: q.distanceKm, error: '' }); }
      catch (e) { prices.push({ serviceType: s.key, total: null, distanceKm: null, error: e instanceof AppError ? e.message.replace(/^Lalamove: /, '').slice(0, 200) : 'Lỗi' }); }
    }
  }));
  prices.sort((x, y) => services.findIndex(s => s.key === x.serviceType) - services.findIndex(s => s.key === y.serviceType));
  return { prices, scheduleAt: scheduleAt ?? '' };
}

/** Ghép điểm trả về từ báo giá (có thể đã đổi thứ tự khi tối ưu tuyến) với điểm của mình theo toạ độ + địa chỉ. */
export function matchStops(points: Point[], quoteStops: { stopId: string; lat: string; lng: string; address: string }[]) {
  if (quoteStops.length !== points.length || quoteStops.some(q => !q.stopId) || new Set(quoteStops.map(q => q.stopId)).size !== quoteStops.length) throw new AppError(502, 'Danh sách điểm dừng Lalamove không đầy đủ. Lấy lại giá trước khi đặt.');
  const pool = [...points];
  return quoteStops.map(q => {
    let k = pool.findIndex(p => p.lat === q.lat && p.lng === q.lng && p.address.slice(0, 500) === q.address);
    if (k < 0) k = pool.findIndex(p => Number(p.lat) === Number(q.lat) && Number(p.lng) === Number(q.lng));
    if (k < 0) throw new AppError(502, 'Không ghép được điểm dừng từ báo giá Lalamove. Thử lại.', 'LALAMOVE_FAILED');
    const [p] = pool.splice(k, 1);
    return { ...p!, stopId: q.stopId };
  });
}

const view = (b: typeof deliveryTripBookings.$inferSelect) => ({
  id: b.id, env: b.env, orderId: b.orderId, status: b.status, statusLabel: b.status === 'BOOKING_PENDING' ? 'Đang gửi yêu cầu đặt xe – không đặt lại' : b.status === 'BOOKING_UNKNOWN' ? 'Cần kiểm tra kết quả trên Lalamove – không đặt lại' : ORDER_STATUS[b.status]?.label ?? b.status, active: b.active,
  total: b.total, priorityFee: b.priorityFee, distanceKm: b.distanceM ? Math.round(b.distanceM / 100) / 10 : null, shareLink: b.shareLink,
  driver: b.driverName || b.driverPhone || b.driverPlate ? { name: b.driverName, phone: b.driverPhone, plate: b.driverPlate } : null,
  vehicle: b.vehicleLabel, scheduleAt: b.scheduleAt, stops: JSON.parse(b.stops || '[]'), createdAt: b.createdAt, refreshedAt: b.refreshedAt, cancelReason: b.cancelReason,
});
export type BookingView = ReturnType<typeof view>;

/** Đơn đặt xe mới nhất của từng chuyến (cho bảng xếp xe). */
export async function latestBookings(db: AnyDb, tripIds: string[]): Promise<Map<string, BookingView>> {
  const out = new Map<string, BookingView>();
  if (!tripIds.length) return out;
  for (const r of await db.select().from(deliveryTripBookings).where(and(inArray(deliveryTripBookings.tripId, tripIds),eq(deliveryTripBookings.env,'production'))).orderBy(desc(deliveryTripBookings.createdAt)))
    if (!out.has(r.tripId)) out.set(r.tripId, view(r));
  return out;
}
export async function hasActiveBooking(db: AnyDb, tripId: string) {
  const [r] = await db.select({ id: deliveryTripBookings.id }).from(deliveryTripBookings).where(and(eq(deliveryTripBookings.tripId, tripId), eq(deliveryTripBookings.active, true), eq(deliveryTripBookings.env, 'production'))).limit(1);
  return !!r;
}

/** Hỏi Lalamove trạng thái mới nhất (và tài xế) rồi lưu. Đơn xong → chuyến tự "Đã chạy xong". */
async function refreshBooking(env: StaffEnv, b: typeof deliveryTripBookings.$inferSelect, actorId: string) {
  const cfg = lalamoveCfg(env);
  if (b.env !== cfg.env || b.orderId.startsWith('pending:')) return b;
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
  if (b.env === 'production' && status === 'COMPLETED' && b.status !== 'COMPLETED') {
    const done = await env.db.update(deliveryTrips).set({ status: 'done', updatedBy: actorId, updatedAt: now }).where(and(eq(deliveryTrips.id, b.tripId), eq(deliveryTrips.status, 'planned'))).returning({ id: deliveryTrips.id });
    if (done.length) await writeAudit(env.db, { actorId, module: 'sales', action: 'delivery_trip.done_by_lalamove', entityType: 'delivery_trip', entityId: b.tripId, data: { orderId: b.orderId } });
  }
  if (b.env === 'production' && driver.plate && driver.plate !== b.driverPlate) await env.db.update(deliveryTrips).set({ driverName: driver.name.slice(0, 120), driverPhone: driver.phone.slice(0, 30) }).where(and(eq(deliveryTrips.id, b.tripId), eq(deliveryTrips.status, 'planned')));
  return row ?? b;
}

async function activeOf(db: AnyDb, tripId: string, env: string) {
  const [b] = await db.select().from(deliveryTripBookings).where(and(eq(deliveryTripBookings.tripId, tripId), eq(deliveryTripBookings.active, true), eq(deliveryTripBookings.env, env))).limit(1);
  if (!b) throw new AppError(404, 'Chuyến này chưa có đơn Lalamove đang chạy.');
  return b;
}

export function registerTripBookingRoutes(router: Router<StaffEnv>) {
  registerTripBookingIntentRoutes(router);
  router.post('/delivery-trips/:id/lalamove/book', async c => {
    const b = await readJson(c.req, 20_000), id = String(c.params.id), m = me(c), db = c.env.db;
    const [trip] = await db.select().from(deliveryTrips).where(eq(deliveryTrips.id, id)).limit(1);
    if (!trip) throw new AppError(404, 'Không tìm thấy chuyến.');
    if (trip.status !== 'planned') throw new AppError(409, 'Chuyến đã xong hoặc đã huỷ.');
    if (await hasActiveBooking(db, id)) throw new AppError(409, 'Chuyến đã có yêu cầu Lalamove. Kiểm tra trạng thái hiện tại trước khi đặt lại.');
    const tripStops = await db.select().from(deliveryTripStops).where(eq(deliveryTripStops.tripId, id)).orderBy(asc(deliveryTripStops.seq));
    const req = await lalamoveRequest(c.env, { ...b, planDate: trip.planDate }, tripStops.map(s => ({ kind: s.kind as StopKind, refId: s.refId })));
    if ((req.cfg.env === 'production' || b.expectedEnv !== undefined) && b.expectedEnv !== req.cfg.env) throw new AppError(409, 'Môi trường Lalamove đã đổi. Tải lại để kiểm tra giá và xác nhận đặt xe thật.');
    if (req.cfg.env !== 'production') throw new AppError(409, 'Không gắn đặt xe thử nghiệm vào chuyến thật. Dùng yêu cầu thử nghiệm riêng.');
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
    // Reserve before the external side effect. The existing unique active-trip index
    // serializes concurrent attempts, including retries after a lost HTTP response.
    const now = new Date().toISOString(), bookingId = crypto.randomUUID();
    const reserved = await db.transaction(async tx => {
      await lockTripPlanning(tx);
      const [current] = await tx.select().from(deliveryTrips).where(eq(deliveryTrips.id, id)).for('update');
      const currentStops = await tx.select().from(deliveryTripStops).where(eq(deliveryTripStops.tripId, id)).orderBy(asc(deliveryTripStops.seq));
      if (!current || current.status !== 'planned' || current.revision !== trip.revision || JSON.stringify(currentStops) !== JSON.stringify(tripStops)) throw new AppError(409, 'Chuyến vừa đổi hoặc đã huỷ. Tải lại trước khi đặt xe.');
      return tx.insert(deliveryTripBookings).values({
      id: bookingId, tripId: id, env: req.cfg.env, orderId: 'pending:' + bookingId,
      quotationId: quote.quotationId, serviceType: req.serviceType, vehicleLabel: req.vehicleLabel,
      specialRequests: JSON.stringify(req.specialRequests), status: 'BOOKING_PENDING', active: true,
      total: quote.total, currency: quote.currency, scheduleAt: req.scheduleAt ?? '',
      stops: JSON.stringify(ordered.map(p => ({ address: p.address, name: p.name, ref: p.ref }))),
      createdBy: m.id, createdAt: now, updatedAt: now,
    }).onConflictDoNothing().returning({ id: deliveryTripBookings.id });
    });
    if (!reserved.length) throw new AppError(409, 'Chuyến đã có yêu cầu đặt Lalamove. Kiểm tra kết quả trước khi đặt lại.');
    let order;
    try {
      order = await lalamovePlaceOrder(req.cfg, {
      quotationId: quote.quotationId, sender: { stopId: first!.stopId, name: first!.name, phone: intlPhone(first!.phone) },
      recipients: rest.map(p => ({ stopId: p.stopId, name: p.name, phone: intlPhone(p.phone), remarks: [note, p.ref.includes(':') ? '' : 'Điểm về'].filter(Boolean).join(' · ').slice(0, 300) })),
      pod: b.pod !== false, sms: b.sms === true, metadata: { tripNo: trip.tripNo },
    });
    } catch (error) {
      if (error instanceof AppError && error.code === 'LALAMOVE_ORDER_REJECTED') {
        await db.update(deliveryTripBookings).set({ status: 'REJECTED', active: false, updatedAt: new Date().toISOString() }).where(eq(deliveryTripBookings.id, bookingId));
        throw error;
      }
      await db.update(deliveryTripBookings).set({ status: 'BOOKING_UNKNOWN', updatedAt: new Date().toISOString() }).where(eq(deliveryTripBookings.id, bookingId));
      throw new AppError(409, 'Chưa xác minh được kết quả đặt xe. Không đặt lại: kiểm tra Lalamove hoặc liên hệ hỗ trợ với mã chuyến ' + trip.tripNo + '.', 'LALAMOVE_BOOKING_UNKNOWN');
    }
    await db.update(deliveryTripBookings).set({
      id: bookingId, tripId: id, env: req.cfg.env, orderId: order.orderId, quotationId: quote.quotationId, serviceType: req.serviceType, vehicleLabel: req.vehicleLabel,
      specialRequests: JSON.stringify(req.specialRequests), status: order.status || 'ASSIGNING_DRIVER', active: orderActive(order.status || 'ASSIGNING_DRIVER'),
      total: order.total || quote.total, currency: quote.currency, distanceM: order.distanceM ?? (quote.distanceKm ? Math.round(quote.distanceKm * 1000) : null), shareLink: order.shareLink,
      driverId: order.driverId, scheduleAt: req.scheduleAt ?? '', stops: JSON.stringify(ordered.map(p => ({ address: p.address, name: p.name, ref: p.ref }))),
      createdBy: m.id, createdAt: now, updatedAt: now, refreshedAt: now,
    }).where(eq(deliveryTripBookings.id, bookingId));
    await db.update(deliveryTrips).set({ partner: 'Lalamove', vehicle: req.vehicleLabel, updatedBy: m.id, updatedAt: now, revision: trip.revision + 1 }).where(eq(deliveryTrips.id, id));
    await writeAudit(db, { actorId: m.id, module: 'sales', action: 'delivery_trip.lalamove_book', entityType: 'delivery_trip', entityId: id, data: { tripNo: trip.tripNo, env: req.cfg.env, orderId: order.orderId, total: order.total || quote.total, serviceType: req.serviceType, specialRequests: req.specialRequests } });
    const [row] = await db.select().from(deliveryTripBookings).where(eq(deliveryTripBookings.id, bookingId));
    return json({ booking: view(row!), tripCost: trip.cost }, 201);
  }, 'business');

  router.post('/delivery-trips/:id/lalamove/refresh', async c => {
    const db = c.env.db, id = String(c.params.id), cfg = lalamoveCfg(c.env);
    const [b] = await db.select().from(deliveryTripBookings).where(and(eq(deliveryTripBookings.tripId, id),eq(deliveryTripBookings.env,cfg.env))).orderBy(desc(deliveryTripBookings.createdAt)).limit(1);
    if (!b) throw new AppError(404, 'Chuyến này chưa đặt Lalamove.');
    // Đơn đã kết thúc hoặc vừa cập nhật < 15 giây: trả luôn, không hỏi Lalamove.
    if (!b.active || (b.refreshedAt && Date.parse(b.refreshedAt) > Date.now() - 15_000)) return json({ booking: view(b) });
    return json({ booking: view(await refreshBooking(c.env, b, me(c).id)) });
  }, 'business');

  router.post('/delivery-trips/:id/lalamove/cancel', async c => {
    const b = await readJson(c.req, 4_000), m = me(c), id = String(c.params.id), reason = str(b.reason, 300);
    if (!reason) throw new AppError(400, 'Nhập lý do huỷ đơn Lalamove.');
    const cfg = lalamoveCfg(c.env), bk = await activeOf(c.env.db, id, cfg.env);
    if (bk.orderId.startsWith('pending:')) throw new AppError(409, 'Kiểm tra kết quả trên Lalamove trước; chưa có mã đơn để huỷ.');
    if (bk.env !== cfg.env) throw new AppError(409, 'Đơn này đặt bằng môi trường Lalamove khác – huỷ trên trang Lalamove.');
    await lalamoveCancel(cfg, bk.orderId);
    const now = new Date().toISOString();
    await c.env.db.update(deliveryTripBookings).set({ status: 'CANCELED', active: false, cancelledBy: m.id, cancelReason: reason, updatedAt: now, refreshedAt: now }).where(eq(deliveryTripBookings.id, bk.id));
    await writeAudit(c.env.db, { actorId: m.id, module: 'sales', action: 'delivery_trip.lalamove_cancel', entityType: 'delivery_trip', entityId: id, data: { orderId: bk.orderId, reason } });
    return json({ ok: true });
  }, 'business');

  router.post('/delivery-trips/:id/lalamove/tip', async () => {
    throw new AppError(409, 'Tạm khóa thêm tip trong CRM để tránh gửi lặp. Kiểm tra và thao tác trực tiếp trên Lalamove.', 'LALAMOVE_TIP_DISABLED');
  }, 'business');
}
