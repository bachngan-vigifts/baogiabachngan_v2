import { AppError } from '../../../core/errors.ts';

/**
 * LALAMOVE API v3 – báo giá, đặt xe, theo dõi, huỷ, tip. Ký HMAC-SHA256 theo SDK chính thức @lalamove/lalamove-js:
 *   chuỗi ký = `${ms}\r\n${METHOD}\r\n${path}\r\n\r\n${body}`; header `Authorization: hmac <key>:<ms>:<chữ ký hex>`, `Market: VN`.
 * Key/secret chỉ ở secret máy chủ (LALAMOVE_API_KEY / LALAMOVE_API_SECRET / LALAMOVE_ENV), không bao giờ gửi ra trình duyệt.
 * Địa chỉ → toạ độ: Goong khi có GOONG_API_KEY, không thì OpenStreetMap (xem `geocode`).
 */
export interface LalamoveConfig { apiKey: string; apiSecret: string; env: 'sandbox' | 'production'; fetch?: typeof fetch; geoFetch?: typeof fetch; sleep?: (ms: number) => Promise<void> }
export interface LalamoveSpecial { name: string; label: string; description: string; parent: string; max: number }
/** `description` đã Việt hoá; `raw` = mô tả gốc của Lalamove (để đối chiếu). */
export interface LalamoveService { key: string; name: string; description: string; raw: string; load: string; specials: LalamoveSpecial[] }
export interface GeoPoint { lat: string; lng: string; precision: 'exact' | 'street' | 'area'; label: string }
export interface LalamoveQuote {
  quotationId: string; quoteStops: { stopId: string; lat: string; lng: string; address: string }[];
  env: string; serviceType: string; total: number; currency: string; distanceKm: number | null; expiresAt: string;
  breakdown: Record<string, number>; stops: { address: string; lat: string; lng: string; precision: GeoPoint['precision'] }[];
}

export const LALAMOVE_MAX_STOPS = 15;
const host = (c: LalamoveConfig) => c.env === 'production' ? 'https://rest.lalamove.com' : 'https://rest.sandbox.lalamove.com';
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

export async function lalamoveSignature(secret: string, ms: number, method: string, path: string, body = ''): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${ms}\r\n${method}\r\n${path}\r\n\r\n${body}`)));
}

async function call(c: LalamoveConfig, method: 'GET' | 'POST' | 'DELETE' | 'PATCH', path: string, data?: unknown): Promise<unknown> {
  const body = data === undefined ? '' : JSON.stringify({ data }), ms = Date.now();
  const headers: Record<string, string> = {
    Accept: 'application/json', 'Content-Type': 'application/json; charset=UTF-8', Market: 'VN', 'Request-ID': crypto.randomUUID(),
    Authorization: `hmac ${c.apiKey}:${ms}:${await lalamoveSignature(c.apiSecret, ms, method, path, body)}`,
  };
  let res: Response;
  try {
    res = await (c.fetch ?? fetch)(host(c) + path, { method, headers, body: body || undefined, signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(20_000) : undefined });
  } catch { throw new AppError(504, 'Không kết nối được Lalamove. Thử lại sau.', 'LALAMOVE_TIMEOUT'); }
  const raw = await res.text();
  let parsed: Record<string, unknown> = {};
  try { parsed = raw ? JSON.parse(raw) : {}; } catch { /* Lalamove có thể trả text khi lỗi */ }
  if (!res.ok) {
    const errs = Array.isArray(parsed.errors) ? parsed.errors as Record<string, unknown>[] : [];
    const msg = errs.map(e => [e.id, e.message, e.detail].filter(Boolean).join(': ')).join('; ') || String(parsed.message || '') || `lỗi ${res.status}`;
    if (method === 'POST' && path === '/v3/orders' && [400, 401, 402, 403, 404, 422, 429].includes(res.status)) throw new AppError(502, 'Lalamove từ chối đặt xe: ' + msg.slice(0, 300), 'LALAMOVE_ORDER_REJECTED');
    if (res.status === 401) throw new AppError(502, 'Lalamove từ chối key (401). Kiểm tra LALAMOVE_API_KEY / LALAMOVE_API_SECRET và LALAMOVE_ENV đúng môi trường.', 'LALAMOVE_AUTH');
    throw new AppError(502, 'Lalamove: ' + msg.slice(0, 300), 'LALAMOVE_FAILED');
  }
  return parsed.data;
}

const str = (v: unknown) => (v == null ? '' : String(v)).trim();
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

const kgOf = (load: Record<string, unknown>) => { const v = num(load.value); return /tấn|ton/i.test(str(load.unit)) ? v * 1000 : v; };
const tons = (kg: number) => kg >= 1000 ? `${kg / 1000} tấn`.replace('.', ',') : `${kg} kg`;

/** Tên xe tiếng Việt theo mã + tải trọng. */
export function vehicleName(key: string, kg: number): string {
  const k = key.toUpperCase();
  if (/MOTOR|BIKE/.test(k)) return 'Xe máy';
  if (/PICKUP/.test(k)) return 'Xe bán tải' + (kg ? ' ' + tons(kg) : '');
  if (/VAN/.test(k)) return 'Xe van' + (kg ? ' ' + tons(kg) : '');
  if (/TRUCK|LORRY/.test(k)) return 'Xe tải' + (kg ? ' ' + tons(kg) : '');
  return key;
}

/** Việt hoá mô tả loại xe của Lalamove (các cụm hay gặp ở thị trường VN); cụm lạ giữ nguyên. */
export function viDescription(text: string): string {
  return text.split('|').map(part => {
    let t = part.trim();
    t = t.replace(/banned hours\s*([\dHh]+\s*-\s*[\dHh]+)\s*[&,]\s*([\dHh]+\s*-\s*[\dHh]+)/i, (_, a: string, b: string) => `cấm giờ ${a.replace(/\s+/g, '').replace(/H/gi, 'h')}, ${b.replace(/\s+/g, '').replace(/H/gi, 'h')}`);
    t = t.replace(/available at all hours/i, 'chạy mọi giờ');
    t = t.replace(/cargo max\s*([\d.,]+)\s*kg\s*&\s*([\d.,]+)\s*CBM/i, (_, kg: string, m3: string) => `chở tối đa ${kg} kg, ${m3.replace('.', ',')} m³`);
    t = t.replace(/^max\s*([\d.,]+)\s*CBM$/i, (_, m3: string) => `tối đa ${m3.replace('.', ',')} m³`);
    t = t.replace(/van\s*([\d.,]+)\s*(kg|t)\s*can take (?:this )?order/i, (_, n: string, u: string) => `xe van ${u.toLowerCase() === 't' ? n + ' tấn' : n + ' kg'} cũng có thể nhận đơn`);
    t = t.replace(/deliver small goods valued up to\s*([\d.,]+)\s*million\s*VND/i, (_, n: string) => `hàng nhỏ, giá trị tối đa ${n} triệu đ`);
    return t;
  }).filter(Boolean).join(' · ');
}

/** Việt hoá dịch vụ thêm (special request) theo mã; mã lạ dùng mô tả gốc. */
export function specialLabel(name: string, description: string): string {
  const k = name.toUpperCase(), d = description.toLowerCase();
  const both = /ROUND|2WAY|TWO_?WAY|BOTH/.test(k) || /\bround\b|2.?way|two.?way|\bboth\b/.test(d);
  const one = /1WAY|ONE_?WAY|SINGLE/.test(k) || /1.?way|one.?way/.test(d);
  if (/PRIORITY|EXPRESS|URGENT|INSTANT/.test(k)) return 'Giao hoả tốc';
  if (/SAVER|ECONOMY|POOL|SAVING/.test(k)) return 'Giao tiết kiệm';
  if (/STANDARD|REGULAR|NORMAL/.test(k)) return 'Giao bình thường';
  if (/LOAD|PORTER|MOVER|CARRY|HELPER|HANDLING/.test(k) || /loading|unloading|porter|mover|carry|handling/.test(d))
    return (both ? 'Bốc xếp 2 chiều (lấy + giao)' : one ? 'Bốc xếp 1 chiều' : 'Bốc xếp hàng') + (/upstairs/.test(d) ? ' · lên lầu' : /ground floor/.test(d) ? ' · tầng trệt' : '');
  if (/RETURN|ROUND_?TRIP/.test(k)) return 'Quay về điểm đầu (khứ hồi)';
  if (/RACK|BAGA|CARRIER_?BOX|TOP_?BOX|BOX/.test(k) || /rack|box/.test(d)) return 'Xe có baga / thùng chở hàng';
  if (/INSURANCE/.test(k)) return 'Bảo hiểm hàng hoá';
  if (/TAIL|LIFT/.test(k)) return 'Xe có bửng nâng';
  if (/DOOR/.test(k)) return 'Giao tận cửa';
  if (/PURCHASE|BUY/.test(k)) return 'Mua hộ';
  if (/COD|CASH/.test(k)) return 'Thu hộ tiền';
  if (/COLD|FROZEN|CHILL/.test(k)) return 'Hàng lạnh';
  if (/PET/.test(k)) return 'Chở thú cưng';
  return description || name;
}

/** Loại xe Lalamove ở TP.HCM (mã thành phố có "SGN"), không có thì thành phố đầu tiên của thị trường VN. */
export async function lalamoveServices(c: LalamoveConfig): Promise<LalamoveService[]> {
  const cities = await call(c, 'GET', '/v3/cities');
  const list = Array.isArray(cities) ? cities as Record<string, unknown>[] : [];
  const city = list.find(x => /SGN|HCM/i.test(str(x.locode) + ' ' + str(x.name))) ?? list[0];
  const services = Array.isArray(city?.services) ? city.services as Record<string, unknown>[] : [];
  const out = services.map(s => {
    const load = s.load && typeof s.load === 'object' ? s.load as Record<string, unknown> : {}, kg = kgOf(load), raw = str(s.description);
    const specials = (Array.isArray(s.specialRequests) ? s.specialRequests as Record<string, unknown>[] : []).map(r => ({
      name: str(r.name), description: str(r.description), parent: str(r.parent_type ?? r.parentType),
      max: Math.max(0, num(r.max_selection ?? r.maxSelection)), label: specialLabel(str(r.name), str(r.description)),
    })).filter(r => /^[A-Z0-9_]+$/i.test(r.name));
    return { key: str(s.key), name: vehicleName(str(s.key), kg), description: viDescription(raw), raw, load: kg ? tons(kg) : '', specials };
  }).filter(s => s.key);
  // Hai loại trùng tên + mô tả: ghi kèm mã để phân biệt.
  for (const s of out) if (out.some(o => o !== s && o.name === s.name && o.description === s.description)) s.description += ` (${s.key})`;
  return out;
}

/**
 * Bản đồ (địa chỉ → toạ độ, gợi ý khi gõ). Có GOONG_API_KEY: dùng Goong (bản đồ Việt Nam, đủ địa chỉ mới sau sáp nhập phường).
 * Không có: OpenStreetMap (Nominatim ≤ 1 yêu cầu/giây, rồi Photon) – thiếu nhiều địa chỉ VN, chỉ để dự phòng.
 */
export interface GeoConfig { goongKey?: string; geoFetch?: typeof fetch; sleep?: (ms: number) => Promise<void> }
const UA = { 'User-Agent': 'BachNgan-CRM/1.0 (delivery trip planning)', Accept: 'application/json' };
const timeout = (ms: number) => typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(ms) : undefined;
async function getJson(c: GeoConfig, url: string, ms = 8_000): Promise<Record<string, unknown> | null> {
  try {
    const res = await (c.geoFetch ?? fetch)(url, { headers: UA, signal: timeout(ms) });
    return res.ok ? await res.json() as Record<string, unknown> : null;
  } catch { return null; }
}
const goongUrl = (c: GeoConfig, path: string, q: Record<string, string>) => 'https://rsapi.goong.io' + path + '?' + new URLSearchParams({ ...q, api_key: c.goongKey ?? '' });
const locOf = (v: unknown) => {
  const g = v && typeof v === 'object' ? (v as Record<string, unknown>).geometry as Record<string, unknown> | undefined : undefined;
  const l = g?.location && typeof g.location === 'object' ? g.location as Record<string, unknown> : null;
  return l && Number.isFinite(Number(l.lat)) && Number.isFinite(Number(l.lng)) ? { lat: String(l.lat), lng: String(l.lng) } : null;
};

async function goongGeocode(c: GeoConfig, q: string) {
  const body = await getJson(c, goongUrl(c, '/Geocode', { address: q }));
  const hit = Array.isArray(body?.results) ? body!.results[0] as Record<string, unknown> : undefined, at = locOf(hit);
  return at ? { ...at, label: str(hit!.formatted_address) } : null;
}

let lastGeo = 0;
async function nominatim(c: GeoConfig, q: string): Promise<{ lat: string; lng: string; label: string } | null> {
  const wait = lastGeo + 1100 - Date.now();
  if (wait > 0) await (c.sleep ?? (ms => new Promise(r => setTimeout(r, ms))))(wait);
  lastGeo = Date.now();
  const res = await getJson(c, 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({ q, format: 'jsonv2', limit: '1', countrycodes: 'vn', 'accept-language': 'vi' }), 10_000) as unknown;
  const hit = Array.isArray(res) ? res[0] as Record<string, unknown> : undefined;
  return hit?.lat && hit?.lon ? { lat: str(hit.lat), lng: str(hit.lon), label: str(hit.display_name) } : null;
}

export interface AddressSuggestion { label: string; lat: string; lng: string; placeId?: string; main?: string; secondary?: string }
async function photon(c: GeoConfig, q: string, limit: number): Promise<AddressSuggestion[]> {
  const body = await getJson(c, 'https://photon.komoot.io/api/?' + new URLSearchParams({ q, limit: String(limit), lat: '10.80', lon: '106.70', bbox: '102.1,8.4,109.5,23.4' })) as { features?: { geometry?: { coordinates?: number[] }; properties?: Record<string, unknown> }[] } | null;
  const out: AddressSuggestion[] = [], seen = new Set<string>();
  for (const f of body?.features ?? []) {
    const p = f.properties ?? {}, [lng, lat] = f.geometry?.coordinates ?? [];
    if (str(p.countrycode).toUpperCase() !== 'VN' && !/việt nam|vietnam/i.test(str(p.country))) continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const street = [str(p.housenumber), str(p.street)].filter(Boolean).join(' ');
    const parts = [str(p.name), street, str(p.locality), str(p.district), str(p.city), str(p.county), str(p.state)].filter(Boolean);
    const label = parts.filter((x, i) => parts.indexOf(x) === i).join(', ');
    if (!label || seen.has(label)) continue;
    seen.add(label); out.push({ label, lat: String(lat), lng: String(lng), main: parts[0], secondary: parts.slice(1).filter((x, i, a) => a.indexOf(x) === i && x !== parts[0]).join(', ') });
  }
  return out;
}

const geoCache = new Map<string, GeoPoint | null>();
const remember = <K, V>(m: Map<K, V>, k: K, v: V) => { m.set(k, v); if (m.size > 500) m.delete(m.keys().next().value!); return v; };

/** Địa chỉ → toạ độ. Goong: đủ địa chỉ. OSM: thử đủ địa chỉ, rồi bỏ số nhà (gần đúng theo đường), rồi phường + tỉnh (gần đúng theo phường). */
export async function geocode(c: GeoConfig, address: string, area?: { wardName?: string | null; provinceName?: string | null }): Promise<GeoPoint | null> {
  const full = address.replace(/\s+/g, ' ').trim();
  const cacheKey = (c.goongKey ? 'g|' : 'o|') + full.toLowerCase() + '|' + (area?.wardName ?? '') + '|' + (area?.provinceName ?? '');
  if (geoCache.has(cacheKey)) return geoCache.get(cacheKey)!;
  if (c.goongKey && full) {
    const hit = await goongGeocode(c, full);
    if (hit) return remember(geoCache, cacheKey, { ...hit, precision: 'exact' });
  }
  const noHouse = full.replace(/^(số\s*)?[\d/\-a-zA-Z]*\d[\d/\-a-zA-Z]*\s*,?\s*/i, '');
  const tries: [string, GeoPoint['precision']][] = [[full, 'exact']];
  if (noHouse && noHouse !== full) tries.push([noHouse, 'street']);
  const areaQ = [area?.wardName, area?.provinceName].filter(Boolean).join(', ');
  if (areaQ) tries.push([areaQ, 'area']);
  for (const [q, precision] of tries) {
    if (!q) continue;
    const hit = await nominatim(c, q) ?? (await photon(c, q, 1))[0] ?? null;
    if (hit) return remember(geoCache, cacheKey, { lat: hit.lat, lng: hit.lng, label: hit.label, precision });
  }
  return remember(geoCache, cacheKey, null);
}

const suggestCache = new Map<string, AddressSuggestion[]>();
/**
 * Gợi ý địa chỉ khi gõ (API Lalamove không có chức năng này). Goong: trả `placeId`, chọn xong gọi `placeDetail` lấy toạ độ.
 * OSM (Photon): trả kèm toạ độ luôn. Ưu tiên quanh TP.HCM, giới hạn trong Việt Nam.
 */
export async function suggestAddress(c: GeoConfig, q: string): Promise<AddressSuggestion[]> {
  const key = q.replace(/\s+/g, ' ').trim().toLowerCase();
  if (key.length < 3) return [];
  const ck = (c.goongKey ? 'g|' : 'o|') + key;
  if (suggestCache.has(ck)) return suggestCache.get(ck)!;
  let out: AddressSuggestion[] = [];
  if (c.goongKey) {
    const body = await getJson(c, goongUrl(c, '/Place/AutoComplete', { input: key, location: '10.7769,106.7009', limit: '8', more_compound: 'true' }));
    out = (Array.isArray(body?.predictions) ? body!.predictions as Record<string, unknown>[] : []).map(p => {
      const sf = p.structured_formatting && typeof p.structured_formatting === 'object' ? p.structured_formatting as Record<string, unknown> : {};
      return { label: str(p.description), placeId: str(p.place_id), main: str(sf.main_text), secondary: str(sf.secondary_text), lat: '', lng: '' };
    }).filter(x => x.label && x.placeId);
  }
  if (!out.length) out = await photon(c, key, 8);
  return remember(suggestCache, ck, out);
}

/** Toạ độ của một gợi ý Goong (sau khi người dùng chọn). */
export async function placeDetail(c: GeoConfig, placeId: string): Promise<{ lat: string; lng: string; label: string } | null> {
  if (!c.goongKey || !/^[\w\-.:=+/]{4,300}$/.test(placeId)) return null;
  const body = await getJson(c, goongUrl(c, '/Place/Detail', { place_id: placeId }));
  const r = body?.result && typeof body.result === 'object' ? body.result as Record<string, unknown> : null, at = locOf(r);
  return at ? { ...at, label: str(r!.formatted_address) || str(r!.name) } : null;
}

/** Toạ độ người dùng đã chọn từ gợi ý: chỉ nhận số hợp lệ nằm trong khung Việt Nam. */
export function pickedPoint(v: unknown): { lat: string; lng: string } | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>, lat = Number(o.lat), lng = Number(o.lng);
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= 8 && lat <= 24 && lng >= 102 && lng <= 110 ? { lat: String(lat), lng: String(lng) } : null;
}

/** Báo giá một chuyến nhiều điểm theo đúng thứ tự (điểm đầu = nơi xe nhận hàng). */
export async function lalamoveQuote(c: LalamoveConfig, input: { serviceType: string; specialRequests?: string[]; scheduleAt?: string; optimize?: boolean; stops: { address: string; lat: string; lng: string; precision: GeoPoint['precision'] }[] }): Promise<LalamoveQuote> {
  if (input.stops.length < 2) throw new AppError(400, 'Cần ít nhất 2 điểm (điểm lấy hàng và điểm giao).');
  if (input.stops.length > LALAMOVE_MAX_STOPS) throw new AppError(400, `Lalamove nhận tối đa ${LALAMOVE_MAX_STOPS} điểm một chuyến.`);
  const payload = (language: string) => ({
    serviceType: input.serviceType, specialRequests: input.specialRequests ?? [], language, isRouteOptimized: !!input.optimize,
    ...(input.scheduleAt ? { scheduleAt: input.scheduleAt } : {}),
    stops: input.stops.map(s => ({ coordinates: { lat: s.lat, lng: s.lng }, address: s.address.slice(0, 500) })),
  });
  let data: unknown;
  try { data = await call(c, 'POST', '/v3/quotations', payload('vi_VN')); }
  catch (e) {
    if (!(e instanceof AppError) || !/language/i.test(e.message)) throw e;
    data = await call(c, 'POST', '/v3/quotations', payload('en_VN'));
  }
  const d = data && typeof data === 'object' ? data as Record<string, unknown> : {};
  const pb = d.priceBreakdown && typeof d.priceBreakdown === 'object' ? d.priceBreakdown as Record<string, unknown> : {};
  const dist = d.distance && typeof d.distance === 'object' ? d.distance as Record<string, unknown> : null;
  const breakdown: Record<string, number> = {};
  for (const [k, v] of Object.entries(pb)) if (k !== 'currency' && k !== 'total' && num(v)) breakdown[k] = num(v);
  const meters = dist ? num(dist.value) * (str(dist.unit).toLowerCase() === 'km' ? 1000 : 1) : 0;
  const quoteStops = (Array.isArray(d.stops) ? d.stops as Record<string, unknown>[] : []).map(x => {
    const co = x.coordinates && typeof x.coordinates === 'object' ? x.coordinates as Record<string, unknown> : {};
    return { stopId: str(x.stopId ?? x.id), lat: str(co.lat), lng: str(co.lng), address: str(x.address) };
  });
  return {
    quotationId: str(d.quotationId ?? d.id), quoteStops,
    env: c.env, serviceType: str(d.serviceType) || input.serviceType, total: Math.round(num(pb.total)), currency: str(pb.currency) || 'VND',
    distanceKm: meters ? Math.round(meters / 100) / 10 : null, expiresAt: str(d.expiresAt), breakdown, stops: input.stops,
  };
}

/** Trạng thái đơn Lalamove → tiếng Việt; `active` = đơn còn đang chạy. */
export const ORDER_STATUS: Record<string, { label: string; active: boolean }> = {
  ASSIGNING_DRIVER: { label: 'Đang tìm tài xế', active: true },
  ON_GOING: { label: 'Tài xế đang đến lấy hàng', active: true },
  PICKED_UP: { label: 'Đã lấy hàng – đang giao', active: true },
  COMPLETED: { label: 'Đã giao xong', active: false },
  CANCELED: { label: 'Đã huỷ', active: false },
  REJECTED: { label: 'Bị từ chối', active: false },
  EXPIRED: { label: 'Hết hạn – không có tài xế nhận', active: false },
};
export const orderActive = (status: string) => ORDER_STATUS[status]?.active ?? true;

/** Số điện thoại VN → dạng quốc tế +84… (Lalamove yêu cầu). Trả '' nếu không hợp lệ. */
export function intlPhone(v: string): string {
  const d = v.replace(/[^\d+]/g, '');
  const n = d.startsWith('+84') ? d.slice(3) : d.startsWith('84') && d.length >= 11 ? d.slice(2) : d.startsWith('0') ? d.slice(1) : d.startsWith('+') ? '' : d;
  return /^[1-9]\d{8,9}$/.test(n) ? '+84' + n : '';
}

export interface LalamoveOrder {
  orderId: string; status: string; shareLink: string; driverId: string; total: number; priorityFee: number; distanceM: number | null;
}
function readOrder(data: unknown): LalamoveOrder {
  const d = data && typeof data === 'object' ? data as Record<string, unknown> : {};
  const pb = d.priceBreakdown && typeof d.priceBreakdown === 'object' ? d.priceBreakdown as Record<string, unknown> : {};
  const dist = d.distance && typeof d.distance === 'object' ? d.distance as Record<string, unknown> : null;
  const meters = dist ? num(dist.value) * (str(dist.unit).toLowerCase() === 'km' ? 1000 : 1) : 0;
  return { orderId: str(d.orderId ?? d.id), status: str(d.status), shareLink: str(d.shareLink), driverId: str(d.driverId),
    total: Math.round(num(pb.total)), priorityFee: Math.round(num(pb.priorityFee)), distanceM: meters ? Math.round(meters) : null };
}

/** Đặt xe từ báo giá (báo giá hết hạn sau vài phút – luôn báo giá lại ngay trước khi đặt). */
export async function lalamovePlaceOrder(c: LalamoveConfig, input: {
  quotationId: string; sender: { stopId: string; name: string; phone: string };
  recipients: { stopId: string; name: string; phone: string; remarks: string }[]; pod: boolean; sms: boolean; metadata: Record<string, string>;
}): Promise<LalamoveOrder> {
  const o = readOrder(await call(c, 'POST', '/v3/orders', {
    quotationId: input.quotationId, sender: input.sender, recipients: input.recipients,
    isPODEnabled: input.pod, isRecipientSMSEnabled: input.sms, metadata: input.metadata,
  }));
  if (!o.orderId) throw new AppError(502, 'Lalamove không trả mã đơn. Kiểm tra trên trang Lalamove trước khi đặt lại.', 'LALAMOVE_FAILED');
  return o;
}
export async function lalamoveGetOrder(c: LalamoveConfig, orderId: string) { return readOrder(await call(c, 'GET', `/v3/orders/${encodeURIComponent(orderId)}`)); }
export async function lalamoveGetDriver(c: LalamoveConfig, orderId: string, driverId: string) {
  const d = await call(c, 'GET', `/v3/orders/${encodeURIComponent(orderId)}/drivers/${encodeURIComponent(driverId)}`) as Record<string, unknown> | undefined ?? {};
  const contact = d.contact && typeof d.contact === 'object' ? d.contact as Record<string, unknown> : {};
  return { name: str(d.name ?? contact.name), phone: str(d.phone ?? contact.phone), plate: str(d.plateNumber) };
}
export async function lalamoveCancel(c: LalamoveConfig, orderId: string) { await call(c, 'DELETE', `/v3/orders/${encodeURIComponent(orderId)}`); }
export async function lalamoveAddTip(c: LalamoveConfig, orderId: string, amount: number) {
  await call(c, 'POST', `/v3/orders/${encodeURIComponent(orderId)}/priority-fee`, { priorityFee: String(amount) });
}
